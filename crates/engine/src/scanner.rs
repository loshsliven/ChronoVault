use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Instant;

use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use regex::Regex;
use rusqlite::{params, Connection};
use walkdir::{DirEntry, WalkDir};

use crate::analyzer::{analyze_image_with_path, fallback_category_with_path};
use crate::cancel::is_cancelled;
use crate::db::rebuild_fts_index;
use crate::error::{EngineResult, IpcError};
use crate::hasher::{compute_phash, compute_sha256, PHASH_CORRUPT, PHASH_UNSUPPORTED};
use crate::links::{load_links, resolve_photo_abs_path, LINK_PREFIX};
use crate::models::{AutoCategory, ScanSummary, ScanWarning, ThumbGenResult};
use crate::paths::{assert_relative_path, normalize_rel_path, parent_rel_folder};

pub const RASTER_EXTS: &[&str] = &["jpg", "jpeg", "png", "gif", "webp"];
pub const VIDEO_EXTS: &[&str] = &["mp4", "mov", "m4v", "webm", "3gp", "avi", "mkv"];
pub const BEST_EFFORT_EXTS: &[&str] = &["heic", "heif", "cr2", "nef", "arw", "dng"];

fn is_supported_ext(ext_lower: &str) -> bool {
    RASTER_EXTS.contains(&ext_lower)
        || VIDEO_EXTS.contains(&ext_lower)
        || BEST_EFFORT_EXTS.contains(&ext_lower)
}

fn is_skipped_dir(entry: &DirEntry, vault_root: &Path, quarantine_folder: &str) -> bool {
    if !entry.file_type().is_dir() {
        return false;
    }
    if entry.path() == vault_root {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    if entry.depth() == 1
        && (name.eq_ignore_ascii_case("vault")
            || name.eq_ignore_ascii_case("runtime")
            || name.eq_ignore_ascii_case(quarantine_folder)
            || name.eq_ignore_ascii_case(crate::safety::VAULT_TRASH_DIR))
    {
        return true;
    }
    matches!(
        name.as_ref(),
        ".git" | "node_modules" | "target" | "$RECYCLE.BIN" | "System Volume Information"
    )
}

fn exif_datetime_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(20\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)")
            .expect("valid EXIF datetime regex")
    })
}

fn filename_date_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(20\d{2})[_-]?(0[1-9]|1[0-2])(?:[_-]?(0[1-9]|[12]\d|3[01]))?")
            .expect("valid filename date regex")
    })
}

/// Lightweight best-effort EXIF DateTimeOriginal scan inside the first 64 KiB of a JPEG.
fn extract_exif_datetime_ascii(path: &Path) -> Option<String> {
    let mut f = fs::File::open(path).ok()?;
    let mut buf = vec![0u8; 64 * 1024];
    let n = f.read(&mut buf).ok()?;
    buf.truncate(n);
    if buf.len() < 12 || buf[0] != 0xFF || buf[1] != 0xD8 {
        return None;
    }
    let text = String::from_utf8_lossy(&buf);
    let caps = exif_datetime_regex().captures(&text)?;
    let raw = format!(
        "{}-{}-{} {}:{}:{}",
        &caps[1], &caps[2], &caps[3], &caps[4], &caps[5], &caps[6]
    );
    let dt = NaiveDateTime::parse_from_str(&raw, "%Y-%m-%d %H:%M:%S").ok()?;
    Some(DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc).to_rfc3339())
}

fn extract_filename_date(file_name: &str) -> Option<String> {
    let caps = filename_date_regex().captures(file_name)?;
    let year: i32 = caps[1].parse().ok()?;
    let month: u32 = caps[2].parse().ok()?;
    let day: u32 = caps
        .get(3)
        .and_then(|m| m.as_str().parse().ok())
        .unwrap_or(1);
    let date = NaiveDate::from_ymd_opt(year, month, day)?;
    let dt = date.and_hms_opt(0, 0, 0)?;
    Some(DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc).to_rfc3339())
}

fn extract_taken_at(path: &Path, ext_lower: &str, file_name: &str) -> Option<String> {
    if ext_lower == "jpg" || ext_lower == "jpeg" {
        if let Some(dt) = extract_exif_datetime_ascii(path) {
            return Some(dt);
        }
    }
    if let Some(dt) = extract_filename_date(file_name) {
        return Some(dt);
    }
    let mtime = fs::metadata(path).ok()?.modified().ok()?;
    let dt: DateTime<Utc> = mtime.into();
    Some(dt.to_rfc3339())
}

pub(crate) fn extract_taken_at_for_import(path: &Path) -> Option<String> {
    let ext_lower = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    extract_taken_at(path, &ext_lower, file_name)
}

struct PendingScanFile {
    abs_path: PathBuf,
    rel_path: String,
    folder_rel: String,
    file_name: String,
    ext_lower: String,
    size_bytes: u64,
    mtime_secs: Option<i64>,
    existing_id: Option<i64>,
}

struct AnalyzedFileRow {
    existing_id: Option<i64>,
    rel_path: String,
    folder_rel: String,
    file_name: String,
    ext_lower: String,
    size_bytes: u64,
    mtime_secs: Option<i64>,
    sha256: String,
    phash: String,
    width: Option<u32>,
    height: Option<u32>,
    auto_category: AutoCategory,
    is_blurry: bool,
    is_dark: bool,
    sharpness: Option<f64>,
    brightness: Option<f64>,
    taken_at: Option<String>,
    corrupt: bool,
    warning: Option<ScanWarning>,
}

