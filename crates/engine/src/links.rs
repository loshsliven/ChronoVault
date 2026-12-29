use std::fs;
use std::path::{Component, Path, PathBuf};

use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

use crate::db::rebuild_fts_index;
use crate::error::{EngineResult, IpcError};
use crate::models::LinkedFolder;
use crate::paths::{assert_relative_path, resolve_abs_path};

pub const LINK_PREFIX: &str = "@link/";

fn links_file_path(vault_root: &Path) -> PathBuf {
    vault_root.join("vault").join("linked_folders.json")
}

fn stable_link_id(seed: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(seed.to_lowercase().as_bytes());
    let digest = hex::encode(hasher.finalize());
    digest[..10].to_string()
}

fn strip_verbatim(p: &Path) -> String {
    let s = p.to_string_lossy().into_owned();
    if let Some(unc_rest) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc_rest}")
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s
    }
}

fn split_drive_and_segments(path: &Path) -> (Option<String>, Vec<String>) {
    let clean = strip_verbatim(path);
    let bytes = clean.as_bytes();
    // Handle Windows drive letter prefix like `E:\foo\bar` or `E:/foo/bar`
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = clean[..2].to_ascii_lowercase();
        let rest = &clean[2..];
        let segs = rest
            .split(['/', '\\'])
            .filter(|s| !s.is_empty() && *s != ".")
            .map(|s| s.to_string())
            .collect();
        return (Some(drive), segs);
    }
    let clean_path = Path::new(&clean);
    let segs = clean_path
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => Some(os.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    (None, segs)
}

fn same_segment(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.eq_ignore_ascii_case(b)
    } else {
        a == b
    }
}

fn same_abs_path(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.eq_ignore_ascii_case(b)
    } else {
        a == b
    }
}

/// Computes a portable forward-slash relative path from `vault_root` to `target`
/// when both live on the same drive/root (e.g. `../AllPhotos`), so moving a portable
/// drive between PCs (`E:\` -> `G:\`) keeps linked folders connected automatically.
pub fn compute_rel_to_vault(vault_root: &Path, target: &Path) -> Option<String> {
    let v_canon = fs::canonicalize(vault_root).unwrap_or_else(|_| vault_root.to_path_buf());
    let t_canon = fs::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
    let (v_drive, v_segs) = split_drive_and_segments(&v_canon);
    let (t_drive, t_segs) = split_drive_and_segments(&t_canon);

    if v_drive != t_drive {
        return None;
    }

    let mut common = 0usize;
    while common < v_segs.len() && common < t_segs.len() && same_segment(&v_segs[common], &t_segs[common]) {
        common += 1;
    }

    // On POSIX (no drive prefix), require at least one shared top-level component so
    // unrelated absolute locations (e.g. /home/user vs /mnt/disk) aren't stored as fragile ../../../ paths.
    if v_drive.is_none() && common == 0 {
        return None;
    }

    let mut out: Vec<String> = Vec::new();
    for _ in common..v_segs.len() {
        out.push("..".to_string());
    }
    for seg in &t_segs[common..] {
        out.push(seg.clone());
    }
    if out.is_empty() {
        Some(".".to_string())
    } else {
        Some(out.join("/"))
    }
}

