use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

use chrono::Utc;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::checkpoint_wal;
use crate::error::{EngineResult, IpcError};
use crate::models::VaultTrashItem;
use crate::paths::assert_relative_path;

pub const VAULT_TRASH_DIR: &str = "_Vault_Trash";
pub const VAULT_NOTICE_FILE: &str = "!! DO NOT DELETE - CONTAINS PHOTOS.txt";
const MANIFEST_FILE: &str = "manifest.jsonl";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrashOutcome {
    OsRecycleBin,
    VaultTrash(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestEntry {
    trashed_at: String,
    original_rel_path: String,
    trash_rel_path: String,
    file_name: String,
    size_bytes: u64,
}

/// Safely sends a file to the OS Recycle Bin / Trash when supported (local NTFS fixed drives on
/// Windows, or `gio trash` on Linux outside `/tmp`), and falls back cleanly to a dated,
/// restorable `<vault>/_Vault_Trash/YYYY-MM-DD/` folder on USB/exFAT/FAT32 drives or in tests.
///
/// NEVER silently falls back to permanent deletion.
pub fn safe_trash_file(
    vault_root: &Path,
    abs_path: &Path,
    orig_rel_path: &str,
) -> Result<TrashOutcome, String> {
    if cfg!(test) || std::env::var_os("CHRONOVAULT_USE_VAULT_TRASH").is_some() {
        return move_to_vault_trash(vault_root, abs_path, orig_rel_path);
    }

    #[cfg(windows)]
    {
        if let Some(outcome) = try_windows_recycle_bin(abs_path) {
            return Ok(outcome);
        }
        return move_to_vault_trash(vault_root, abs_path, orig_rel_path);
    }

    #[cfg(target_os = "linux")]
    {
        if !abs_path.starts_with("/tmp") {
            let ok = std::process::Command::new("gio")
                .arg("trash")
                .arg(abs_path)
                .status()
                .map(|st| st.success() && !abs_path.exists())
                .unwrap_or(false);
            if ok {
                return Ok(TrashOutcome::OsRecycleBin);
            }
        }
        return move_to_vault_trash(vault_root, abs_path, orig_rel_path);
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    {
        move_to_vault_trash(vault_root, abs_path, orig_rel_path)
    }
}

#[cfg(windows)]
fn try_windows_recycle_bin(abs_path: &Path) -> Option<TrashOutcome> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[repr(C)]
    struct ShFileOpStructW {
        hwnd: *mut core::ffi::c_void,
        w_func: u32,
        p_from: *const u16,
        p_to: *const u16,
        f_flags: u16,
        f_any_operations_aborted: i32,
        h_name_mappings: *mut core::ffi::c_void,
        lpsz_progress_title: *const u16,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetDriveTypeW(lp_root_path_name: *const u16) -> u32;
        fn GetVolumeInformationW(
            lp_root_path_name: *const u16,
            lp_volume_name_buffer: *mut u16,
            n_volume_name_size: u32,
            lp_volume_serial_number: *mut u32,
            lp_maximum_component_length: *mut u32,
            lp_file_system_flags: *mut u32,
            lp_file_system_name_buffer: *mut u16,
            n_file_system_name_size: u32,
        ) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(lp_file_op: *mut ShFileOpStructW) -> i32;
    }

    const DRIVE_FIXED: u32 = 3;
    const FO_DELETE: u32 = 0x0003;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;

    let raw = abs_path.to_string_lossy();
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);

    // Reject UNC paths (`\\server\share\...`) — Recycle Bin is not supported there.
    if stripped.starts_with(r"\\") {
        return None;
    }
    let bytes = stripped.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' {
        return None;
    }
    let root_str = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
    let root_wide: Vec<u16> = OsStr::new(&root_str)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // CRITICAL: Only call SHFileOperationW on fixed NTFS volumes. Calling it with
    // FOF_NOCONFIRMATION | FOF_SILENT on removable or exFAT/FAT32 drives can permanently
    // delete without recycling.
    let drive_type = unsafe { GetDriveTypeW(root_wide.as_ptr()) };
    if drive_type != DRIVE_FIXED {
        return None;
    }

    let mut fs_name_buf = [0u16; 64];
    let info_ok = unsafe {
        GetVolumeInformationW(
            root_wide.as_ptr(),
            std::ptr::null_mut(),
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            fs_name_buf.as_mut_ptr(),
            fs_name_buf.len() as u32,
        )
    };
    if info_ok == 0 {
        return None;
    }
    let fs_len = fs_name_buf
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(fs_name_buf.len());
    let fs_name = String::from_utf16_lossy(&fs_name_buf[..fs_len]);
    if !fs_name.eq_ignore_ascii_case("NTFS") {
        return None;
    }

    // Double-null-terminated UTF-16 source path (without verbatim `\\?\` prefix).
    let mut from_wide: Vec<u16> = OsStr::new(stripped).encode_wide().collect();
    from_wide.push(0);
    from_wide.push(0);

    let mut op = ShFileOpStructW {
        hwnd: std::ptr::null_mut(),
        w_func: FO_DELETE,
        p_from: from_wide.as_ptr(),
        p_to: std::ptr::null(),
        f_flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT,
        f_any_operations_aborted: 0,
        h_name_mappings: std::ptr::null_mut(),
        lpsz_progress_title: std::ptr::null(),
    };

    let ret = unsafe { SHFileOperationW(&mut op) };
    if ret == 0 && op.f_any_operations_aborted == 0 && !abs_path.exists() {
        Some(TrashOutcome::OsRecycleBin)
    } else {
        None
    }
}

