use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use walkdir::WalkDir;

use crate::cancel::is_cancelled;
use crate::error::{EngineResult, IpcError};
use crate::hasher::compute_sha256;
use crate::models::{DateFolderLayout, ImportMode, ImportResult, ScanWarning};
use crate::paths::{
    assert_relative_path, resolve_abs_path, resolve_case_insensitive_collision,
    sanitize_windows_rel_path,
};
use crate::scanner::{
    extract_taken_at_for_import, scan_vault_media_with_progress, BEST_EFFORT_EXTS, RASTER_EXTS,
    VIDEO_EXTS,
};

fn is_media_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    RASTER_EXTS.contains(&ext.as_str())
        || VIDEO_EXTS.contains(&ext.as_str())
        || BEST_EFFORT_EXTS.contains(&ext.as_str())
}

fn date_subfolder_for(src_path: &Path, layout: DateFolderLayout) -> String {
    let taken = extract_taken_at_for_import(src_path);
    match (layout, taken.as_deref()) {
        (DateFolderLayout::Year, Some(s)) if s.len() >= 4 => s[0..4].to_string(),
        (DateFolderLayout::YearMonth, Some(s)) if s.len() >= 7 => {
            format!("{}/{}", &s[0..4], &s[5..7])
        }
        (DateFolderLayout::YearMonthDay, Some(s)) if s.len() >= 10 => {
            format!("{}/{}/{}", &s[0..4], &s[5..7], &s[8..10])
        }
        _ => "Undated".to_string(),
    }
}

/// Safely copies or moves external files/folders into `<vault_root>/<media_root>/`,
/// resolving case-insensitive collisions, and runs an incremental scan so imported photos appear immediately.
pub fn import_media(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    quarantine_folder: &str,
    source_paths: &[String],
    subfolder: Option<&str>,
    import_mode: ImportMode,
    read_only: bool,
) -> EngineResult<ImportResult> {
    import_media_with_options(
        conn,
        vault_root,
        media_root,
        quarantine_folder,
        source_paths,
        subfolder,
        import_mode,
        None,
        false,
        read_only,
        |_, _, _, _| {},
    )
}

pub fn import_media_with_progress<F>(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    quarantine_folder: &str,
    source_paths: &[String],
    subfolder: Option<&str>,
    import_mode: ImportMode,
    read_only: bool,
    on_progress: F,
) -> EngineResult<ImportResult>
where
    F: Fn(&str, u64, u64, &str) + Sync,
{
    import_media_with_options(
        conn,
        vault_root,
        media_root,
        quarantine_folder,
        source_paths,
        subfolder,
        import_mode,
        None,
        false,
        read_only,
        on_progress,
    )
}