pub fn scan_vault_media(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    incremental: bool,
    read_only: bool,
) -> EngineResult<ScanSummary> {
    scan_vault_media_with_progress(
        conn,
        vault_root,
        quarantine_folder,
        incremental,
        read_only,
        |_, _, _| {},
    )
}

/// Multi-core media scanner with single-transaction SQLite batch commits and live progress callbacks.
pub fn scan_vault_media_with_progress<F>(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    incremental: bool,
    read_only: bool,
    on_progress: F,
) -> EngineResult<ScanSummary>
where
    F: Fn(u64, u64, &str) + Sync,
{
    scan_vault_media_with_options(
        conn,
        vault_root,
        quarantine_folder,
        incremental,
        read_only,
        false,
        on_progress,
    )
}

/// Multi-core media scanner supporting link-only mode (indexes only linked external folders
/// recursively without scanning `vault_root` itself) and preventing double-indexing across
/// nested linked roots or ChronoVault's internal data directories.
pub fn scan_vault_media_with_options<F>(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    incremental: bool,
    read_only: bool,
    link_only: bool,
    on_progress: F,
) -> EngineResult<ScanSummary>
where
    F: Fn(u64, u64, &str) + Sync,
{
    if read_only {
        return Err(IpcError::read_only(
            "Cannot scan and write index on a read-only vault mount.",
        ));
    }
    let start = Instant::now();
    let mut warnings = Vec::new();
    let mut scanned_files = 0u64;
    let mut skipped_unchanged = 0u64;
    let mut corrupt_count = 0u64;

    // Load existing rows keyed by rel_path (also track mtime_secs & whether sharpness analysis is missing)
    let mut existing: HashMap<String, (i64, u64, Option<i64>, String, String, bool)> =
        HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, size_bytes, mtime_secs, status, phash, sharpness FROM photos",
        )?;
        let rows = stmt.query_map([], |row| {
            let sharpness: Option<f64> = row.get(6)?;
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)? as u64,
                row.get::<_, Option<i64>>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                sharpness.is_some(),
            ))
        })?;
        for r in rows {
            let (id, rel, size, mtime_secs, status, phash, has_analysis) = r?;
            existing.insert(rel, (id, size, mtime_secs, status, phash, has_analysis));
        }
    }

    let mut seen_rel_paths: HashSet<String> = HashSet::new();
    let mut pending: Vec<PendingScanFile> = Vec::new();

    // Phase 1: fast directory walk across vault root (unless link_only) + linked external folders
    let links = load_links(vault_root);
    let mut linked_canons: HashSet<PathBuf> = HashSet::new();
    let mut scan_roots: Vec<(PathBuf, Option<String>, Vec<String>)> = Vec::new();
    if !link_only {
        scan_roots.push((vault_root.to_path_buf(), None, Vec::new()));
    }
    for link in &links {
        let lp = PathBuf::from(&link.abs_path);
        if lp.exists() && lp.is_dir() {
            let canon = fs::canonicalize(&lp).unwrap_or_else(|_| lp.clone());
            linked_canons.insert(canon);
            let excluded_norm: Vec<String> = link
                .excluded_subfolders
                .iter()
                .map(|s| s.replace('\\', "/").trim_matches('/').to_lowercase())
                .filter(|s| !s.is_empty())
                .collect();
            scan_roots.push((lp, Some(format!("{LINK_PREFIX}{}", link.id)), excluded_norm));
        } else {
            warnings.push(ScanWarning {
                rel_path: format!("{LINK_PREFIX}{}", link.id),
                reason: format!("Linked folder '{}' is currently unavailable", link.abs_path),
            });
        }
    }

    // Internal ChronoVault directories must never be indexed even if the app lives inside a linked folder.
    let internal_canons: HashSet<PathBuf> = [
        vault_root.join("vault"),
        vault_root.join("runtime"),
        vault_root.join(quarantine_folder),
        vault_root.join(crate::safety::VAULT_TRASH_DIR),
    ]
    .into_iter()
    .filter_map(|p| fs::canonicalize(&p).ok().or(Some(p)))
    .collect();

    for (root_dir, link_prefix, excluded_subfolders) in scan_roots {
        let root_ref = root_dir.as_path();
        let is_linked = link_prefix.is_some();
        let walker = if is_linked {
            WalkDir::new(root_ref)
                .follow_links(true)
                .max_depth(32)
        } else {
            WalkDir::new(root_ref).follow_links(false)
        }
        .into_iter()
        .filter_entry(|e| {
            if is_linked {
                if !e.file_type().is_dir() {
                    return true;
                }
                let name = e.file_name().to_string_lossy();
                if matches!(
                    name.as_ref(),
                    ".git" | "node_modules" | "target" | "$RECYCLE.BIN" | "System Volume Information"
                ) {
                    return false;
                }
                if e.depth() > 0 {
                    if !excluded_subfolders.is_empty() {
                        if let Ok(rel) = e.path().strip_prefix(root_ref) {
                            let rel_norm = rel
                                .to_string_lossy()
                                .replace('\\', "/")
                                .trim_matches('/')
                                .to_lowercase();
                            if excluded_subfolders
                                .iter()
                                .any(|ex| rel_norm == *ex || rel_norm.starts_with(&format!("{ex}/")))
                            {
                                return false;
                            }
                        }
                    }
                    let canon = fs::canonicalize(e.path()).unwrap_or_else(|_| e.path().to_path_buf());
                    if internal_canons.contains(&canon) || linked_canons.contains(&canon) {
                        return false;
                    }
                }
                true
            } else {
                if is_skipped_dir(e, root_ref, quarantine_folder) {
                    return false;
                }
                if e.file_type().is_dir() && e.depth() > 0 {
                    let canon = fs::canonicalize(e.path()).unwrap_or_else(|_| e.path().to_path_buf());
                    if linked_canons.contains(&canon) {
                        return false;
                    }
                }
                true
            }
        });

        for entry_res in walker {
            if is_cancelled() {
                warnings.push(ScanWarning {
                    rel_path: String::new(),
                    reason: "Scan cancelled by user.".to_string(),
                });
                break;
            }
            let entry = match entry_res {
                Ok(e) => e,
                Err(err) => {
                    warnings.push(ScanWarning {
                        rel_path: String::new(),
                        reason: format!("Walk error: {err}"),
                    });
                    continue;
                }
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let ext_lower = path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !is_supported_ext(&ext_lower) {
                continue;
            }

            let raw_rel = match normalize_rel_path(root_ref, path) {
                Ok(r) => r,
                Err(err) => {
                    warnings.push(ScanWarning {
                        rel_path: path.to_string_lossy().into_owned(),
                        reason: err.message,
                    });
                    continue;
                }
            };
            let rel_path = match &link_prefix {
                Some(prefix) => format!("{prefix}/{raw_rel}"),
                None => raw_rel,
            };
            assert_relative_path(&rel_path)?;
            seen_rel_paths.insert(rel_path.clone());
            scanned_files += 1;

            let meta = match fs::metadata(path) {
                Ok(m) => m,
                Err(err) => {
                    warnings.push(ScanWarning {
                        rel_path,
                        reason: format!("Failed to read metadata: {err}"),
                    });
                    continue;
                }
            };
            let size_bytes = meta.len();
            let mtime_secs = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64);

            let mut existing_id = None;
            if let Some((id, prev_size, prev_mtime, prev_status, prev_phash, has_analysis)) =
                existing.get(&rel_path)
            {
                existing_id = Some(*id);
                let mtime_matches = match (prev_mtime, mtime_secs) {
                    (Some(a), Some(b)) => *a == b,
                    _ => true, // Legacy rows without stored mtime rely on size_bytes until next update
                };
                if incremental
                    && *prev_size == size_bytes
                    && mtime_matches
                    && prev_status != "missing"
                    && (*has_analysis || prev_phash == PHASH_CORRUPT || prev_phash == PHASH_UNSUPPORTED)
                {
                    if prev_phash == PHASH_CORRUPT {
                        corrupt_count += 1;
                    }
                    skipped_unchanged += 1;
                    continue;
                }
            }

            let file_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("unknown")
                .to_string();
            let raw_folder = parent_rel_folder(&rel_path);
            let folder_rel = if raw_folder.is_empty() {
                ".".to_string()
            } else {
                raw_folder
            };

            pending.push(PendingScanFile {
                abs_path: path.to_path_buf(),
                rel_path,
                folder_rel,
                file_name,
                ext_lower,
                size_bytes,
                mtime_secs,
                existing_id,
            });
        }
    }

    // Phase 2: parallel multi-core SHA-256 + image decode + pHash + blur/brightness analysis
    let total_pending = pending.len();
    let analyzed_rows: Mutex<Vec<AnalyzedFileRow>> = Mutex::new(Vec::with_capacity(total_pending));
    let hard_warnings: Mutex<Vec<ScanWarning>> = Mutex::new(Vec::new());
    let hard_corrupt = AtomicUsize::new(0);
    let next_idx = AtomicUsize::new(0);
    let done_count = AtomicUsize::new(0);

    if total_pending > 0 && !is_cancelled() {
        // Cap at 2 workers to cut peak decoded-bitmap RAM by ~50% and prevent USB HDD thrashing
        let workers = std::thread::available_parallelism()
            .map(|n| n.get().saturating_sub(1))
            .unwrap_or(2)
            .clamp(1, 2)
            .min(total_pending);

        let notify_step = if total_pending <= 40 { 1 } else { 3 };
        let pending_ref = &pending;

        std::thread::scope(|s| {
            for _ in 0..workers {
                s.spawn(|| loop {
                    if is_cancelled() {
                        break;
                    }
                    let i = next_idx.fetch_add(1, Ordering::Relaxed);
                    if i >= total_pending {
                        break;
                    }
                    let item = &pending_ref[i];

                    let sha256 = match compute_sha256(&item.abs_path) {
                        Ok(h) => h,
                        Err(err) => {
                            hard_corrupt.fetch_add(1, Ordering::Relaxed);
                            if let Ok(mut w) = hard_warnings.lock() {
                                w.push(ScanWarning {
                                    rel_path: item.rel_path.clone(),
                                    reason: format!("Failed to hash file: {}", err.message),
                                });
                            }
                            let done = done_count.fetch_add(1, Ordering::Relaxed) + 1;
                            if done % notify_step == 0 || done == total_pending {
                                on_progress(done as u64, total_pending as u64, &item.file_name);
                            }
                            continue;
                        }
                    };

                    let mut corrupt = false;
                    let mut warning = None;
                    let (phash, width, height, auto_category, is_blurry, is_dark, sharpness, brightness) =
                        if RASTER_EXTS.contains(&item.ext_lower.as_str()) {
                            match image::open(&item.abs_path) {
                                Ok(img) => {
                                    let w = img.width();
                                    let h = img.height();
                                    // Downscale once and drop full-resolution bitmap immediately to save RAM & CPU
                                    let preview =
                                        img.resize(256, 256, image::imageops::FilterType::Triangle);
                                    drop(img);
                                    let ph = compute_phash(&preview);
                                    let m = analyze_image_with_path(
                                        &preview,
                                        &item.rel_path,
                                        &item.file_name,
                                        &item.ext_lower,
                                        w,
                                        h,
                                    );
                                    (
                                        ph,
                                        Some(w),
                                        Some(h),
                                        m.auto_category,
                                        m.is_blurry,
                                        m.is_dark,
                                        Some(m.sharpness),
                                        Some(m.brightness),
                                    )
                                }
                                Err(err) => {
                                    corrupt = true;
                                    warning = Some(ScanWarning {
                                        rel_path: item.rel_path.clone(),
                                        reason: format!(
                                            "Unreadable/corrupt image ({err}); using placeholder_fallback.png"
                                        ),
                                    });
                                    (
                                        PHASH_CORRUPT.to_string(),
                                        None,
                                        None,
                                        fallback_category_with_path(&item.rel_path, &item.file_name),
                                        false,
                                        false,
                                        None,
                                        None,
                                    )
                                }
                            }
                        } else if VIDEO_EXTS.contains(&item.ext_lower.as_str()) {
                            (
                                PHASH_UNSUPPORTED.to_string(),
                                None,
                                None,
                                AutoCategory::Video,
                                false,
                                false,
                                None,
                                None,
                            )
                        } else {
                            warning = Some(ScanWarning {
                                rel_path: item.rel_path.clone(),
                                reason: format!(
                                    "Best-effort indexing for .{} (full raster preview/pHash unavailable)",
                                    item.ext_lower
                                ),
                            });
                            (
                                PHASH_UNSUPPORTED.to_string(),
                                None,
                                None,
                                fallback_category_with_path(&item.rel_path, &item.file_name),
                                false,
                                false,
                                None,
                                None,
                            )
                        };

                    let taken_at = extract_taken_at(&item.abs_path, &item.ext_lower, &item.file_name);

                    if let Ok(mut out) = analyzed_rows.lock() {
                        out.push(AnalyzedFileRow {
                            existing_id: item.existing_id,
                            rel_path: item.rel_path.clone(),
                            folder_rel: item.folder_rel.clone(),
                            file_name: item.file_name.clone(),
                            ext_lower: item.ext_lower.clone(),
                            size_bytes: item.size_bytes,
                            mtime_secs: item.mtime_secs,
                            sha256,
                            phash,
                            width,
                            height,
                            auto_category,
                            is_blurry,
                            is_dark,
                            sharpness,
                            brightness,
                            taken_at,
                            corrupt,
                            warning,
                        });
                    }

                    let done = done_count.fetch_add(1, Ordering::Relaxed) + 1;
                    if done % notify_step == 0 || done == total_pending {
                        on_progress(done as u64, total_pending as u64, &item.file_name);
                    }
                });
            }
        });
    }

    corrupt_count += hard_corrupt.load(Ordering::Relaxed) as u64;
    if let Ok(mut w) = hard_warnings.into_inner() {
        warnings.append(&mut w);
    }
    let rows_to_commit = analyzed_rows.into_inner().unwrap_or_default();

    // Phase 3: single SQLite transaction commit for maximum speed
    let mut added = 0u64;
    let mut updated = 0u64;
    let mut marked_missing = 0u64;

    let tx = conn.unchecked_transaction()?;
    {
        let mut upd_stmt = tx.prepare_cached(
            "UPDATE photos
             SET sha256 = ?1, phash = ?2, file_name = ?3, ext = ?4, size_bytes = ?5,
                 taken_at = ?6, width = ?7, height = ?8, status = 'active',
                 auto_category = ?9, is_blurry = ?10, is_dark = ?11, sharpness = ?12, brightness = ?13,
                 mtime_secs = ?14, folder_rel = ?15,
                 updated_at = datetime('now')
             WHERE id = ?16",
        )?;
        let mut ins_stmt = tx.prepare_cached(
            "INSERT INTO photos (sha256, phash, rel_path, file_name, ext, size_bytes, taken_at, width, height, status, auto_category, is_blurry, is_dark, sharpness, brightness, mtime_secs, folder_rel)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'active', ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        )?;

        for row in rows_to_commit {
            if row.corrupt {
                corrupt_count += 1;
            }
            if let Some(w) = row.warning {
                warnings.push(w);
            }
            if let Some(id) = row.existing_id {
                upd_stmt.execute(params![
                    row.sha256,
                    row.phash,
                    row.file_name,
                    row.ext_lower,
                    row.size_bytes as i64,
                    row.taken_at,
                    row.width.map(|v| v as i64),
                    row.height.map(|v| v as i64),
                    row.auto_category.as_str(),
                    row.is_blurry as i64,
                    row.is_dark as i64,
                    row.sharpness,
                    row.brightness,
                    row.mtime_secs,
                    row.folder_rel,
                    id
                ])?;
                updated += 1;
            } else {
                ins_stmt.execute(params![
                    row.sha256,
                    row.phash,
                    row.rel_path,
                    row.file_name,
                    row.ext_lower,
                    row.size_bytes as i64,
                    row.taken_at,
                    row.width.map(|v| v as i64),
                    row.height.map(|v| v as i64),
                    row.auto_category.as_str(),
                    row.is_blurry as i64,
                    row.is_dark as i64,
                    row.sharpness,
                    row.brightness,
                    row.mtime_secs,
                    row.folder_rel,
                ])?;
                added += 1;
            }
        }

        // Mark previously active records that disappeared from disk as missing (only when scan completed!)
        if !is_cancelled() {
            let mut miss_stmt = tx.prepare_cached(
                "UPDATE photos SET status = 'missing', updated_at = datetime('now') WHERE id = ?1",
            )?;
            for (rel_path, (id, _, _, status, _, _)) in &existing {
                if status == "active" && !seen_rel_paths.contains(rel_path) {
                    miss_stmt.execute(params![id])?;
                    marked_missing += 1;
                }
            }
        } else {
            warnings.push(ScanWarning {
                rel_path: String::new(),
                reason: "Scan cancelled by user; analyzed items were saved.".to_string(),
            });
        }
    }
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(ScanSummary {
        scanned_files,
        added,
        updated,
        skipped_unchanged,
        marked_missing,
        corrupt_count,
        warnings,
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

/// Optional flash-wear / portable cache pruning helper for `<vault_root>/vault/thumbs/`.
/// Evicts oldest-modified entries when total bytes exceed `max_bytes`.
pub fn prune_thumb_cache(thumbs_dir: &Path, max_bytes: u64) -> EngineResult<u64> {
    if !thumbs_dir.exists() {
        return Ok(0);
    }
    let mut entries = Vec::new();
    let mut total = 0u64;
    for entry in WalkDir::new(thumbs_dir).into_iter().flatten() {
        if entry.file_type().is_file() {
            if let Ok(meta) = entry.metadata() {
                let len = meta.len();
                let mtime = meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH);
                total += len;
                entries.push((entry.path().to_path_buf(), len, mtime));
            }
        }
    }
    if total <= max_bytes {
        return Ok(0);
    }
    entries.sort_by_key(|(_, _, mtime)| *mtime);
    let mut removed = 0u64;
    for (path, len, _) in entries {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
            removed += 1;
        }
    }
    Ok(removed)
}

pub fn generate_thumbnails(
    conn: &Connection,
    vault_root: &Path,
    max_cache_mb: u64,
    read_only: bool,
) -> EngineResult<ThumbGenResult> {
    generate_thumbnails_with_progress(conn, vault_root, max_cache_mb, read_only, |_, _, _| {})
}

/// Target maximum dimension for packed grid & filmstrip thumbnails.
/// 400px looks razor-sharp on 125%–150% HiDPI laptop displays while using ~40x less RAM than 12MP–48MP originals.
pub const THUMB_MAX_DIM: u32 = 400;

/// Path to the packed SQLite thumbnail store (`<vault_root>/vault/thumbs.sqlite`).
/// Storing 400px JPEGs in one indexed file eliminates tens of thousands of tiny NTFS files on USB HDDs.
pub fn thumbs_db_path(vault_root: &Path) -> PathBuf {
    vault_root.join("vault").join("thumbs.sqlite")
}

fn open_thumbs_db(vault_root: &Path, read_only: bool) -> EngineResult<Connection> {
    let db_path = thumbs_db_path(vault_root);
    if read_only {
        let conn = Connection::open_with_flags(&db_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_millis(3000))?;
        let _ = conn.execute_batch("PRAGMA cache_size = -4000; PRAGMA mmap_size = 0;");
        return Ok(conn);
    }
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(&db_path)?;
    conn.busy_timeout(std::time::Duration::from_millis(5000))?;
    let _ = conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA cache_size = -4000;
         CREATE TABLE IF NOT EXISTS thumbs (
           key TEXT PRIMARY KEY,
           jpeg BLOB NOT NULL,
           size_bytes INTEGER NOT NULL,
           updated_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_thumbs_updated ON thumbs(updated_at ASC);",
    );
    Ok(conn)
}

fn encode_oriented_preview_jpeg(src_abs: &Path, max_dim: u32, quality: u8) -> Option<Vec<u8>> {
    let img = image::open(src_abs).ok()?;
    let ext = src_abs
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let oriented = if ext == "jpg" || ext == "jpeg" {
        apply_exif_orientation(img, read_jpeg_exif_orientation(src_abs))
    } else {
        img
    };
    let thumb = oriented.thumbnail(max_dim, max_dim).to_rgb8();
    drop(oriented);
    let init_cap = if max_dim <= 400 {
        20 * 1024
    } else if max_dim <= 800 {
        48 * 1024
    } else {
        128 * 1024
    };
    let mut buf: Vec<u8> = Vec::with_capacity(init_cap);
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality);
    if enc.encode_image(&thumb).is_ok() {
        Some(buf)
    } else {
        None
    }
}

