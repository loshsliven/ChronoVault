use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use crate::error::{EngineResult, IpcError};

const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

const MAX_SEGMENT_LEN: usize = 120;
const MAX_REL_PATH_LEN: usize = 240;

/// Enforce that persisted catalog paths are strictly vault-relative forward-slash paths.
/// Rejects Windows drive letters (`C:\`, `D:\`), POSIX roots, `/media/`, `/mnt/`, and `..`.
pub fn assert_relative_path(rel: &str) -> EngineResult<()> {
    if rel.is_empty() {
        return Err(IpcError::invalid_rule("Relative path cannot be empty"));
    }
    if rel.contains('\\') {
        return Err(IpcError::invalid_rule(format!(
            "Relative path must use '/' separators: {rel}"
        )));
    }
    if rel.starts_with('/') {
        return Err(IpcError::invalid_rule(format!(
            "Absolute POSIX path forbidden in catalog: {rel}"
        )));
    }
    if rel.starts_with("/media/") || rel.starts_with("/mnt/") {
        return Err(IpcError::invalid_rule(format!(
            "Mount-point absolute path forbidden in catalog: {rel}"
        )));
    }
    let bytes = rel.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(IpcError::invalid_rule(format!(
            "Windows drive-letter path forbidden in catalog: {rel}"
        )));
    }
    for seg in rel.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(IpcError::invalid_rule(format!(
                "Invalid path segment in relative path: {rel}"
            )));
        }
    }
    Ok(())
}

/// Converts an absolute path inside `vault_root` into a normalized forward-slash relative path.
pub fn normalize_rel_path(vault_root: &Path, abs_path: &Path) -> EngineResult<String> {
    let stripped = abs_path.strip_prefix(vault_root).map_err(|_| {
        IpcError::io_conflict(
            format!(
                "Path '{}' is outside vault root '{}'",
                abs_path.display(),
                vault_root.display()
            ),
            None,
        )
    })?;
    let mut parts = Vec::new();
    for comp in stripped.components() {
        match comp {
            Component::Normal(os) => parts.push(os.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => {
                return Err(IpcError::io_conflict(
                    format!("Unsupported path component in '{}'", abs_path.display()),
                    None,
                ))
            }
        }
    }
    let rel = parts.join("/");
    assert_relative_path(&rel)?;
    Ok(rel)
}

/// Resolves a validated relative path against `vault_root` using the host OS separator.
pub fn resolve_abs_path(vault_root: &Path, rel_path: &str) -> EngineResult<PathBuf> {
    assert_relative_path(rel_path)?;
    let mut out = vault_root.to_path_buf();
    for seg in rel_path.split('/') {
        out.push(seg);
    }
    Ok(out)
}

/// Returns the parent folder relative path, or empty string if the file sits at the vault root.
pub fn parent_rel_folder(rel_path: &str) -> String {
    match rel_path.rfind('/') {
        Some(idx) => rel_path[..idx].to_string(),
        None => String::new(),
    }
}

/// Sanitizes a single folder or filename segment for Windows NTFS/exFAT/FAT32 portability.
pub fn sanitize_windows_segment(seg: &str) -> String {
    let mut cleaned: String = seg
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if (c as u32) < 0x20 => '_',
            c => c,
        })
        .collect();

    // Trim trailing dots and spaces (illegal on Windows)
    while cleaned.ends_with('.') || cleaned.ends_with(' ') {
        cleaned.pop();
    }
    cleaned = cleaned.trim_start_matches(' ').to_string();

    if cleaned.is_empty() {
        return "_unnamed".to_string();
    }

    // Prefix Windows reserved device names (case-insensitive, comparing stem before first dot)
    let stem = cleaned.split('.').next().unwrap_or(&cleaned);
    if WINDOWS_RESERVED.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        cleaned = format!("_{cleaned}");
    }

    // Truncate segment length while keeping file extension if possible
    if cleaned.chars().count() > MAX_SEGMENT_LEN {
        if let Some(dot) = cleaned.rfind('.') {
            let ext = &cleaned[dot..];
            let keep = MAX_SEGMENT_LEN.saturating_sub(ext.chars().count());
            let prefix: String = cleaned.chars().take(keep).collect();
            cleaned = format!("{prefix}{ext}");
        } else {
            cleaned = cleaned.chars().take(MAX_SEGMENT_LEN).collect();
        }
    }

    cleaned
}

