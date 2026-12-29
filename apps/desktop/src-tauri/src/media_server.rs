use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{sync_channel, Receiver, TrySendError};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chronovault_engine::links::{load_links, resolve_photo_abs_path};
use chronovault_engine::models::LinkedFolder;

const MAX_WORKER_THREADS: usize = 6;
const MAX_QUEUED_CONNS: usize = 64;
const STREAM_BUF_BYTES: usize = 64 * 1024;
const MAX_OPEN_RANGE_CHUNK: u64 = 2 * 1024 * 1024;
const PREVIEW_LRU_MAX_ENTRIES: usize = 20;
const PREVIEW_LRU_MAX_BYTES: usize = 6 * 1024 * 1024;

type CachedLinksEntry = (PathBuf, Option<SystemTime>, Vec<LinkedFolder>);

struct PreviewLru {
    entries: VecDeque<(String, Vec<u8>)>,
    total_bytes: usize,
}

impl PreviewLru {
    fn new() -> Self {
        Self {
            entries: VecDeque::new(),
            total_bytes: 0,
        }
    }

    fn get(&mut self, key: &str) -> Option<Vec<u8>> {
        let pos = self.entries.iter().position(|(k, _)| k == key)?;
        let item = self.entries.remove(pos)?;
        let data = item.1.clone();
        self.entries.push_back(item);
        Some(data)
    }

    fn insert(&mut self, key: String, bytes: Vec<u8>) {
        if bytes.len() > PREVIEW_LRU_MAX_BYTES {
            return;
        }
        if let Some(pos) = self.entries.iter().position(|(k, _)| k == &key) {
            if let Some((_, old)) = self.entries.remove(pos) {
                self.total_bytes = self.total_bytes.saturating_sub(old.len());
            }
        }
        self.total_bytes += bytes.len();
        self.entries.push_back((key, bytes));
        while self.entries.len() > PREVIEW_LRU_MAX_ENTRIES
            || self.total_bytes > PREVIEW_LRU_MAX_BYTES
        {
            if let Some((_, evicted)) = self.entries.pop_front() {
                self.total_bytes = self.total_bytes.saturating_sub(evicted.len());
            } else {
                break;
            }
        }
    }
}

fn preview_lru() -> &'static Mutex<PreviewLru> {
    static PREVIEW_LRU: OnceLock<Mutex<PreviewLru>> = OnceLock::new();
    PREVIEW_LRU.get_or_init(|| Mutex::new(PreviewLru::new()))
}

fn load_links_cached(vault_root: &Path) -> Vec<LinkedFolder> {
    static LINKS_CACHE: OnceLock<Mutex<Option<CachedLinksEntry>>> = OnceLock::new();
    let json_path = vault_root.join("vault").join("linked_folders.json");
    let mtime = fs::metadata(&json_path).ok().and_then(|m| m.modified().ok());
    let cache = LINKS_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((ref root, cached_mtime, ref list)) = *guard {
            if root == vault_root && cached_mtime == mtime {
                return list.clone();
            }
        }
    }
    let fresh = load_links(vault_root);
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((vault_root.to_path_buf(), mtime, fresh.clone()));
    }
    fresh
}

fn generate_session_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let addr = (&nanos as *const u128) as usize;
    format!("{nanos:x}{pid:x}{addr:x}")
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "m4v" | "mov" => "video/mp4",
        "webm" => "video/webm",
        "3gp" => "video/3gpp",
        "avi" => "video/x-msvideo",
        "mkv" => "video/x-matroska",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