/// Resolves a stored `rel_to_vault` forward-slash path (allowing `..` segments) against `vault_root`.
pub fn resolve_rel_to_vault(vault_root: &Path, rel: &str) -> PathBuf {
    let mut out = vault_root.to_path_buf();
    for seg in rel.split(['/', '\\']) {
        match seg {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    if let Ok(canon) = fs::canonicalize(&out) {
        PathBuf::from(strip_verbatim(&canon))
    } else {
        out
    }
}

/// Loads linked external folders from `<vault_root>/vault/linked_folders.json`.
/// Keeping machine paths outside `catalog.sqlite` preserves drive-letter independence in the DB,
/// and resolving `rel_to_vault` keeps portable-drive links online across drive-letter changes.
pub fn load_links(vault_root: &Path) -> Vec<LinkedFolder> {
    let path = links_file_path(vault_root);
    let Ok(raw) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let mut list: Vec<LinkedFolder> = serde_json::from_str(&raw).unwrap_or_default();
    for item in &mut list {
        if let Some(ref rel) = item.rel_to_vault {
            let candidate = resolve_rel_to_vault(vault_root, rel);
            if candidate.exists() && candidate.is_dir() {
                item.abs_path = strip_verbatim(&fs::canonicalize(&candidate).unwrap_or(candidate));
                item.available = true;
                continue;
            }
        }
        let pb = Path::new(&item.abs_path);
        item.available = pb.exists() && pb.is_dir();
    }
    list
}

pub fn save_links(vault_root: &Path, links: &[LinkedFolder]) -> EngineResult<()> {
    let path = links_file_path(vault_root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(links)?;
    fs::write(path, json)?;
    Ok(())
}

pub fn add_linked_folders(
    vault_root: &Path,
    abs_paths: &[String],
    read_only: bool,
) -> EngineResult<Vec<LinkedFolder>> {
    add_linked_folders_with_mode(vault_root, abs_paths, read_only, false)
}

pub fn add_linked_folders_with_mode(
    vault_root: &Path,
    abs_paths: &[String],
    read_only: bool,
    link_only: bool,
) -> EngineResult<Vec<LinkedFolder>> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot link folders on a read-only vault mount.",
        ));
    }

    let mut links = load_links(vault_root);
    let vault_canon = fs::canonicalize(vault_root).ok();

    for raw in abs_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let pb = PathBuf::from(trimmed);
        if !pb.exists() {
            return Err(IpcError::missing_file(
                format!("Linked folder does not exist: {trimmed}"),
                None,
            ));
        }
        if !pb.is_dir() {
            return Err(IpcError::invalid_rule(format!(
                "Only folders can be linked (not individual files): {trimmed}"
            )));
        }
        let canon = fs::canonicalize(&pb).unwrap_or(pb.clone());
        // In legacy managed-vault mode, skip linking the vault root itself (already scanned natively).
        if !link_only && vault_canon.as_ref() == Some(&canon) {
            continue;
        }
        let clean_abs = strip_verbatim(&canon);
        let rel_to_vault = vault_canon
            .as_deref()
            .and_then(|vr| compute_rel_to_vault(vr, &canon))
            .or_else(|| compute_rel_to_vault(vault_root, &canon));
        let id = stable_link_id(rel_to_vault.as_deref().unwrap_or(&clean_abs));

        if let Some(existing) = links.iter_mut().find(|l| {
            l.id == id
                || same_abs_path(&l.abs_path, &clean_abs)
                || (rel_to_vault.is_some() && l.rel_to_vault == rel_to_vault)
        }) {
            existing.abs_path = clean_abs;
            existing.rel_to_vault = rel_to_vault;
            existing.available = true;
            continue;
        }

        let label = canon
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&clean_abs)
            .to_string();
        links.push(LinkedFolder {
            id,
            label,
            abs_path: clean_abs,
            rel_to_vault,
            linked_at: Some(chrono::Utc::now().to_rfc3339()),
            available: true,
            excluded_subfolders: Vec::new(),
        });
    }

    save_links(vault_root, &links)?;
    Ok(links)
}

fn escape_sql_like_prefix(prefix: &str) -> String {
    let mut out = String::with_capacity(prefix.len() + 4);
    for ch in prefix.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out.push('%');
    out
}

pub fn remove_linked_folder(
    conn: &Connection,
    vault_root: &Path,
    link_id: &str,
    read_only: bool,
) -> EngineResult<()> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot unlink folders on a read-only vault mount.",
        ));
    }
    let mut links = load_links(vault_root);
    links.retain(|l| l.id != link_id);
    save_links(vault_root, &links)?;

    let prefix = escape_sql_like_prefix(&format!("{LINK_PREFIX}{link_id}/"));
    conn.execute(
        "DELETE FROM photos WHERE rel_path LIKE ?1 ESCAPE '\\'",
        params![prefix],
    )?;
    rebuild_fts_index(conn)?;
    Ok(())
}