/// Sanitizes an entire forward-slash relative path for Windows portability.
pub fn sanitize_windows_rel_path(rel: &str) -> String {
    let segments: Vec<String> = rel
        .replace('\\', "/")
        .split('/')
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .map(sanitize_windows_segment)
        .collect();

    let joined = segments.join("/");
    if joined.len() <= MAX_REL_PATH_LEN || segments.is_empty() {
        return joined;
    }

    // If overall path is too long, shorten the filename stem first.
    let mut parts = segments;
    if let Some(last) = parts.pop() {
        let dir = parts.join("/");
        let budget = MAX_REL_PATH_LEN.saturating_sub(dir.len() + 1).max(16);
        let (stem, ext) = split_stem_ext(&last);
        let stem_budget = budget.saturating_sub(ext.len()).max(4);
        let short_stem: String = stem.chars().take(stem_budget).collect();
        let trimmed = format!("{short_stem}{ext}");
        if dir.is_empty() {
            trimmed
        } else {
            format!("{dir}/{trimmed}")
        }
    } else {
        joined
    }
}

pub fn split_stem_ext(filename: &str) -> (&str, &str) {
    match filename.rfind('.') {
        Some(idx) if idx > 0 => (&filename[..idx], &filename[idx..]),
        _ => (filename, ""),
    }
}

/// Resolves case-insensitive destination collisions (e.g. `IMG_001.JPG` vs `img_001.jpg`).
/// Returns `(resolved_rel_path, collision_resolved)`.
pub fn resolve_case_insensitive_collision(
    desired_rel: &str,
    occupied_lower: &HashSet<String>,
    sha256: &str,
    strategy: &str,
) -> (String, bool) {
    let sanitized = sanitize_windows_rel_path(desired_rel);
    if !occupied_lower.contains(&sanitized.to_lowercase()) {
        return (sanitized, false);
    }

    let (dir, filename) = match sanitized.rfind('/') {
        Some(idx) => (&sanitized[..idx], &sanitized[idx + 1..]),
        None => ("", sanitized.as_str()),
    };
    let (stem, ext) = split_stem_ext(filename);
    let short_hash = &sha256[..sha256.len().min(8)];

    let build_candidate = |suffix: &str| -> String {
        let name = format!("{stem}{suffix}{ext}");
        if dir.is_empty() {
            name
        } else {
            format!("{dir}/{name}")
        }
    };

    if strategy == "suffix_hash_short" && !short_hash.is_empty() {
        let candidate = build_candidate(&format!("_{short_hash}"));
        if !occupied_lower.contains(&candidate.to_lowercase()) {
            return (candidate, true);
        }
        // Fallback to numeric if same hash already exists at destination
        for n in 1..=9999 {
            let cand = build_candidate(&format!("_{short_hash}_{n}"));
            if !occupied_lower.contains(&cand.to_lowercase()) {
                return (cand, true);
            }
        }
    }

    for n in 1..=99999 {
        let cand = build_candidate(&format!("_{n}"));
        if !occupied_lower.contains(&cand.to_lowercase()) {
            return (cand, true);
        }
    }

    (build_candidate(&format!("_{short_hash}")), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_drive_letters_and_mount_roots() {
        assert!(assert_relative_path("C:/Photos/a.jpg").is_err());
        assert!(assert_relative_path("D:\\Photos\\a.jpg").is_err());
        assert!(assert_relative_path("/media/usb/a.jpg").is_err());
        assert!(assert_relative_path("/mnt/drive/a.jpg").is_err());
        assert!(assert_relative_path("../escape.jpg").is_err());
        assert!(assert_relative_path("Photos/2026/01/receipt.jpg").is_ok());
    }

    #[test]
    fn sanitizes_windows_segments_and_reserved_names() {
        assert_eq!(sanitize_windows_segment("CON"), "_CON");
        assert_eq!(sanitize_windows_segment("nul.txt"), "_nul.txt");
        assert_eq!(sanitize_windows_segment("bad:name?.jpg. "), "bad_name_.jpg");
    }

    #[test]
    fn resolves_case_insensitive_collisions() {
        let mut occupied = HashSet::new();
        occupied.insert("photos/img_001.jpg".to_string());
        let (res, collided) = resolve_case_insensitive_collision(
            "Photos/IMG_001.JPG",
            &occupied,
            "abcdef1234567890",
            "suffix_hash_short",
        );
        assert!(collided);
        assert_eq!(res, "Photos/IMG_001_abcdef12.JPG");
    }
}