fn parse_range_header(header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let val = header.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = val.split_once('-')?;
    let start_s = start_s.trim();
    let end_s = end_s.trim();
    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end: u64 = if end_s.is_empty() {
        start
            .saturating_add(MAX_OPEN_RANGE_CHUNK - 1)
            .min(total_len - 1)
    } else {
        end_s.parse::<u64>().ok()?.min(total_len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn send_simple(stream: &mut TcpStream, status: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
}

fn handle_client(
    mut stream: TcpStream,
    token: &str,
    vault_root_lock: &Arc<RwLock<Option<PathBuf>>>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(c) => c,
        Err(_) => return,
    });

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    break;
                }
                if let Some((k, v)) = trimmed.split_once(':') {
                    if k.eq_ignore_ascii_case("range") {
                        range_header = Some(v.trim().to_string());
                    }
                }
            }
        }
    }

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if method != "GET" && method != "HEAD" {
        send_simple(&mut stream, "405 Method Not Allowed", "Method not allowed");
        return;
    }

    let thumb_prefix = format!("/{token}/thumb/");
    if let Some(rest) = target.strip_prefix(&thumb_prefix) {
        let (key_part, query_part) = match rest.split_once('?') {
            Some((k, q)) => (k, Some(q)),
            None => (rest, None),
        };
        let vault_root: PathBuf = match vault_root_lock.read() {
            Ok(guard) => match guard.as_ref() {
                Some(p) => p.clone(),
                None => {
                    send_simple(&mut stream, "503 Service Unavailable", "No vault mounted");
                    return;
                }
            },
            Err(_) => {
                send_simple(&mut stream, "500 Internal Server Error", "Lock error");
                return;
            }
        };

        let abs_source: Option<PathBuf> = query_part.and_then(|q| {
            let mut rel_path: Option<String> = None;
            for pair in q.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == "path" {
                        rel_path = Some(percent_decode(v));
                        break;
                    }
                }
            }
            let rel = rel_path?;
            let links = if rel.starts_with("@link/") {
                load_links_cached(&vault_root)
            } else {
                Vec::new()
            };
            resolve_photo_abs_path(&vault_root, &links, &rel).ok()
        });

        // Serves packed 400px JPEG or generates & caches it on-the-fly with bounded decode concurrency.
        if let Some(jpeg) = chronovault_engine::scanner::read_or_generate_packed_thumb(
            &vault_root,
            key_part,
            abs_source.as_deref(),
        ) {
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=31536000, immutable\r\nConnection: close\r\n\r\n",
                jpeg.len()
            );
            if stream.write_all(headers.as_bytes()).is_ok() && method != "HEAD" {
                let _ = stream.write_all(&jpeg);
            }
            return;
        }
        send_simple(&mut stream, "404 Not Found", "Thumbnail not found");
        return;
    }

    let preview_prefix = format!("/{token}/preview/");
    if let Some(rest) = target.strip_prefix(&preview_prefix) {
        let (key_part, query_part) = match rest.split_once('?') {
            Some((k, q)) => (k, Some(q)),
            None => (rest, None),
        };
        let mut rel_path: Option<String> = None;
        let mut requested_size: u32 = 1800;
        if let Some(q) = query_part {
            for pair in q.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == "path" {
                        rel_path = Some(percent_decode(v));
                    } else if k == "size" {
                        if let Ok(n) = v.parse::<u32>() {
                            requested_size = n;
                        }
                    }
                }
            }
        }
        let target_dim: u32 = if requested_size <= 1000 { 800 } else { 1800 };
        let clean_key: String = key_part
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let cache_key = format!("{clean_key}@{target_dim}");

        if !clean_key.is_empty() {
            if let Ok(mut lru) = preview_lru().lock() {
                if let Some(cached) = lru.get(&cache_key) {
                    let headers = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=3600\r\nConnection: close\r\n\r\n",
                        cached.len()
                    );
                    if stream.write_all(headers.as_bytes()).is_ok() && method != "HEAD" {
                        let _ = stream.write_all(&cached);
                    }
                    return;
                }
            }
        }

        let vault_root: PathBuf = match vault_root_lock.read() {
            Ok(guard) => match guard.as_ref() {
                Some(p) => p.clone(),
                None => {
                    send_simple(&mut stream, "503 Service Unavailable", "No vault mounted");
                    return;
                }
            },
            Err(_) => {
                send_simple(&mut stream, "500 Internal Server Error", "Lock error");
                return;
            }
        };
        let Some(rel) = rel_path else {
            send_simple(&mut stream, "400 Bad Request", "Missing path parameter");
            return;
        };
        let links = if rel.starts_with("@link/") {
            load_links_cached(&vault_root)
        } else {
            Vec::new()
        };
        let abs_source = match resolve_photo_abs_path(&vault_root, &links, &rel) {
            Ok(p) => p,
            Err(_) => {
                send_simple(&mut stream, "403 Forbidden", "Invalid path");
                return;
            }
        };
        if let Some(jpeg) =
            chronovault_engine::scanner::render_bounded_preview_jpeg(&abs_source, target_dim)
        {
            if !clean_key.is_empty() {
                if let Ok(mut lru) = preview_lru().lock() {
                    lru.insert(cache_key, jpeg.clone());
                }
            }
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=3600\r\nConnection: close\r\n\r\n",
                jpeg.len()
            );
            if stream.write_all(headers.as_bytes()).is_ok() && method != "HEAD" {
                let _ = stream.write_all(&jpeg);
            }
            return;
        }
        send_simple(&mut stream, "404 Not Found", "Preview unavailable");
        return;
    }

    let expected_prefix = format!("/{token}/stream?");
    let Some(query) = target.strip_prefix(&expected_prefix) else {
        send_simple(&mut stream, "404 Not Found", "Not found");
        return;
    };

    let mut rel_path: Option<String> = None;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "path" {
                rel_path = Some(percent_decode(v));
                break;
            }
        }
    }
    let Some(rel_path) = rel_path else {
        send_simple(&mut stream, "400 Bad Request", "Missing path parameter");
        return;
    };

    let vault_root: PathBuf = match vault_root_lock.read() {
        Ok(guard) => match guard.as_ref() {
            Some(p) => p.clone(),
            None => {
                send_simple(&mut stream, "503 Service Unavailable", "No vault mounted");
                return;
            }
        },
        Err(_) => {
            send_simple(&mut stream, "500 Internal Server Error", "Lock error");
            return;
        }
    };

    let links = if rel_path.starts_with("@link/") {
        load_links_cached(&vault_root)
    } else {
        Vec::new()
    };
    let abs_path = match resolve_photo_abs_path(&vault_root, &links, &rel_path) {
        Ok(p) => p,
        Err(_) => {
            send_simple(&mut stream, "403 Forbidden", "Invalid path");
            return;
        }
    };

    let mut file = match File::open(&abs_path) {
        Ok(f) => f,
        Err(_) => {
            send_simple(&mut stream, "404 Not Found", "File not found");
            return;
        }
    };
    let total_len = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => {
            send_simple(&mut stream, "500 Internal Server Error", "Metadata error");
            return;
        }
    };

    let mime = mime_for_path(&abs_path);
    let (status_line, start, end, is_partial) = match range_header
        .as_deref()
        .and_then(|h| parse_range_header(h, total_len))
    {
        Some((s, e)) => ("206 Partial Content", s, e, true),
        None => ("200 OK", 0, total_len.saturating_sub(1), false),
    };
    let content_len = if total_len == 0 {
        0
    } else {
        end.saturating_sub(start) + 1
    };

    let mut headers = format!(
        "HTTP/1.1 {status_line}\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {content_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n"
    );
    if is_partial {
        headers.push_str(&format!("Content-Range: bytes {start}-{end}/{total_len}\r\n"));
    }
    headers.push_str("\r\n");

    if stream.write_all(headers.as_bytes()).is_err() {
        return;
    }
    if method == "HEAD" || content_len == 0 {
        return;
    }
    if file.seek(SeekFrom::Start(start)).is_err() {
        return;
    }

    let mut remaining = content_len;
    let mut buf = vec![0u8; STREAM_BUF_BYTES];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        match file.read(&mut buf[..to_read]) {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).is_err() {
                    // Client aborted/seeked — completely normal for HTML5 <video> streaming
                    break;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
}