/// Moves a file into `<vault_root>/_Vault_Trash/<YYYY-MM-DD>/` with collision protection and
/// appends a recovery record to `_Vault_Trash/manifest.jsonl`.
pub fn move_to_vault_trash(
    vault_root: &Path,
    abs_path: &Path,
    orig_rel_path: &str,
) -> Result<TrashOutcome, String> {
    let date_str = Utc::now().format("%Y-%m-%d").to_string();
    let trash_root = vault_root.join(VAULT_TRASH_DIR);
    let day_dir = trash_root.join(&date_str);
    fs::create_dir_all(&day_dir).map_err(|e| format!("Failed to create {VAULT_TRASH_DIR}: {e}"))?;

    let orig_name = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let stem = Path::new(&orig_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&orig_name);
    let ext = Path::new(&orig_name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");

    let mut candidate_name = orig_name.clone();
    let mut counter = 1u32;
    while day_dir.join(&candidate_name).exists() {
        candidate_name = if ext.is_empty() {
            format!("{stem}_{counter}")
        } else {
            format!("{stem}_{counter}.{ext}")
        };
        counter += 1;
    }

    let dest_abs = day_dir.join(&candidate_name);
    let src_size = fs::metadata(abs_path).map(|m| m.len()).unwrap_or(0);

    if fs::rename(abs_path, &dest_abs).is_err() {
        let copied = fs::copy(abs_path, &dest_abs)
            .map_err(|e| format!("Failed to copy into {VAULT_TRASH_DIR}: {e}"))?;
        if copied != src_size {
            let _ = fs::remove_file(&dest_abs);
            return Err(format!(
                "Safe Trash copy size mismatch ({copied} != {src_size}); original left intact."
            ));
        }
        fs::remove_file(abs_path)
            .map_err(|e| format!("Failed to remove source after safe copy: {e}"))?;
    }

    let trash_rel_path = format!("{VAULT_TRASH_DIR}/{date_str}/{candidate_name}");
    let entry = ManifestEntry {
        trashed_at: Utc::now().to_rfc3339(),
        original_rel_path: orig_rel_path.to_string(),
        trash_rel_path,
        file_name: orig_name,
        size_bytes: src_size,
    };
    if let Ok(line) = serde_json::to_string(&entry) {
        let manifest_path = trash_root.join(MANIFEST_FILE);
        if let Ok(mut f) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&manifest_path)
        {
            let _ = writeln!(f, "{line}");
        }
    }

    Ok(TrashOutcome::VaultTrash(format!("{VAULT_TRASH_DIR}/{date_str}")))
}