fn encode_oriented_thumb_jpeg(src_abs: &Path) -> Option<Vec<u8>> {
    encode_oriented_preview_jpeg(src_abs, THUMB_MAX_DIM, 80)
}

static DECODE_GATE: OnceLock<DecodeGate> = OnceLock::new();

fn acquire_decode_permit() -> DecodePermitGuard<'static> {
    DECODE_GATE.get_or_init(|| DecodeGate::new(2)).acquire()
}

/// Generates an EXIF-oriented, aspect-preserving JPEG preview bounded to `max_dim` (clamped `200..=2048`).
/// Shares the global 2-permit decode gate with thumbnails so concurrent grid/loupe requests cannot spike RAM.
pub fn render_bounded_preview_jpeg(abs_source: &Path, max_dim: u32) -> Option<Vec<u8>> {
    let ext = abs_source
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !RASTER_EXTS.contains(&ext.as_str()) {
        return None;
    }
    let clamped_dim = max_dim.clamp(200, 2048);
    let quality = if clamped_dim <= 800 { 82 } else { 85 };
    let _decode_permit = acquire_decode_permit();
    encode_oriented_preview_jpeg(abs_source, clamped_dim, quality)
}

struct DecodeGate {
    permits: Mutex<usize>,
    cvar: Condvar,
}