/// Starts a strictly localhost loopback HTTP server backed by a fixed 6-worker thread pool
/// and bounded queue so rapid grid scrolling never spawns unbounded threads or spikes RAM.
pub fn start_media_server(vault_root_lock: Arc<RwLock<Option<PathBuf>>>) -> String {
    let token = generate_session_token();
    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(_) => return String::new(),
    };
    let port = match listener.local_addr() {
        Ok(a) => a.port(),
        Err(_) => return String::new(),
    };

    let (tx, rx): (std::sync::mpsc::SyncSender<TcpStream>, Receiver<TcpStream>) =
        sync_channel(MAX_QUEUED_CONNS);
    let rx_shared = Arc::new(Mutex::new(rx));

    for _ in 0..MAX_WORKER_THREADS {
        let rx_clone = Arc::clone(&rx_shared);
        let root_arc = Arc::clone(&vault_root_lock);
        let tok = token.clone();
        std::thread::spawn(move || loop {
            let stream = match rx_clone.lock() {
                Ok(guard) => match guard.recv() {
                    Ok(s) => s,
                    Err(_) => break,
                },
                Err(_) => break,
            };
            handle_client(stream, &tok, &root_arc);
        });
    }

    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else { continue };
            let _ = stream.set_nodelay(true);
            if let Err(TrySendError::Full(mut s)) = tx.try_send(stream) {
                send_simple(&mut s, "503 Service Unavailable", "Server busy");
            }
        }
    });

    format!("http://127.0.0.1:{port}/{token}")
}