fn read_manifest_entries(vault_root: &Path) -> Vec<ManifestEntry> {
    let manifest_path = vault_root.join(VAULT_TRASH_DIR).join(MANIFEST_FILE);
    let Ok(text) = fs::read_to_string(&manifest_path) else {
        return Vec::new();
    };
    text.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                None
            } else {
                serde_json::from_str::<ManifestEntry>(trimmed).ok()
            }
        })
        .collect()
}

fn write_manifest_entries(vault_root: &Path, entries: &[ManifestEntry]) {
    let trash_root = vault_root.join(VAULT_TRASH_DIR);
    let manifest_path = trash_root.join(MANIFEST_FILE);
    if entries.is_empty() {
        let _ = fs::remove_file(&manifest_path);
        return;
    }
    let _ = fs::create_dir_all(&trash_root);
    let mut buf = String::new();
    for entry in entries {
        if let Ok(line) = serde_json::to_string(entry) {
            buf.push_str(&line);
            buf.push('\n');
        }
    }
    let _ = fs::write(&manifest_path, buf);
}

/// Lists all recoverable files currently sitting in `<vault_root>/_Vault_Trash/`, newest first.
pub fn list_vault_trash(vault_root: &Path) -> Vec<VaultTrashItem> {
    let mut items: Vec<VaultTrashItem> = read_manifest_entries(vault_root)
        .into_iter()
        .filter(|e| vault_root.join(&e.trash_rel_path).exists())
        .map(|e| VaultTrashItem {
            trash_rel_path: e.trash_rel_path,
            original_rel_path: e.original_rel_path,
            file_name: e.file_name,
            size_bytes: e.size_bytes,
            trashed_at: e.trashed_at,
        })
        .collect();
    items.reverse();
    items
}

/// Restores selected items (or all items if `trash_rel_paths` is empty) from `_Vault_Trash/`
/// back to their original vault-relative paths with collision-safe `_restored_N` naming.
pub fn restore_vault_trash(
    vault_root: &Path,
    trash_rel_paths: &[String],
    read_only: bool,
) -> EngineResult<u64> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot restore files from Safe Trash on a read-only vault mount.",
        ));
    }

    let entries = read_manifest_entries(vault_root);
    let restore_all = trash_rel_paths.is_empty();
    let mut remaining: Vec<ManifestEntry> = Vec::with_capacity(entries.len());
    let mut restored_count = 0u64;

    for entry in entries {
        let wants = restore_all || trash_rel_paths.iter().any(|p| p == &entry.trash_rel_path);
        if !wants {
            remaining.push(entry);
            continue;
        }
        if assert_relative_path(&entry.trash_rel_path).is_err()
            || !entry
                .trash_rel_path
                .to_ascii_lowercase()
                .starts_with(&format!("{}/", VAULT_TRASH_DIR.to_ascii_lowercase()))
        {
            remaining.push(entry);
            continue;
        }
        let src_abs = vault_root.join(&entry.trash_rel_path);
        if !src_abs.exists() {
            continue;
        }

        let target_rel = if !entry.original_rel_path.is_empty()
            && assert_relative_path(&entry.original_rel_path).is_ok()
            && !entry.original_rel_path.starts_with('@')
        {
            entry.original_rel_path.clone()
        } else {
            format!("inbox/{}", entry.file_name)
        };
        let desired_abs = vault_root.join(&target_rel);
        if let Some(parent) = desired_abs.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut final_abs = desired_abs.clone();
        if final_abs.exists() {
            let parent = desired_abs.parent().unwrap_or(vault_root);
            let stem = desired_abs
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("file");
            let ext = desired_abs
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            let mut n = 1u32;
            loop {
                let name = if ext.is_empty() {
                    format!("{stem}_restored_{n}")
                } else {
                    format!("{stem}_restored_{n}.{ext}")
                };
                let cand = parent.join(name);
                if !cand.exists() {
                    final_abs = cand;
                    break;
                }
                n += 1;
            }
        }

        let moved = fs::rename(&src_abs, &final_abs).or_else(|_| {
            let src_sz = fs::metadata(&src_abs).map(|m| m.len()).unwrap_or(0);
            let copied = fs::copy(&src_abs, &final_abs)?;
            if copied != src_sz {
                let _ = fs::remove_file(&final_abs);
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    "Restore copy size mismatch",
                ));
            }
            fs::remove_file(&src_abs)
        });

        match moved {
            Ok(()) => restored_count += 1,
            Err(_) => remaining.push(entry),
        }
    }

    write_manifest_entries(vault_root, &remaining);
    Ok(restored_count)
}