struct DecodePermitGuard<'a> {
    gate: &'a DecodeGate,
}

impl<'a> Drop for DecodePermitGuard<'a> {
    fn drop(&mut self) {
        if let Ok(mut p) = self.gate.permits.lock() {
            *p += 1;
            self.gate.cvar.notify_one();
        }
    }
}

impl DecodeGate {
    fn new(max: usize) -> Self {
        Self {
            permits: Mutex::new(max),
            cvar: Condvar::new(),
        }
    }

    fn acquire(&self) -> DecodePermitGuard<'_> {
        let mut p = self.permits.lock().unwrap_or_else(|e| e.into_inner());
        while *p == 0 {
            p = self.cvar.wait(p).unwrap_or_else(|e| e.into_inner());
        }
        *p -= 1;
        DecodePermitGuard { gate: self }
    }
}

/// Reads a cached 400px JPEG thumbnail from packed `vault/thumbs.sqlite`, or generates & caches it
/// on-the-fly from `abs_source` on a cache miss so WebView2 never decodes full 12MP–48MP originals
/// inside Grid or Filmstrip cards. At most 2 full-resolution images are decoded concurrently.
pub fn read_or_generate_packed_thumb(
    vault_root: &Path,
    key: &str,
    abs_source: Option<&Path>,
) -> Option<Vec<u8>> {
    static THUMB_WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

    if let Some(bytes) = read_packed_thumb(vault_root, key) {
        return Some(bytes);
    }
    let clean_key: String = key
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_key.is_empty() {
        return None;
    }
    let src = abs_source?;
    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !RASTER_EXTS.contains(&ext.as_str()) {
        return None;
    }
    let _decode_permit = acquire_decode_permit();
    let jpeg = encode_oriented_thumb_jpeg(src)?;
    drop(_decode_permit);

    // Best-effort serialize write to thumbs.sqlite (if vault is read-only, still return the resized JPEG!)
    let wlock = THUMB_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    if let Ok(_guard) = wlock.lock() {
        if let Ok(tconn) = open_thumbs_db(vault_root, false) {
            let now_secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            let _ = tconn.execute(
                "INSERT OR REPLACE INTO thumbs (key, jpeg, size_bytes, updated_at) VALUES (?1, ?2, ?3, ?4)",
                params![clean_key, jpeg, jpeg.len() as i64, now_secs],
            );
        }
    }
    Some(jpeg)
}