/// Full-featured importer supporting direct Date-First folder placement (`YYYY/MM`, `YYYY/MM/DD`, `YYYY`),
/// exact SHA-256 duplicate skipping across future dumps, and live progress callbacks.
#[allow(clippy::too_many_arguments)]
pub fn import_media_with_options<F>(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    quarantine_folder: &str,
    source_paths: &[String],
    subfolder: Option<&str>,
    import_mode: ImportMode,
    date_layout: Option<DateFolderLayout>,
    skip_exact_duplicates: bool,
    read_only: bool,
    on_progress: F,
) -> EngineResult<ImportResult>
where
    F: Fn(&str, u64, u64, &str) + Sync,
{
    if read_only {
        return Err(IpcError::read_only(
            "Cannot import photos into a read-only vault mount.",
        ));
    }

    let media_prefix = media_root.trim_matches('/');
    let use_date_folders = matches!(
        date_layout,
        Some(DateFolderLayout::YearMonth | DateFolderLayout::YearMonthDay | DateFolderLayout::Year)
    );
    let base_sub = subfolder
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported");
    let target_folder = if use_date_folders {
        sanitize_windows_rel_path(media_prefix)
    } else {
        sanitize_windows_rel_path(&format!("{media_prefix}/{}", base_sub.trim_matches('/')))
    };
    assert_relative_path(&target_folder)?;

    let target_abs_root = resolve_abs_path(vault_root, &target_folder)?;
    fs::create_dir_all(&target_abs_root)?;

    // Track occupied destination paths case-insensitively
    let mut occupied_lower: HashSet<String> = HashSet::new();
    let mut existing_sha256: HashSet<String> = HashSet::new();
    {
        let mut stmt = conn.prepare("SELECT rel_path, sha256 FROM photos WHERE status != 'missing'")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for r in rows {
            let (rel, sha) = r?;
            occupied_lower.insert(rel.to_lowercase());
            if skip_exact_duplicates && !sha.is_empty() {
                existing_sha256.insert(sha);
            }
        }
    }

    let mut copied_count = 0u64;
    let mut skipped_count = 0u64;
    let mut collision_renamed = 0u64;
    let mut warnings = Vec::new();

    // Collect (source_file, relative_dest_under_target_folder) pairs
    let mut queue: Vec<(PathBuf, String)> = Vec::new();
    for raw in source_paths {
        let src = PathBuf::from(raw);
        if !src.exists() {
            warnings.push(ScanWarning {
                rel_path: raw.clone(),
                reason: "Source path does not exist; skipped.".to_string(),
            });
            skipped_count += 1;
            continue;
        }
        if src.is_file() {
            if is_media_file(&src) {
                let name = src
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("photo")
                    .to_string();
                queue.push((src, name));
            } else {
                skipped_count += 1;
            }
        } else if src.is_dir() {
            let folder_name = src
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("Folder");
            for entry_res in WalkDir::new(&src).follow_links(false) {
                let entry = match entry_res {
                    Ok(e) => e,
                    Err(err) => {
                        warnings.push(ScanWarning {
                            rel_path: raw.clone(),
                            reason: format!("Walk error: {err}"),
                        });
                        continue;
                    }
                };
                if !entry.file_type().is_file() || !is_media_file(entry.path()) {
                    continue;
                }
                let rel_in_src = entry
                    .path()
                    .strip_prefix(&src)
                    .map(|p| {
                        p.components()
                            .map(|c| c.as_os_str().to_string_lossy().into_owned())
                            .collect::<Vec<_>>()
                            .join("/")
                    })
                    .unwrap_or_else(|_| {
                        entry.file_name().to_string_lossy().into_owned()
                    });
                queue.push((entry.path().to_path_buf(), format!("{folder_name}/{rel_in_src}")));
            }
        }
    }

    let total_queue = queue.len() as u64;
    let phase_label = match (import_mode, use_date_folders) {
        (ImportMode::Move, true) => "Sorting into date folders",
        (ImportMode::Copy, true) => "Copying into date folders",
        (ImportMode::Move, false) => "Moving files into vault",
        (ImportMode::Copy, false) => "Copying files into vault",
    };

    let mut cancelled = false;
    for (idx, (src_path, rel_sub)) in queue.into_iter().enumerate() {
        if is_cancelled() {
            cancelled = true;
            warnings.push(ScanWarning {
                rel_path: String::new(),
                reason: "Import cancelled by user.".to_string(),
            });
            break;
        }
        let file_label = src_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&rel_sub)
            .to_string();
        if total_queue <= 40 || idx % 2 == 0 || idx + 1 == total_queue as usize {
            on_progress(phase_label, (idx + 1) as u64, total_queue, &file_label);
        }

        let desired_rel = if let Some(layout) = date_layout.filter(|_| use_date_folders) {
            let date_sub = date_subfolder_for(&src_path, layout);
            sanitize_windows_rel_path(&format!("{target_folder}/{date_sub}/{file_label}"))
        } else {
            sanitize_windows_rel_path(&format!("{target_folder}/{rel_sub}"))
        };

        let has_collision = occupied_lower.contains(&desired_rel.to_lowercase());
        // Compute SHA-256 only when needed (duplicate skipping OR filename collision)
        let computed_sha = if skip_exact_duplicates || has_collision {
            match compute_sha256(&src_path) {
                Ok(h) => Some(h),
                Err(err) => {
                    warnings.push(ScanWarning {
                        rel_path: src_path.to_string_lossy().into_owned(),
                        reason: format!("Failed to read source file: {}", err.message),
                    });
                    skipped_count += 1;
                    continue;
                }
            }
        } else {
            None
        };

        if skip_exact_duplicates {
            if let Some(ref sha) = computed_sha {
                if existing_sha256.contains(sha) {
                    skipped_count += 1;
                    continue;
                }
            }
        }

        let (final_rel, collided) = if has_collision {
            resolve_case_insensitive_collision(
                &desired_rel,
                &occupied_lower,
                computed_sha.as_deref().unwrap_or(""),
                "suffix_hash_short",
            )
        } else {
            (desired_rel, false)
        };
        let dest_abs = resolve_abs_path(vault_root, &final_rel)?;
        if let Some(parent) = dest_abs.parent() {
            fs::create_dir_all(parent)?;
        }
        // Never copy a file onto itself
        if let (Ok(s_canon), Ok(d_canon)) = (fs::canonicalize(&src_path), fs::canonicalize(&dest_abs))
        {
            if s_canon == d_canon {
                skipped_count += 1;
                continue;
            }
        }

        let op_res = match import_mode {
            ImportMode::Copy => fs::copy(&src_path, &dest_abs).map(|_| ()),
            ImportMode::Move => fs::rename(&src_path, &dest_abs).or_else(|_| {
                fs::copy(&src_path, &dest_abs)?;
                fs::remove_file(&src_path)
            }),
        };

        match op_res {
            Ok(_) => {
                occupied_lower.insert(final_rel.to_lowercase());
                if let Some(sha) = computed_sha {
                    existing_sha256.insert(sha);
                }
                copied_count += 1;
                if collided {
                    collision_renamed += 1;
                }
            }
            Err(err) => {
                warnings.push(ScanWarning {
                    rel_path: final_rel,
                    reason: format!("Import failed: {err}"),
                });
                skipped_count += 1;
            }
        }
    }

    let scan = if cancelled && copied_count == 0 {
        crate::models::ScanSummary {
            scanned_files: 0,
            added: 0,
            updated: 0,
            skipped_unchanged: 0,
            marked_missing: 0,
            corrupt_count: 0,
            warnings: Vec::new(),
            duration_ms: 0,
        }
    } else {
        scan_vault_media_with_progress(
            conn,
            vault_root,
            quarantine_folder,
            true,
            read_only,
            |cur, tot, detail| on_progress("Analyzing & indexing media", cur, tot, detail),
        )?
    };

    Ok(ImportResult {
        copied_count,
        skipped_count,
        collision_renamed,
        target_folder,
        warnings,
        scan,
    })
}