/// Writes a visible protection notice at the vault root reminding users never to delete the
/// vault folder when updating ChronoVault. Best-effort; never fails an operation.
pub fn write_vault_protection_notice(
    vault_root: &Path,
    photo_count: u64,
    total_bytes: u64,
    read_only: bool,
) {
    if read_only || photo_count == 0 {
        return;
    }
    let size_label = if total_bytes >= 1024 * 1024 * 1024 {
        format!("{:.2} GB", total_bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else {
        format!("{:.1} MB", total_bytes as f64 / (1024.0 * 1024.0))
    };
    let text = format!(
        "!! DO NOT DELETE THIS FOLDER !!\n\
         ================================\n\n\
         This ChronoVault folder contains {photo_count} indexed photos & videos ({size_label}).\n\n\
         HOW TO UPDATE CHRONOVAULT SAFELY:\n\
         - ONLY replace ChronoVault.exe (and the runtime/ folder if provided).\n\
         - NEVER delete this entire folder, Photos/, _Duplicates_Quarantine/, _Vault_Trash/, or vault/.\n\n\
         SAFETY FEATURES ACTIVE:\n\
         - Deletions go to your Windows Recycle Bin (or _Vault_Trash/ on USB drives).\n\
         - Automatic catalog backups are kept in vault/backups/.\n\
         - Audit logs of every move/delete are kept in vault/logs/.\n\n\
         Last updated: {}\n",
        Utc::now().to_rfc3339()
    );
    let _ = fs::write(vault_root.join(VAULT_NOTICE_FILE), text);
}

/// Saves a rolling snapshot of `vault/catalog.sqlite` into `vault/backups/` before destructive
/// or bulk operations, keeping only the `max_keep` newest backups. Best-effort.
pub fn backup_catalog_rolling(
    vault_root: &Path,
    conn: &Connection,
    max_keep: usize,
    read_only: bool,
) {
    if read_only || max_keep == 0 {
        return;
    }
    let src = vault_root.join("vault").join("catalog.sqlite");
    if !src.exists() {
        return;
    }
    checkpoint_wal(conn);
    let backups_dir = vault_root.join("vault").join("backups");
    if fs::create_dir_all(&backups_dir).is_err() {
        return;
    }
    let stamp = Utc::now().format("%Y%m%d-%H%M%S-%3f").to_string();
    let mut dest = backups_dir.join(format!("catalog-{stamp}.sqlite"));
    let mut seq = 1u32;
    while dest.exists() {
        dest = backups_dir.join(format!("catalog-{stamp}-{seq}.sqlite"));
        seq += 1;
    }
    let _ = fs::copy(&src, &dest);

    let Ok(rd) = fs::read_dir(&backups_dir) else {
        return;
    };
    let mut files: Vec<(String, std::path::PathBuf)> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with("catalog-") && name.ends_with(".sqlite") && e.path().is_file() {
                Some((name, e.path()))
            } else {
                None
            }
        })
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    if files.len() > max_keep {
        let remove_count = files.len() - max_keep;
        for (_, old_path) in files.into_iter().take(remove_count) {
            let _ = fs::remove_file(old_path);
        }
    }
}