/// Unlinks (excludes) an individual nested subfolder inside a linked root (`@link/<id>/sub/path`)
/// without unlinking the parent root and without touching any files on disk.
pub fn exclude_linked_subfolder(
    conn: &Connection,
    vault_root: &Path,
    folder_rel_path: &str,
    read_only: bool,
) -> EngineResult<()> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot unlink subfolders on a read-only vault mount.",
        ));
    }
    let trimmed = folder_rel_path.trim().replace('\\', "/");
    let trimmed = trimmed.trim_end_matches('/');
    let Some(rest) = trimmed.strip_prefix(LINK_PREFIX) else {
        return Err(IpcError::invalid_rule(format!(
            "Only linked folders or their subfolders can be unlinked: {folder_rel_path}"
        )));
    };
    let Some((link_id, sub_raw)) = rest.split_once('/') else {
        // Root linked folder -> unlink the entire root
        return remove_linked_folder(conn, vault_root, rest, read_only);
    };
    let sub = sub_raw.trim_matches('/').to_string();
    if sub.is_empty() {
        return remove_linked_folder(conn, vault_root, link_id, read_only);
    }

    let mut links = load_links(vault_root);
    let Some(link) = links.iter_mut().find(|l| l.id == link_id) else {
        return Err(IpcError::missing_file(
            format!("Linked folder '{link_id}' is not registered."),
            Some(folder_rel_path.to_string()),
        ));
    };

    if !link
        .excluded_subfolders
        .iter()
        .any(|existing| existing.eq_ignore_ascii_case(&sub))
    {
        link.excluded_subfolders.push(sub.clone());
        link.excluded_subfolders.sort();
    }
    save_links(vault_root, &links)?;

    let prefix = escape_sql_like_prefix(&format!("{LINK_PREFIX}{link_id}/{sub}/"));
    conn.execute(
        "DELETE FROM photos WHERE rel_path LIKE ?1 ESCAPE '\\'",
        params![prefix],
    )?;
    rebuild_fts_index(conn)?;
    Ok(())
}

/// Re-includes a previously unlinked subfolder inside a linked root so the next scan indexes it again.
pub fn restore_linked_subfolder(
    vault_root: &Path,
    link_id: &str,
    sub_path: &str,
    read_only: bool,
) -> EngineResult<Vec<LinkedFolder>> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot restore subfolders on a read-only vault mount.",
        ));
    }
    let clean_sub = sub_path.trim().replace('\\', "/");
    let clean_sub = clean_sub.trim_matches('/');
    let mut links = load_links(vault_root);
    if let Some(link) = links.iter_mut().find(|l| l.id == link_id) {
        link.excluded_subfolders
            .retain(|s| !s.eq_ignore_ascii_case(clean_sub));
    }
    save_links(vault_root, &links)?;
    Ok(links)
}

/// Resolves either a standard vault-relative path (`Photos/...`) or a linked folder path
/// (`@link/<id>/...`) to an OS absolute path.
pub fn resolve_photo_abs_path(
    vault_root: &Path,
    links: &[LinkedFolder],
    rel_path: &str,
) -> EngineResult<PathBuf> {
    assert_relative_path(rel_path)?;
    if let Some(rest) = rel_path.strip_prefix(LINK_PREFIX) {
        let Some((link_id, sub)) = rest.split_once('/') else {
            return Err(IpcError::invalid_rule(format!(
                "Malformed linked path: {rel_path}"
            )));
        };
        let Some(link) = links.iter().find(|l| l.id == link_id) else {
            return Err(IpcError::missing_file(
                format!("Linked folder '{link_id}' is not registered."),
                Some(rel_path.to_string()),
            ));
        };
        let mut out = PathBuf::from(&link.abs_path);
        for seg in sub.split('/') {
            out.push(seg);
        }
        return Ok(out);
    }
    resolve_abs_path(vault_root, rel_path)
}