static THUMB_READER: OnceLock<Mutex<Option<(PathBuf, Connection)>>> = OnceLock::new();

/// Releases the cached read-only `vault/thumbs.sqlite` connection so Windows can truncate WAL
/// files and release all file handles before safely unplugging a portable drive.
pub fn close_thumb_reader() {
    if let Some(holder) = THUMB_READER.get() {
        if let Ok(mut guard) = holder.lock() {
            *guard = None;
        }
    }
}

/// Reads a cached 400px JPEG thumbnail from packed `vault/thumbs.sqlite` using a reused
/// read-only connection (avoids re-opening SQLite on every image request on spinning HDDs),
/// falling back cleanly to legacy loose `vault/thumbs/<key>.jpg` files if present.
pub fn read_packed_thumb(vault_root: &Path, key: &str) -> Option<Vec<u8>> {
    let clean_key: String = key
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_key.is_empty() {
        return None;
    }
    let db_path = thumbs_db_path(vault_root);
    if db_path.exists() {
        let holder = THUMB_READER.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = holder.lock() {
            let needs_open = guard
                .as_ref()
                .map(|(p, _)| p != &db_path)
                .unwrap_or(true);
            if needs_open {
                *guard = open_thumbs_db(vault_root, true).ok().map(|c| (db_path.clone(), c));
            }
            if let Some((_, ref conn)) = *guard {
                match conn.query_row(
                    "SELECT jpeg FROM thumbs WHERE key = ?1",
                    params![clean_key],
                    |r| r.get::<_, Vec<u8>>(0),
                ) {
                    Ok(blob) if !blob.is_empty() => return Some(blob),
                    Ok(_) => {}
                    Err(rusqlite::Error::QueryReturnedNoRows) => {}
                    Err(_) => {
                        // Connection may be stale after VACUUM/rebuild — drop & retry once
                        *guard = open_thumbs_db(vault_root, true).ok().map(|c| (db_path.clone(), c));
                        if let Some((_, ref conn2)) = *guard {
                            if let Ok(blob) = conn2.query_row(
                                "SELECT jpeg FROM thumbs WHERE key = ?1",
                                params![clean_key],
                                |r| r.get::<_, Vec<u8>>(0),
                            ) {
                                if !blob.is_empty() {
                                    return Some(blob);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    // Legacy loose-file fallback
    let legacy = vault_root
        .join("vault")
        .join("thumbs")
        .join(format!("{clean_key}.jpg"));
    fs::read(legacy).ok().filter(|b| !b.is_empty())
}

/// Flushes `vault/thumbs.sqlite` WAL cleanly so the drive is safe to unplug.
pub fn flush_thumbs_wal(vault_root: &Path) {
    close_thumb_reader();
    let db_path = thumbs_db_path(vault_root);
    if db_path.exists() {
        if let Ok(tconn) = open_thumbs_db(vault_root, false) {
            let _ = tconn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }
}

/// Bounds-checked JPEG EXIF Orientation (tag 0x0112) reader supporting both MM and II TIFF byte orders.
/// Returns `1` (normal) for non-JPEGs or any missing/malformed EXIF segment.
pub fn read_jpeg_exif_orientation(path: &Path) -> u16 {
    let Ok(mut f) = fs::File::open(path) else {
        return 1;
    };
    let mut buf = vec![0u8; 64 * 1024];
    let Ok(n) = f.read(&mut buf) else {
        return 1;
    };
    buf.truncate(n);
    if buf.len() < 12 || buf[0] != 0xFF || buf[1] != 0xD8 {
        return 1;
    }

    let mut pos = 2usize;
    while pos + 4 <= buf.len() {
        if buf[pos] != 0xFF {
            pos += 1;
            continue;
        }
        let marker = buf[pos + 1];
        if marker == 0xDA || marker == 0xD9 {
            break; // Start of Scan / End of Image
        }
        if marker == 0x00 || (0xD0..=0xD7).contains(&marker) || marker == 0x01 {
            pos += 2;
            continue;
        }
        let seg_len = u16::from_be_bytes([buf[pos + 2], buf[pos + 3]]) as usize;
        if seg_len < 2 || pos + 2 + seg_len > buf.len() {
            break;
        }
        if marker == 0xE1 && seg_len >= 16 && &buf[pos + 4..pos + 10] == b"Exif\0\0" {
            let tiff = &buf[pos + 10..pos + 2 + seg_len];
            if tiff.len() < 8 {
                return 1;
            }
            let le = match &tiff[0..2] {
                b"II" => true,
                b"MM" => false,
                _ => return 1,
            };
            let rd_u16 = |off: usize| -> Option<u16> {
                let s = tiff.get(off..off + 2)?;
                Some(if le {
                    u16::from_le_bytes([s[0], s[1]])
                } else {
                    u16::from_be_bytes([s[0], s[1]])
                })
            };
            let rd_u32 = |off: usize| -> Option<u32> {
                let s = tiff.get(off..off + 4)?;
                Some(if le {
                    u32::from_le_bytes([s[0], s[1], s[2], s[3]])
                } else {
                    u32::from_be_bytes([s[0], s[1], s[2], s[3]])
                })
            };
            if rd_u16(2) != Some(42) {
                return 1;
            }
            let Some(ifd_off) = rd_u32(4).map(|v| v as usize) else {
                return 1;
            };
            let Some(entry_count) = rd_u16(ifd_off).map(|v| v as usize) else {
                return 1;
            };
            for i in 0..entry_count.min(128) {
                let eoff = ifd_off + 2 + i * 12;
                if eoff + 12 > tiff.len() {
                    break;
                }
                if rd_u16(eoff) == Some(0x0112) {
                    if let Some(val) = rd_u16(eoff + 8) {
                        return if (1..=8).contains(&val) { val } else { 1 };
                    }
                }
            }
            return 1;
        }
        pos += 2 + seg_len;
    }
    1
}

/// Applies JPEG EXIF orientation transform so portrait phone thumbnails never render sideways.
pub fn apply_exif_orientation(img: image::DynamicImage, orient: u16) -> image::DynamicImage {
    match orient {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

/// Generates bounded 320px JPEG thumbnails in parallel and packs them into `vault/thumbs.sqlite`.
/// Deduplicates by SHA-256 so exact duplicate photos share a single cached thumbnail blob.
pub fn generate_thumbnails_with_progress<F>(
    conn: &Connection,
    vault_root: &Path,
    max_cache_mb: u64,
    read_only: bool,
    on_progress: F,
) -> EngineResult<ThumbGenResult>
where
    F: Fn(u64, u64, &str) + Sync,
{
    if read_only {
        return Err(IpcError::read_only(
            "Cannot generate thumbnail cache on a read-only vault mount.",
        ));
    }
    let start = Instant::now();
    let thumbs_dir = vault_root.join("vault").join("thumbs");
    let _ = fs::create_dir_all(&thumbs_dir);
    let tconn = open_thumbs_db(vault_root, false)?;

    // Load already-packed keys
    let mut packed_keys: HashSet<String> = HashSet::new();
    {
        let mut stmt = tconn.prepare("SELECT key FROM thumbs")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for r in rows.flatten() {
            packed_keys.insert(r);
        }
    }

    let links = load_links(vault_root);
    let mut stmt = conn.prepare(
        "SELECT sha256, rel_path, ext, phash FROM photos WHERE status = 'active'",
    )?;
    let rows: Vec<(String, String, String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut seen_sha: HashSet<String> = HashSet::new();
    let mut jobs: Vec<(String, PathBuf)> = Vec::new();
    let mut existing = 0u64;
    let mut skipped = 0u64;

    for (sha256, rel_path, ext, phash) in rows {
        let ext_lower = ext.to_ascii_lowercase();
        if !RASTER_EXTS.contains(&ext_lower.as_str())
            || phash == PHASH_CORRUPT
            || phash == PHASH_UNSUPPORTED
            || sha256.is_empty()
        {
            skipped += 1;
            continue;
        }
        let key = sha256[..16.min(sha256.len())].to_string();
        if !seen_sha.insert(key.clone()) {
            continue;
        }
        if packed_keys.contains(&key) {
            existing += 1;
            continue;
        }
        let Ok(src_abs) = resolve_photo_abs_path(vault_root, &links, &rel_path) else {
            skipped += 1;
            continue;
        };
        if !src_abs.exists() {
            skipped += 1;
            continue;
        }
        jobs.push((key, src_abs));
    }

    let total_jobs = jobs.len();
    let mut generated = 0u64;
    let skipped_atom = AtomicUsize::new(0);
    let done_atom = AtomicUsize::new(0);

    // Process jobs in streaming chunks of 64 so peak thumbnail RAM stays ~2 MB even on huge libraries.
    if total_jobs > 0 && !is_cancelled() {
        let workers = std::thread::available_parallelism()
            .map(|n| n.get().saturating_sub(1))
            .unwrap_or(2)
            .clamp(1, 2);
        let notify_step = if total_jobs <= 40 { 1 } else { 3 };
        let now_secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        for chunk in jobs.chunks(64) {
            if is_cancelled() {
                break;
            }
            let chunk_len = chunk.len();
            let chunk_workers = workers.min(chunk_len);
            let next_idx = AtomicUsize::new(0);
            let chunk_blobs: Mutex<Vec<(String, Vec<u8>)>> = Mutex::new(Vec::with_capacity(chunk_len));

            std::thread::scope(|s| {
                for _ in 0..chunk_workers {
                    s.spawn(|| loop {
                        if is_cancelled() {
                            break;
                        }
                        let i = next_idx.fetch_add(1, Ordering::Relaxed);
                        if i >= chunk_len {
                            break;
                        }
                        let (key, src_abs) = &chunk[i];
                        if let Some(jpeg) = encode_oriented_thumb_jpeg(src_abs) {
                            if let Ok(mut out) = chunk_blobs.lock() {
                                out.push((key.clone(), jpeg));
                            }
                        } else {
                            skipped_atom.fetch_add(1, Ordering::Relaxed);
                        }
                        let done = done_atom.fetch_add(1, Ordering::Relaxed) + 1;
                        if done % notify_step == 0 || done == total_jobs {
                            on_progress(done as u64, total_jobs as u64, key);
                        }
                    });
                }
            });

            let blobs = chunk_blobs.into_inner().unwrap_or_default();
            if !blobs.is_empty() {
                generated += blobs.len() as u64;
                let tx = tconn.unchecked_transaction()?;
                {
                    let mut ins = tx.prepare_cached(
                        "INSERT OR REPLACE INTO thumbs (key, jpeg, size_bytes, updated_at) VALUES (?1, ?2, ?3, ?4)",
                    )?;
                    for (key, jpeg) in blobs {
                        let sz = jpeg.len() as i64;
                        ins.execute(params![key, jpeg, sz, now_secs])?;
                    }
                }
                tx.commit()?;
            }
        }
    }

    skipped += skipped_atom.load(Ordering::Relaxed) as u64;

    // Prune oldest packed blobs if exceeding max_cache_mb
    let max_bytes = max_cache_mb.max(16) * 1024 * 1024;
    let mut cache_bytes: u64 = tconn
        .query_row("SELECT COALESCE(SUM(size_bytes), 0) FROM thumbs", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap_or(0)
        .max(0) as u64;
    let mut pruned = 0u64;
    if cache_bytes > max_bytes {
        let mut stmt = tconn.prepare("SELECT key, size_bytes FROM thumbs ORDER BY updated_at ASC")?;
        let victims: Vec<(String, u64)> = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?.max(0) as u64)))?
            .flatten()
            .collect();
        drop(stmt);
        let tx = tconn.unchecked_transaction()?;
        {
            let mut del = tx.prepare_cached("DELETE FROM thumbs WHERE key = ?1")?;
            for (k, sz) in victims {
                if cache_bytes <= max_bytes {
                    break;
                }
                if del.execute(params![k]).is_ok() {
                    cache_bytes = cache_bytes.saturating_sub(sz);
                    pruned += 1;
                }
            }
        }
        tx.commit()?;
    }
    let _ = tconn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

    Ok(ThumbGenResult {
        generated,
        existing,
        skipped,
        pruned,
        cache_bytes,
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

/// Clears packed `vault/thumbs.sqlite` AND removes any legacy loose JPEG thumbnails inside `vault/thumbs/`.
pub fn clear_thumb_cache(vault_root: &Path, read_only: bool) -> EngineResult<u64> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot clear thumbnail cache on a read-only vault mount.",
        ));
    }
    close_thumb_reader();
    let mut removed = 0u64;
    let db_path = thumbs_db_path(vault_root);
    if db_path.exists() {
        if let Ok(tconn) = open_thumbs_db(vault_root, false) {
            let cnt: i64 = tconn
                .query_row("SELECT COUNT(*) FROM thumbs", [], |r| r.get(0))
                .unwrap_or(0);
            removed += cnt.max(0) as u64;
            let _ = tconn.execute("DELETE FROM thumbs", []);
            let _ = tconn.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }
    let thumbs_dir = vault_root.join("vault").join("thumbs");
    if thumbs_dir.exists() {
        for entry in WalkDir::new(&thumbs_dir).into_iter().flatten() {
            if entry.file_type().is_file() {
                let ext = entry
                    .path()
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if ext == "jpg" || ext == "jpeg" || ext == "tmp" {
                    if fs::remove_file(entry.path()).is_ok() {
                        removed += 1;
                    }
                }
            }
        }
    }
    Ok(removed)
}
