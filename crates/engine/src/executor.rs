use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::cancel::is_cancelled;
use crate::db::rebuild_fts_index;
use crate::error::{EngineResult, IpcError};
use crate::links::{load_links, resolve_photo_abs_path};
use crate::models::{
    AuditRunResult, AutoCategory, ColorLabel, DryRunConflict, DryRunMoveItem, DryRunReport,
    EmptyQuarantineResult, ExportLayout, ExportRequest, ExportResult, OrganizePattern,
    OrganizeRequest, PhotoFlag, PhotoStatus, ScanWarning, SortMode,
};
use crate::paths::{
    assert_relative_path, parent_rel_folder, resolve_case_insensitive_collision,
    sanitize_windows_rel_path,
};
use crate::rules::{build_dry_run_plan, load_rules};
use crate::search::{build_search_where, load_all_photos};
use crate::tags::ensure_tag;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JournalEntry {
    photo_id: i64,
    from_rel_path: String,
    to_rel_path: String,
    added_tags: Vec<String>,
    previous_status: Option<String>,
    new_status: Option<String>,
    #[serde(default)]
    previous_color: Option<String>,
    #[serde(default)]
    new_color: Option<String>,
    #[serde(default)]
    previous_flag: Option<String>,
    #[serde(default)]
    new_flag: Option<String>,
    #[serde(default)]
    previous_rating: Option<u8>,
    #[serde(default)]
    new_rating: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredAuditPayload {
    kind: String, // "dry_run" | "apply" | "quarantine" | "undo"
    moves: Vec<DryRunMoveItem>,
    conflicts: Vec<DryRunConflict>,
    #[serde(default)]
    journal: Vec<JournalEntry>,
    #[serde(default)]
    reason: Option<String>,
    #[serde(default)]
    reverted_from: Option<String>,
}

fn new_run_id(prefix: &str) -> String {
    let short = Uuid::new_v4().simple().to_string();
    format!("{prefix}-{}-{}", Utc::now().format("%Y%m%d%H%M%S"), &short[..8])
}

fn write_audit_files(
    vault_root: &Path,
    run_id: &str,
    dry_run: bool,
    mode: SortMode,
    moves: &[DryRunMoveItem],
    conflicts: &[DryRunConflict],
) -> EngineResult<(String, String)> {
    let logs_dir = vault_root.join("vault").join("logs");
    fs::create_dir_all(&logs_dir)?;

    let json_rel = format!("vault/logs/{run_id}.json");
    let csv_rel = format!("vault/logs/{run_id}.csv");
    let json_abs = logs_dir.join(format!("{run_id}.json"));
    let csv_abs = logs_dir.join(format!("{run_id}.csv"));

    let json_doc = serde_json::json!({
        "runId": run_id,
        "dryRun": dry_run,
        "mode": mode,
        "timestamp": Utc::now().to_rfc3339(),
        "moves": moves,
        "conflicts": conflicts
    });
    fs::write(&json_abs, serde_json::to_string_pretty(&json_doc)?)?;

    let mut wtr = csv::Writer::from_path(&csv_abs)
        .map_err(|e| IpcError::io_conflict(format!("Failed to write CSV audit log: {e}"), None))?;
    wtr.write_record([
        "photo_id",
        "from_rel_path",
        "to_rel_path",
        "add_tags",
        "collision_resolved",
        "rule_id",
    ])
    .map_err(|e| IpcError::io_conflict(format!("CSV header error: {e}"), None))?;
    for m in moves {
        wtr.write_record([
            m.photo_id.to_string(),
            m.from_rel_path.clone(),
            m.to_rel_path.clone(),
            m.add_tags.join("|"),
            m.collision_resolved.to_string(),
            m.rule_id.clone().unwrap_or_default(),
        ])
        .map_err(|e| IpcError::io_conflict(format!("CSV row error: {e}"), None))?;
    }
    wtr.flush()?;

    Ok((json_rel, csv_rel))
}

/// Move a file safely across filesystems (rename first, copy+sync+remove fallback).
fn move_file_atomic(from_abs: &Path, to_abs: &Path) -> EngineResult<()> {
    if let Some(parent) = to_abs.parent() {
        fs::create_dir_all(parent)?;
    }
    if to_abs.exists() && from_abs != to_abs {
        return Err(IpcError::io_conflict(
            format!("Refusing to overwrite existing destination '{}'", to_abs.display()),
            None,
        ));
    }
    match fs::rename(from_abs, to_abs) {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(from_abs, to_abs)?;
            fs::remove_file(from_abs)?;
            Ok(())
        }
    }
}

pub fn run_dry_run(
    conn: &Connection,
    vault_root: &Path,
    mode: SortMode,
    rule_ids: Option<&[String]>,
    read_only: bool,
) -> EngineResult<DryRunReport> {
    let config = load_rules(vault_root)?;
    let photos = load_all_photos(conn)?;
    let (moves, conflicts) = build_dry_run_plan(&config, &photos, mode, rule_ids)?;

    let run_id = new_run_id("dry");
    let (audit_json_path, audit_csv_path) = if !read_only {
        let paths = write_audit_files(vault_root, &run_id, true, mode, &moves, &conflicts)?;
        let payload = StoredAuditPayload {
            kind: "dry_run".to_string(),
            moves: moves.clone(),
            conflicts: conflicts.clone(),
            journal: Vec::new(),
            reason: None,
            reverted_from: None,
        };
        conn.execute(
            "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
             VALUES (?1, ?2, 1, ?3, ?4)",
            params![
                run_id,
                Utc::now().to_rfc3339(),
                mode.as_str(),
                serde_json::to_string(&payload)?
            ],
        )?;
        (Some(paths.0), Some(paths.1))
    } else {
        (None, None)
    };

    Ok(DryRunReport {
        run_id,
        dry_run: true,
        mode,
        moves,
        conflicts,
        audit_json_path,
        audit_csv_path,
    })
}

/// Plans folder creation & moves for user-selected/tagged photos (dry-run first, committed via `apply_sort_plan`).
pub fn plan_custom_organize(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    req: &OrganizeRequest,
    read_only: bool,
) -> EngineResult<DryRunReport> {
    if req.pattern == OrganizePattern::CustomFolder
        && req
            .custom_folder
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
    {
        return Err(IpcError::invalid_rule(
            "Please enter a folder name for Custom Folder organization.",
        ));
    }

    let photos = load_all_photos(conn)?;
    let id_filter: Option<HashSet<i64>> = if req.photo_ids.is_empty() {
        None
    } else {
        Some(req.photo_ids.iter().copied().collect())
    };

    let mut occupied_lower: HashSet<String> = photos
        .iter()
        .filter(|p| p.status != PhotoStatus::Missing)
        .map(|p| p.rel_path.to_lowercase())
        .collect();

    let media_prefix = media_root.trim_matches('/');
    let mut moves = Vec::new();
    let conflicts = Vec::new();

    for photo in &photos {
        if photo.status != PhotoStatus::Active {
            continue;
        }
        if let Some(ref set) = id_filter {
            if !set.contains(&photo.id) {
                continue;
            }
        }

        let year_month = photo
            .taken_at
            .as_deref()
            .filter(|s| s.len() >= 7)
            .map(|s| (s[0..4].to_string(), s[5..7].to_string()));
        let full_day = photo
            .taken_at
            .as_deref()
            .filter(|s| s.len() >= 10)
            .map(|s| (s[0..4].to_string(), s[5..7].to_string(), s[8..10].to_string()));

        let chosen_tag = req
            .preferred_tag
            .as_deref()
            .filter(|t| {
                !t.trim().is_empty()
                    && photo.tags.iter().any(|pt| pt.eq_ignore_ascii_case(t.trim()))
            })
            .or_else(|| photo.tags.first().map(String::as_str))
            .unwrap_or("Untagged");

        let sub = match req.pattern {
            OrganizePattern::ByYear => match &year_month {
                Some((y, _)) => y.clone(),
                None => "Undated".to_string(),
            },
            OrganizePattern::ByYearMonth => match &year_month {
                Some((y, m)) => format!("{y}/{m}"),
                None => "Undated".to_string(),
            },
            OrganizePattern::ByYearMonthDay => match &full_day {
                Some((y, m, d)) => format!("{y}/{m}/{d}"),
                None => "Undated".to_string(),
            },
            OrganizePattern::ByTag => chosen_tag.to_string(),
            OrganizePattern::ByYearTag => match &year_month {
                Some((y, _)) => format!("{y}/{chosen_tag}"),
                None => format!("Undated/{chosen_tag}"),
            },
            OrganizePattern::CustomFolder => req
                .custom_folder
                .as_deref()
                .unwrap_or("")
                .trim()
                .trim_matches('/')
                .to_string(),
        };

        let sub_lower = sub.to_ascii_lowercase();
        let media_lower = media_prefix.to_ascii_lowercase();
        let use_exact = req.pattern == OrganizePattern::CustomFolder
            && (req.exact_target
                || (!media_lower.is_empty()
                    && (sub_lower == media_lower
                        || sub_lower.starts_with(&format!("{media_lower}/")))));

        let out_file_name = if req.prefix_date {
            if let Some(date_str) = photo.taken_at.as_deref().filter(|s| s.len() >= 10).map(|s| &s[0..10]) {
                let p1 = format!("{date_str}_");
                let p2 = format!("{date_str}-");
                if photo.file_name.starts_with(&p1) || photo.file_name.starts_with(&p2) {
                    photo.file_name.clone()
                } else {
                    format!("{date_str}_{}", photo.file_name)
                }
            } else {
                photo.file_name.clone()
            }
        } else {
            photo.file_name.clone()
        };

        let desired = sanitize_windows_rel_path(&if media_prefix.is_empty() || use_exact {
            format!("{sub}/{out_file_name}")
        } else {
            format!("{media_prefix}/{sub}/{out_file_name}")
        });
        assert_relative_path(&desired)?;

        if desired.eq_ignore_ascii_case(&photo.rel_path) {
            continue;
        }

        let (resolved, collision_resolved) = resolve_case_insensitive_collision(
            &desired,
            &occupied_lower,
            &photo.sha256,
            "suffix_hash_short",
        );
        occupied_lower.remove(&photo.rel_path.to_lowercase());
        occupied_lower.insert(resolved.to_lowercase());

        moves.push(DryRunMoveItem {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path: resolved,
            add_tags: Vec::new(),
            set_color: None,
            set_flag: None,
            set_rating: None,
            collision_resolved,
            rule_id: Some("manual_organize".to_string()),
        });
    }

    let run_id = new_run_id("org");
    let (audit_json_path, audit_csv_path) = if !read_only {
        let paths =
            write_audit_files(vault_root, &run_id, true, SortMode::Move, &moves, &conflicts)?;
        let payload = StoredAuditPayload {
            kind: "dry_run".to_string(),
            moves: moves.clone(),
            conflicts: conflicts.clone(),
            journal: Vec::new(),
            reason: None,
            reverted_from: None,
        };
        conn.execute(
            "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
             VALUES (?1, ?2, 1, 'move', ?3)",
            params![
                run_id,
                Utc::now().to_rfc3339(),
                serde_json::to_string(&payload)?
            ],
        )?;
        (Some(paths.0), Some(paths.1))
    } else {
        (None, None)
    };

    Ok(DryRunReport {
        run_id,
        dry_run: true,
        mode: SortMode::Move,
        moves,
        conflicts,
        audit_json_path,
        audit_csv_path,
    })
}

pub fn apply_sort_plan(
    conn: &Connection,
    vault_root: &Path,
    dry_run_id: &str,
    confirm_moves: bool,
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot apply sort plan on a read-only vault mount.",
        ));
    }

    let row: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT mode, summary_json, dry_run FROM audit_runs WHERE id = ?1",
            params![dry_run_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    let (mode_str, summary_json, is_dry) = row.ok_or_else(|| {
        IpcError::invalid_rule(format!("Audit run '{dry_run_id}' not found"))
    })?;
    if is_dry == 0 {
        return Err(IpcError::invalid_rule(format!(
            "Audit run '{dry_run_id}' is already committed and cannot be re-applied"
        )));
    }
    let mode = match mode_str.as_str() {
        "tag_only" => SortMode::TagOnly,
        "move" => SortMode::Move,
        _ => SortMode::Hybrid,
    };
    let plan: StoredAuditPayload = serde_json::from_str(&summary_json)?;

    let has_fs_moves = plan.moves.iter().any(|m| m.from_rel_path != m.to_rel_path);
    if has_fs_moves && !confirm_moves {
        return Err(IpcError::invalid_rule(
            "Explicit confirm_moves=true is required before moving files on disk.",
        ));
    }
    crate::safety::backup_catalog_rolling(vault_root, conn, 3, read_only);

    let links = load_links(vault_root);
    let mut completed_fs: Vec<(String, String)> = Vec::new();
    let mut journal: Vec<JournalEntry> = Vec::new();
    let mut conflicts: Vec<DryRunConflict> = Vec::new();
    let mut moved_count = 0u64;
    let mut tagged_count = 0u64;
    let mut rolled_back = false;

    for item in &plan.moves {
        assert_relative_path(&item.from_rel_path)?;
        assert_relative_path(&item.to_rel_path)?;
        if item.from_rel_path != item.to_rel_path {
            let from_abs = resolve_photo_abs_path(vault_root, &links, &item.from_rel_path)?;
            let to_abs = resolve_photo_abs_path(vault_root, &links, &item.to_rel_path)?;
            if !from_abs.exists() {
                conflicts.push(DryRunConflict {
                    rel_path: item.from_rel_path.clone(),
                    reason: "Source file missing during apply; rolling back batch".to_string(),
                });
                rolled_back = true;
                break;
            }
            if let Err(err) = move_file_atomic(&from_abs, &to_abs) {
                conflicts.push(DryRunConflict {
                    rel_path: item.to_rel_path.clone(),
                    reason: format!("Move failed ({}); rolling back batch", err.message),
                });
                rolled_back = true;
                break;
            }
            completed_fs.push((item.from_rel_path.clone(), item.to_rel_path.clone()));
            moved_count += 1;
        }
        let prev_row: Option<(String, String, i64)> = conn
            .query_row(
                "SELECT color_label, flag, rating FROM photos WHERE id = ?1",
                params![item.photo_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let (prev_color, prev_flag, prev_rating) = prev_row
            .map(|(c, f, r)| (Some(c), Some(f), Some(r as u8)))
            .unwrap_or((None, None, None));

        journal.push(JournalEntry {
            photo_id: item.photo_id,
            from_rel_path: item.from_rel_path.clone(),
            to_rel_path: item.to_rel_path.clone(),
            added_tags: item.add_tags.clone(),
            previous_status: None,
            new_status: None,
            previous_color: item.set_color.and(prev_color),
            new_color: item.set_color.map(|c| c.as_str().to_string()),
            previous_flag: item.set_flag.and(prev_flag),
            new_flag: item.set_flag.map(|f| f.as_str().to_string()),
            previous_rating: item.set_rating.and(prev_rating),
            new_rating: item.set_rating,
        });
    }

    if rolled_back {
        // LIFO rollback of every filesystem move performed so far
        for (orig_from, orig_to) in completed_fs.into_iter().rev() {
            if let (Ok(from_abs), Ok(to_abs)) = (
                resolve_photo_abs_path(vault_root, &links, &orig_to),
                resolve_photo_abs_path(vault_root, &links, &orig_from),
            ) {
                let _ = move_file_atomic(&from_abs, &to_abs);
            }
        }
        return Ok(AuditRunResult {
            run_id: dry_run_id.to_string(),
            dry_run: false,
            mode,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: true,
            conflicts,
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    // Apply DB updates atomically inside a SQLite transaction
    let tx = conn.unchecked_transaction()?;
    for entry in &mut journal {
        if entry.from_rel_path != entry.to_rel_path {
            let file_name = entry
                .to_rel_path
                .rsplit('/')
                .next()
                .unwrap_or(&entry.to_rel_path)
                .to_string();
            let raw_f = parent_rel_folder(&entry.to_rel_path);
            let folder_rel = if raw_f.is_empty() { "." } else { raw_f.as_str() };
            tx.execute(
                "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, updated_at = datetime('now') WHERE id = ?4",
                params![entry.to_rel_path, file_name, folder_rel, entry.photo_id],
            )?;
        }
        if let Some(ref c) = entry.new_color {
            let parsed = ColorLabel::from_db(c);
            tx.execute(
                "UPDATE photos SET color_label = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![parsed.as_str(), entry.photo_id],
            )?;
        }
        if let Some(ref f) = entry.new_flag {
            let parsed = PhotoFlag::from_db(f);
            tx.execute(
                "UPDATE photos SET flag = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![parsed.as_str(), entry.photo_id],
            )?;
        }
        if let Some(r) = entry.new_rating {
            tx.execute(
                "UPDATE photos SET rating = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![r.min(5) as i64, entry.photo_id],
            )?;
        }
        let mut really_added = Vec::new();
        for tag in &entry.added_tags {
            let tag_id = ensure_tag(&tx, tag)?;
            let changed = tx.execute(
                "INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, source) VALUES (?1, ?2, 'rule')",
                params![entry.photo_id, tag_id],
            )?;
            if changed > 0 {
                really_added.push(tag.clone());
                tagged_count += 1;
            }
        }
        entry.added_tags = really_added;
    }

    let apply_run_id = new_run_id("apply");
    let (json_rel, csv_rel) =
        write_audit_files(vault_root, &apply_run_id, false, mode, &plan.moves, &conflicts)?;
    let stored = StoredAuditPayload {
        kind: "apply".to_string(),
        moves: plan.moves,
        conflicts: conflicts.clone(),
        journal,
        reason: None,
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, ?3, ?4)",
        params![
            apply_run_id,
            Utc::now().to_rfc3339(),
            mode.as_str(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(AuditRunResult {
        run_id: apply_run_id,
        dry_run: false,
        mode,
        moved_count,
        tagged_count,
        reverted_count: 0,
        rolled_back: false,
        conflicts,
        audit_json_path: Some(json_rel),
        audit_csv_path: Some(csv_rel),
    })
}

fn has_other_active_copy_on_disk(
    conn: &Connection,
    vault_root: &Path,
    links: &[crate::models::LinkedFolder],
    exclude_ids: &HashSet<i64>,
    sha256: &str,
) -> bool {
    if sha256.is_empty() {
        return false;
    }
    let Ok(mut stmt) =
        conn.prepare("SELECT id, rel_path FROM photos WHERE status = 'active' AND sha256 = ?1")
    else {
        return false;
    };
    let Ok(rows) = stmt.query_map(params![sha256], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
    }) else {
        return false;
    };
    for row in rows.flatten() {
        let (id, rel_path) = row;
        if exclude_ids.contains(&id) {
            continue;
        }
        if let Ok(abs) = resolve_photo_abs_path(vault_root, links, &rel_path) {
            if abs.exists() {
                return true;
            }
        }
    }
    false
}

fn summarize_trash_destination(used_os_bin: bool, vault_trash_folder: Option<&str>) -> Option<String> {
    match (used_os_bin, vault_trash_folder) {
        (true, Some(_)) => Some("Recycle Bin + _Vault_Trash".to_string()),
        (true, None) => {
            #[cfg(windows)]
            {
                Some("Windows Recycle Bin".to_string())
            }
            #[cfg(not(windows))]
            {
                Some("OS Trash".to_string())
            }
        }
        (false, Some(folder)) => Some(folder.to_string()),
        (false, None) => None,
    }
}

pub fn quarantine_photos(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    photo_ids: &[i64],
    reason: &str,
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot quarantine photos on a read-only vault mount.",
        ));
    }

    let photos = load_all_photos(conn)?;
    let mut occupied_lower: HashSet<String> = photos
        .iter()
        .filter(|p| p.status != PhotoStatus::Missing)
        .map(|p| p.rel_path.to_lowercase())
        .collect();

    let links = load_links(vault_root);
    let reason_low = reason.to_ascii_lowercase();
    let enforce_last_copy =
        reason_low.contains("exact") || reason_low.contains("all_duplicates");
    let mut planned_quarantine_ids: HashSet<i64> = HashSet::new();
    let mut completed_fs: Vec<(String, String)> = Vec::new();
    let mut journal: Vec<JournalEntry> = Vec::new();
    let mut moves_log: Vec<DryRunMoveItem> = Vec::new();
    let mut conflicts: Vec<DryRunConflict> = Vec::new();
    let mut rolled_back = false;

    for &pid in photo_ids {
        let Some(photo) = photos.iter().find(|p| p.id == pid) else {
            conflicts.push(DryRunConflict {
                rel_path: format!("photo#{pid}"),
                reason: "Photo ID not found".to_string(),
            });
            continue;
        };
        if photo.status == PhotoStatus::Quarantined {
            continue;
        }
        if enforce_last_copy {
            let mut excluded = planned_quarantine_ids.clone();
            excluded.insert(photo.id);
            if !has_other_active_copy_on_disk(conn, vault_root, &links, &excluded, &photo.sha256) {
                conflicts.push(DryRunConflict {
                    rel_path: photo.rel_path.clone(),
                    reason: "Last-Copy Guard: refused to quarantine the only remaining copy on disk"
                        .to_string(),
                });
                continue;
            }
        }
        let desired = format!("{}/{}", quarantine_folder.trim_matches('/'), photo.file_name);
        let (target_rel, collided) =
            resolve_case_insensitive_collision(&desired, &occupied_lower, &photo.sha256, "suffix_hash_short");
        assert_relative_path(&target_rel)?;

        let from_abs = resolve_photo_abs_path(vault_root, &links, &photo.rel_path)?;
        let to_abs = resolve_photo_abs_path(vault_root, &links, &target_rel)?;
        if let Err(err) = move_file_atomic(&from_abs, &to_abs) {
            conflicts.push(DryRunConflict {
                rel_path: photo.rel_path.clone(),
                reason: format!("Quarantine move failed ({}); rolling back", err.message),
            });
            rolled_back = true;
            break;
        }
        planned_quarantine_ids.insert(photo.id);
        occupied_lower.remove(&photo.rel_path.to_lowercase());
        occupied_lower.insert(target_rel.to_lowercase());
        completed_fs.push((photo.rel_path.clone(), target_rel.clone()));

        moves_log.push(DryRunMoveItem {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path: target_rel.clone(),
            add_tags: Vec::new(),
            set_color: None,
            set_flag: None,
            set_rating: None,
            collision_resolved: collided,
            rule_id: Some("quarantine".to_string()),
        });
        journal.push(JournalEntry {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path: target_rel,
            added_tags: Vec::new(),
            previous_status: Some(photo.status.as_str().to_string()),
            new_status: Some(PhotoStatus::Quarantined.as_str().to_string()),
            previous_color: None,
            new_color: None,
            previous_flag: None,
            new_flag: None,
            previous_rating: None,
            new_rating: None,
        });
    }

    if rolled_back {
        for (orig_from, orig_to) in completed_fs.into_iter().rev() {
            if let (Ok(from_abs), Ok(to_abs)) = (
                resolve_photo_abs_path(vault_root, &links, &orig_to),
                resolve_photo_abs_path(vault_root, &links, &orig_from),
            ) {
                let _ = move_file_atomic(&from_abs, &to_abs);
            }
        }
        return Ok(AuditRunResult {
            run_id: String::new(),
            dry_run: false,
            mode: SortMode::Move,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: true,
            conflicts,
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    let moved_count = journal.len() as u64;
    let run_id = new_run_id("quar");
    let tx = conn.unchecked_transaction()?;
    for entry in &journal {
        let file_name = entry
            .to_rel_path
            .rsplit('/')
            .next()
            .unwrap_or(&entry.to_rel_path)
            .to_string();
        let raw_f = parent_rel_folder(&entry.to_rel_path);
        let folder_rel = if raw_f.is_empty() { "." } else { raw_f.as_str() };
        tx.execute(
            "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, status = 'quarantined', updated_at = datetime('now') WHERE id = ?4",
            params![entry.to_rel_path, file_name, folder_rel, entry.photo_id],
        )?;
    }
    let (json_rel, csv_rel) =
        write_audit_files(vault_root, &run_id, false, SortMode::Move, &moves_log, &conflicts)?;
    let stored = StoredAuditPayload {
        kind: "quarantine".to_string(),
        moves: moves_log,
        conflicts: conflicts.clone(),
        journal,
        reason: Some(reason.to_string()),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(AuditRunResult {
        run_id,
        dry_run: false,
        mode: SortMode::Move,
        moved_count,
        tagged_count: 0,
        reverted_count: 0,
        rolled_back: false,
        conflicts,
        audit_json_path: Some(json_rel),
        audit_csv_path: Some(csv_rel),
    })
}

pub fn quarantine_rejected(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    reason: &str,
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    let mut stmt =
        conn.prepare("SELECT id FROM photos WHERE status = 'active' AND flag = 'reject'")?;
    let ids: Vec<i64> = stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    if ids.is_empty() {
        return Ok(AuditRunResult {
            run_id: String::new(),
            dry_run: false,
            mode: SortMode::Move,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: false,
            conflicts: Vec::new(),
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    quarantine_photos(conn, vault_root, quarantine_folder, &ids, reason, read_only)
}

pub fn undo_last_run(
    conn: &Connection,
    vault_root: &Path,
    run_id: &str,
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot undo a run on a read-only vault mount.",
        ));
    }

    let row: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT mode, summary_json, dry_run FROM audit_runs WHERE id = ?1",
            params![run_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let (mode_str, summary_json, is_dry) = row.ok_or_else(|| {
        IpcError::invalid_rule(format!("Audit run '{run_id}' not found"))
    })?;
    if is_dry == 1 {
        return Err(IpcError::invalid_rule(
            "Dry-run entries did not mutate disk and do not need undo.",
        ));
    }
    let payload: StoredAuditPayload = serde_json::from_str(&summary_json)?;
    if payload.kind == "undo" {
        return Err(IpcError::invalid_rule("Cannot undo an undo record."));
    }

    let mode = match mode_str.as_str() {
        "tag_only" => SortMode::TagOnly,
        "move" => SortMode::Move,
        _ => SortMode::Hybrid,
    };

    let links = load_links(vault_root);
    let mut conflicts = Vec::new();
    let mut reverted_count = 0u64;
    let mut revert_moves_log = Vec::new();

    for entry in payload.journal.iter().rev() {
        if entry.from_rel_path != entry.to_rel_path {
            let cur_abs = resolve_photo_abs_path(vault_root, &links, &entry.to_rel_path)?;
            let orig_abs = resolve_photo_abs_path(vault_root, &links, &entry.from_rel_path)?;
            if !cur_abs.exists() {
                conflicts.push(DryRunConflict {
                    rel_path: entry.to_rel_path.clone(),
                    reason: "File missing during undo".to_string(),
                });
                continue;
            }
            if let Err(err) = move_file_atomic(&cur_abs, &orig_abs) {
                conflicts.push(DryRunConflict {
                    rel_path: entry.from_rel_path.clone(),
                    reason: format!("Undo move failed: {}", err.message),
                });
                continue;
            }
        }
        revert_moves_log.push(DryRunMoveItem {
            photo_id: entry.photo_id,
            from_rel_path: entry.to_rel_path.clone(),
            to_rel_path: entry.from_rel_path.clone(),
            add_tags: Vec::new(),
            set_color: None,
            set_flag: None,
            set_rating: None,
            collision_resolved: false,
            rule_id: Some("undo".to_string()),
        });
        reverted_count += 1;
    }

    let tx = conn.unchecked_transaction()?;
    for entry in payload.journal.iter().rev() {
        if entry.from_rel_path != entry.to_rel_path {
            let orig_name = entry
                .from_rel_path
                .rsplit('/')
                .next()
                .unwrap_or(&entry.from_rel_path)
                .to_string();
            let prev_status = entry.previous_status.as_deref().unwrap_or("active");
            let raw_f = parent_rel_folder(&entry.from_rel_path);
            let folder_rel = if raw_f.is_empty() { "." } else { raw_f.as_str() };
            tx.execute(
                "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, status = ?4, updated_at = datetime('now') WHERE id = ?5",
                params![entry.from_rel_path, orig_name, folder_rel, prev_status, entry.photo_id],
            )?;
        }
        if let Some(ref pc) = entry.previous_color {
            tx.execute(
                "UPDATE photos SET color_label = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![pc, entry.photo_id],
            )?;
        }
        if let Some(ref pf) = entry.previous_flag {
            tx.execute(
                "UPDATE photos SET flag = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![pf, entry.photo_id],
            )?;
        }
        if let Some(pr) = entry.previous_rating {
            tx.execute(
                "UPDATE photos SET rating = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![pr as i64, entry.photo_id],
            )?;
        }
        for tag in &entry.added_tags {
            if let Some(tag_id) = tx
                .query_row(
                    "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
                    params![tag],
                    |r| r.get::<_, i64>(0),
                )
                .optional()?
            {
                tx.execute(
                    "DELETE FROM photo_tags WHERE photo_id = ?1 AND tag_id = ?2 AND source = 'rule'",
                    params![entry.photo_id, tag_id],
                )?;
            }
        }
    }

    let undo_id = new_run_id("undo");
    let (json_rel, csv_rel) =
        write_audit_files(vault_root, &undo_id, false, mode, &revert_moves_log, &conflicts)?;
    let stored = StoredAuditPayload {
        kind: "undo".to_string(),
        moves: revert_moves_log,
        conflicts: conflicts.clone(),
        journal: Vec::new(),
        reason: None,
        reverted_from: Some(run_id.to_string()),
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, ?3, ?4)",
        params![
            undo_id,
            Utc::now().to_rfc3339(),
            mode.as_str(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(AuditRunResult {
        run_id: undo_id,
        dry_run: false,
        mode,
        moved_count: 0,
        tagged_count: 0,
        reverted_count,
        rolled_back: false,
        conflicts,
        audit_json_path: Some(json_rel),
        audit_csv_path: Some(csv_rel),
    })
}

/// Copies selected/kept photos into any external folder (Desktop, USB, etc.) without touching vault originals.
pub fn export_photos(
    conn: &Connection,
    vault_root: &Path,
    photo_ids: &[i64],
    destination_dir: &str,
) -> EngineResult<ExportResult> {
    let req = ExportRequest {
        query: None,
        photo_ids: Some(photo_ids.to_vec()),
        destination_dir: destination_dir.to_string(),
        layout: ExportLayout::SingleFolder,
        preferred_tags: Vec::new(),
    };
    export_filtered_photos_with_progress(conn, vault_root, &req, |_, _, _| {})
}

fn sanitize_export_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "Untagged".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Share-ready filtered exporter supporting tag combinations, ❤️ Favorites, calendar date ranges,
/// and customizable output folder layouts (`SingleFolder` default, `ByTag`, `ByDate`, `ByTagAndDate`).
/// Never moves or modifies vault originals.
pub fn export_filtered_photos_with_progress<F>(
    conn: &Connection,
    vault_root: &Path,
    req: &ExportRequest,
    on_progress: F,
) -> EngineResult<ExportResult>
where
    F: Fn(u64, u64, &str),
{
    use rusqlite::params_from_iter;
    use rusqlite::types::Value;

    let dest_trimmed = req.destination_dir.trim();
    if dest_trimmed.is_empty() {
        return Err(IpcError::invalid_rule(
            "Destination folder cannot be empty.",
        ));
    }
    let dest_root = Path::new(dest_trimmed);
    fs::create_dir_all(dest_root)?;

    // Resolve matching rows (id, rel_path, file_name, sha256, taken_at)
    let mut rows: Vec<(i64, String, String, String, Option<String>)> = Vec::new();
    if let Some(ref ids) = req.photo_ids {
        for chunk in ids.chunks(500) {
            if chunk.is_empty() {
                continue;
            }
            let ph = std::iter::repeat("?")
                .take(chunk.len())
                .collect::<Vec<_>>()
                .join(",");
            let sql = format!(
                "SELECT id, rel_path, file_name, sha256, taken_at FROM photos WHERE id IN ({ph})"
            );
            let params: Vec<Value> = chunk.iter().copied().map(Value::Integer).collect();
            let mut stmt = conn.prepare(&sql)?;
            let batch = stmt.query_map(params_from_iter(params), |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?;
            for item in batch {
                rows.push(item?);
            }
        }
    } else if let Some(ref q) = req.query {
        let (where_sql, sql_params) = build_search_where(conn, q, true);
        let sql = format!(
            "SELECT p.id, p.rel_path, p.file_name, p.sha256, p.taken_at
             FROM photos p {where_sql}
             ORDER BY COALESCE(p.taken_at, '') DESC, p.id DESC"
        );
        let mut stmt = conn.prepare(&sql)?;
        let batch = stmt.query_map(params_from_iter(sql_params), |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?;
        for item in batch {
            rows.push(item?);
        }
    } else {
        return Err(IpcError::invalid_rule(
            "Provide either photoIds or a filter query to export.",
        ));
    }

    // Load tags only if layout organizes by tag
    let need_tags = matches!(req.layout, ExportLayout::ByTag | ExportLayout::ByTagAndDate);
    let mut tags_by_photo: HashMap<i64, Vec<String>> = HashMap::new();
    if need_tags && !rows.is_empty() {
        let ids: Vec<i64> = rows.iter().map(|r| r.0).collect();
        for chunk in ids.chunks(500) {
            let ph = std::iter::repeat("?")
                .take(chunk.len())
                .collect::<Vec<_>>()
                .join(",");
            let sql = format!(
                "SELECT pt.photo_id, t.name FROM photo_tags pt
                 JOIN tags t ON t.id = pt.tag_id
                 WHERE pt.photo_id IN ({ph})
                 ORDER BY t.name COLLATE NOCASE ASC"
            );
            let params: Vec<Value> = chunk.iter().copied().map(Value::Integer).collect();
            let mut stmt = conn.prepare(&sql)?;
            let batch = stmt.query_map(params_from_iter(params), |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })?;
            for item in batch {
                let (pid, tname) = item?;
                tags_by_photo.entry(pid).or_default().push(tname);
            }
        }
    }

    let pref_lower: Vec<String> = req
        .preferred_tags
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();

    let links = load_links(vault_root);
    let total = rows.len() as u64;
    let mut exported_count = 0u64;
    let mut skipped_count = 0u64;
    let mut collision_renamed = 0u64;
    let mut warnings = Vec::new();

    for (idx, (pid, rel_path, file_name, sha256, taken_at)) in rows.into_iter().enumerate() {
        if is_cancelled() {
            warnings.push(ScanWarning {
                rel_path: String::new(),
                reason: "Export cancelled by user.".to_string(),
            });
            break;
        }
        let done = (idx + 1) as u64;
        if total <= 40 || done % 3 == 0 || done == total {
            on_progress(done, total, &file_name);
        }

        let src_abs = match resolve_photo_abs_path(vault_root, &links, &rel_path) {
            Ok(p) => p,
            Err(err) => {
                warnings.push(ScanWarning {
                    rel_path,
                    reason: err.message,
                });
                skipped_count += 1;
                continue;
            }
        };
        if !src_abs.exists() {
            warnings.push(ScanWarning {
                rel_path,
                reason: "Source file missing on disk".to_string(),
            });
            skipped_count += 1;
            continue;
        }

        let target_dir = match req.layout {
            ExportLayout::SingleFolder => dest_root.to_path_buf(),
            ExportLayout::ByTag | ExportLayout::ByTagAndDate => {
                let ptags = tags_by_photo.get(&pid).map(|v| v.as_slice()).unwrap_or(&[]);
                let chosen_tag = pref_lower
                    .iter()
                    .find_map(|pref| ptags.iter().find(|t| t.to_ascii_lowercase() == *pref))
                    .or_else(|| ptags.first())
                    .map(|s| sanitize_export_segment(s))
                    .unwrap_or_else(|| "Untagged".to_string());
                if req.layout == ExportLayout::ByTag {
                    dest_root.join(chosen_tag)
                } else {
                    let ym = match taken_at.as_deref() {
                        Some(s) if s.len() >= 7 => format!("{}-{}", &s[0..4], &s[5..7]),
                        _ => "Undated".to_string(),
                    };
                    dest_root.join(chosen_tag).join(ym)
                }
            }
            ExportLayout::ByDate => match taken_at.as_deref() {
                Some(s) if s.len() >= 7 => dest_root.join(&s[0..4]).join(&s[5..7]),
                _ => dest_root.join("Undated"),
            },
        };
        if let Err(err) = fs::create_dir_all(&target_dir) {
            warnings.push(ScanWarning {
                rel_path,
                reason: format!("Could not create export folder: {err}"),
            });
            skipped_count += 1;
            continue;
        }

        let mut target = target_dir.join(&file_name);
        if target.exists() {
            collision_renamed += 1;
            let stem = Path::new(&file_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("photo");
            let ext = Path::new(&file_name)
                .extension()
                .and_then(|s| s.to_str())
                .map(|e| format!(".{e}"))
                .unwrap_or_default();
            let short_hash = &sha256[..8.min(sha256.len())];
            target = target_dir.join(format!("{stem}_{short_hash}{ext}"));
            let mut n = 2u32;
            while target.exists() {
                target = target_dir.join(format!("{stem}_{short_hash}_{n}{ext}"));
                n += 1;
            }
        }

        match fs::copy(&src_abs, &target) {
            Ok(_) => exported_count += 1,
            Err(err) => {
                warnings.push(ScanWarning {
                    rel_path,
                    reason: format!("Copy failed: {err}"),
                });
                skipped_count += 1;
            }
        }
    }

    Ok(ExportResult {
        exported_count,
        skipped_count,
        collision_renamed,
        destination_dir: dest_root.to_string_lossy().into_owned(),
        warnings,
    })
}

pub fn empty_quarantine(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    confirm_permanent: bool,
    read_only: bool,
) -> EngineResult<EmptyQuarantineResult> {
    empty_quarantine_category(conn, vault_root, quarantine_folder, None, confirm_permanent, read_only)
}

/// Permanently deletes quarantined files — either a single category (`Some(AutoCategory::Messaging)`,
/// `Screenshot`, `Video`, `Document`, `Photo`) or all quarantined files (`None`).
/// Requires explicit `confirm_permanent = true` and guards against deleting anything outside `quarantine_folder`.
pub fn empty_quarantine_category(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    category: Option<AutoCategory>,
    confirm_permanent: bool,
    read_only: bool,
) -> EngineResult<EmptyQuarantineResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot empty quarantine on a read-only vault mount.",
        ));
    }
    if !confirm_permanent {
        return Err(IpcError::invalid_rule(
            "Explicit confirmation is required to move quarantined items to Trash.",
        ));
    }
    crate::safety::backup_catalog_rolling(vault_root, conn, 3, read_only);

    let q_prefix = format!("{}/", quarantine_folder.trim_matches('/').to_ascii_lowercase());
    let rows: Vec<(i64, String, i64, String, String)> = if let Some(cat) = category {
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, size_bytes, sha256, auto_category FROM photos WHERE status = 'quarantined' AND auto_category = ?1",
        )?;
        let out = stmt
            .query_map(params![cat.as_str()], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        out
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, size_bytes, sha256, auto_category FROM photos WHERE status = 'quarantined'",
        )?;
        let out = stmt
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        out
    };

    let links = load_links(vault_root);
    let empty_excludes: HashSet<i64> = HashSet::new();
    let mut deleted_ids = Vec::new();
    let mut deleted_paths = Vec::new();
    let mut freed_bytes = 0u64;
    let mut skipped_last_copy = 0u64;
    let mut used_os_bin = false;
    let mut vault_trash_folder: Option<String> = None;
    let mut warnings = Vec::new();

    for (id, rel_path, db_size, sha256, auto_cat) in rows {
        if !rel_path.to_ascii_lowercase().starts_with(&q_prefix) {
            warnings.push(ScanWarning {
                rel_path,
                reason: "Skipped: file is outside quarantine folder safety boundary".to_string(),
            });
            continue;
        }
        // Last-Copy Guard on bulk "Empty All Quarantine": protect photos/videos that have no
        // other active copy on disk.
        if category.is_none() && (auto_cat == "photo" || auto_cat == "video") {
            if !has_other_active_copy_on_disk(conn, vault_root, &links, &empty_excludes, &sha256) {
                skipped_last_copy += 1;
                warnings.push(ScanWarning {
                    rel_path,
                    reason: "Last-Copy Guard: kept in Quarantine because no other active copy exists on disk".to_string(),
                });
                continue;
            }
        }
        match resolve_photo_abs_path(vault_root, &links, &rel_path) {
            Ok(abs) => {
                if abs.exists() {
                    let disk_bytes = fs::metadata(&abs)
                        .map(|m| m.len())
                        .unwrap_or(db_size.max(0) as u64);
                    match crate::safety::safe_trash_file(vault_root, &abs, &rel_path) {
                        Ok(outcome) => {
                            match outcome {
                                crate::safety::TrashOutcome::OsRecycleBin => used_os_bin = true,
                                crate::safety::TrashOutcome::VaultTrash(folder) => {
                                    vault_trash_folder = Some(folder);
                                }
                            }
                            freed_bytes += disk_bytes;
                            deleted_ids.push(id);
                            deleted_paths.push(rel_path);
                        }
                        Err(err) => warnings.push(ScanWarning {
                            rel_path,
                            reason: format!("Could not move file to Trash: {err}"),
                        }),
                    }
                } else {
                    deleted_ids.push(id);
                    deleted_paths.push(rel_path);
                }
            }
            Err(err) => warnings.push(ScanWarning {
                rel_path,
                reason: err.message,
            }),
        }
    }

    let trash_destination = summarize_trash_destination(used_os_bin, vault_trash_folder.as_deref());
    let run_id = new_run_id("empty-quar");
    let logs_dir = vault_root.join("vault").join("logs");
    fs::create_dir_all(&logs_dir)?;
    let json_rel = format!("vault/logs/{run_id}.json");
    let json_abs = logs_dir.join(format!("{run_id}.json"));
    let target_cat_label = category.map(|c| c.as_str()).unwrap_or("all");
    let audit_doc = serde_json::json!({
        "runId": run_id,
        "kind": "empty_quarantine",
        "category": target_cat_label,
        "timestamp": Utc::now().to_rfc3339(),
        "deletedCount": deleted_ids.len(),
        "skippedLastCopy": skipped_last_copy,
        "trashDestination": trash_destination,
        "freedBytes": freed_bytes,
        "deletedPaths": deleted_paths,
        "warnings": warnings,
    });
    fs::write(&json_abs, serde_json::to_string_pretty(&audit_doc)?)?;

    let tx = conn.unchecked_transaction()?;
    for id in &deleted_ids {
        tx.execute("DELETE FROM photos WHERE id = ?1", params![id])?;
    }
    let stored = StoredAuditPayload {
        kind: "undo".to_string(),
        moves: Vec::new(),
        conflicts: Vec::new(),
        journal: Vec::new(),
        reason: Some(format!(
            "empty_quarantine({target_cat_label}): trashed {} file(s) to {}, freed {} bytes, skipped_last_copy={}",
            deleted_ids.len(),
            trash_destination.as_deref().unwrap_or("none"),
            freed_bytes,
            skipped_last_copy
        )),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(EmptyQuarantineResult {
        deleted_count: deleted_ids.len() as u64,
        freed_bytes,
        audit_json_path: Some(json_rel),
        trash_destination,
        skipped_last_copy,
        warnings,
    })
}

/// Permanently deletes all active items currently marked as Rejected (`flag = 'reject'`).
/// Writes an audit log to `vault/logs/` and never touches Keep/Unflagged/Quarantined items.
pub fn delete_rejected_permanently(
    conn: &Connection,
    vault_root: &Path,
    confirm_permanent: bool,
    read_only: bool,
) -> EngineResult<EmptyQuarantineResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot delete files on a read-only vault mount.",
        ));
    }
    if !confirm_permanent {
        return Err(IpcError::invalid_rule(
            "Permanent delete requires confirmation.",
        ));
    }
    let rows: Vec<(i64, String, u64)> = {
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, size_bytes FROM photos WHERE status = 'active' AND flag = 'reject'",
        )?;
        let out = stmt
            .query_map([], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?.max(0) as u64))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        out
    };
    delete_exact_rows_with_audit(conn, vault_root, rows, "delete_rejected")
}

/// Permanently deletes rejected files (`status = 'active' AND flag = 'reject'`) directly from the
/// user's PC or portable drive (immediately reclaiming disk space). When `photo_ids` is `Some(ids)`,
/// only the matching rejected items are deleted (non-rejected IDs are strictly ignored).
pub fn purge_rejected_from_device(
    conn: &Connection,
    vault_root: &Path,
    photo_ids: Option<&[i64]>,
    confirm_permanent: bool,
    read_only: bool,
) -> EngineResult<EmptyQuarantineResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot delete files on a read-only vault mount.",
        ));
    }
    if !confirm_permanent {
        return Err(IpcError::invalid_rule(
            "Permanent deletion from device requires explicit confirmation.",
        ));
    }

    let mut rows: Vec<(i64, String, u64)> = Vec::new();
    let mut warnings: Vec<ScanWarning> = Vec::new();

    if let Some(ids) = photo_ids {
        for pid in ids {
            let item: Option<(i64, String, u64, String, String)> = conn
                .query_row(
                    "SELECT id, rel_path, size_bytes, status, flag FROM photos WHERE id = ?1",
                    params![pid],
                    |r| {
                        Ok((
                            r.get::<_, i64>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, i64>(2)?.max(0) as u64,
                            r.get::<_, String>(3)?,
                            r.get::<_, String>(4)?,
                        ))
                    },
                )
                .ok();
            if let Some((id, rel, sz, status, flag)) = item {
                if status == "active" && flag == "reject" {
                    rows.push((id, rel, sz));
                } else {
                    warnings.push(ScanWarning {
                        rel_path: rel,
                        reason: "Skipped: item is not marked as Rejected.".to_string(),
                    });
                }
            }
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, size_bytes FROM photos WHERE status = 'active' AND flag = 'reject'",
        )?;
        rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?.max(0) as u64))
            })?
            .collect::<Result<Vec<_>, _>>()?;
    }

    crate::safety::backup_catalog_rolling(vault_root, conn, 3, false);
    let links = load_links(vault_root);
    let mut deleted_ids: Vec<i64> = Vec::new();
    let mut deleted_paths: Vec<String> = Vec::new();
    let mut freed_bytes = 0u64;

    for (id, rel_path, size_bytes) in rows {
        match resolve_photo_abs_path(vault_root, &links, &rel_path) {
            Ok(abs) => {
                if abs.exists() {
                    match fs::remove_file(&abs) {
                        Ok(()) => {
                            deleted_ids.push(id);
                            deleted_paths.push(rel_path);
                            freed_bytes += size_bytes;
                        }
                        Err(err) => warnings.push(ScanWarning {
                            rel_path,
                            reason: format!("Failed to permanently delete file: {err}"),
                        }),
                    }
                } else {
                    // Already removed from disk — remove catalog row cleanly.
                    deleted_ids.push(id);
                    deleted_paths.push(rel_path);
                }
            }
            Err(err) => warnings.push(ScanWarning {
                rel_path,
                reason: err.message,
            }),
        }
    }

    let run_id = new_run_id("purge-rejected");
    let logs_dir = vault_root.join("vault").join("logs");
    fs::create_dir_all(&logs_dir)?;
    let json_rel = format!("vault/logs/{run_id}.json");
    let json_abs = logs_dir.join(format!("{run_id}.json"));
    let audit_doc = serde_json::json!({
        "runId": run_id,
        "kind": "purge_rejected_from_device",
        "timestamp": Utc::now().to_rfc3339(),
        "deletedCount": deleted_ids.len(),
        "freedBytes": freed_bytes,
        "deletedPaths": deleted_paths,
        "warnings": warnings,
    });
    fs::write(&json_abs, serde_json::to_string_pretty(&audit_doc)?)?;

    let tx = conn.unchecked_transaction()?;
    for id in &deleted_ids {
        tx.execute("DELETE FROM photos WHERE id = ?1", params![id])?;
    }
    let stored = StoredAuditPayload {
        kind: "undo".to_string(),
        moves: Vec::new(),
        conflicts: Vec::new(),
        journal: Vec::new(),
        reason: Some(format!(
            "purge_rejected_from_device: permanently deleted {} file(s), freed {} bytes",
            deleted_ids.len(),
            freed_bytes
        )),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(EmptyQuarantineResult {
        deleted_count: deleted_ids.len() as u64,
        freed_bytes,
        audit_json_path: Some(json_rel),
        trash_destination: None,
        skipped_last_copy: 0,
        warnings,
    })
}

/// Permanently deletes specific marked items inside Quarantine.
/// Guards strictly that every row has `status = 'quarantined'` and resides inside `quarantine_folder`.
pub fn delete_quarantined_photos(
    conn: &Connection,
    vault_root: &Path,
    quarantine_folder: &str,
    photo_ids: &[i64],
    confirm_permanent: bool,
    read_only: bool,
) -> EngineResult<EmptyQuarantineResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot delete files on a read-only vault mount.",
        ));
    }
    if !confirm_permanent {
        return Err(IpcError::invalid_rule(
            "Permanent delete requires confirmation.",
        ));
    }
    let q_prefix = quarantine_folder.trim_matches('/').to_ascii_lowercase();
    let mut rows: Vec<(i64, String, u64)> = Vec::new();
    let mut warnings: Vec<ScanWarning> = Vec::new();
    for &pid in photo_ids {
        let item: Option<(i64, String, u64, String)> = conn
            .query_row(
                "SELECT id, rel_path, size_bytes, status FROM photos WHERE id = ?1",
                params![pid],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get::<_, i64>(2)?.max(0) as u64,
                        r.get(3)?,
                    ))
                },
            )
            .optional()?;
        if let Some((id, rel, sz, status)) = item {
            let rel_low = rel.to_ascii_lowercase();
            if status == "quarantined"
                && (rel_low.starts_with(&format!("{q_prefix}/")) || rel_low == q_prefix)
            {
                rows.push((id, rel, sz));
            } else {
                warnings.push(ScanWarning {
                    rel_path: rel,
                    reason: "Skipped: item is not inside Quarantine.".to_string(),
                });
            }
        }
    }
    let mut res = delete_exact_rows_with_audit(conn, vault_root, rows, "delete_quarantine_selection")?;
    res.warnings.extend(warnings);
    Ok(res)
}

fn delete_exact_rows_with_audit(
    conn: &Connection,
    vault_root: &Path,
    rows: Vec<(i64, String, u64)>,
    kind_label: &str,
) -> EngineResult<EmptyQuarantineResult> {
    crate::safety::backup_catalog_rolling(vault_root, conn, 3, false);
    let links = load_links(vault_root);
    let mut deleted_ids: Vec<i64> = Vec::new();
    let mut deleted_paths: Vec<String> = Vec::new();
    let mut freed_bytes = 0u64;
    let mut used_os_bin = false;
    let mut vault_trash_folder: Option<String> = None;
    let mut warnings: Vec<ScanWarning> = Vec::new();

    for (id, rel_path, size_bytes) in rows {
        match resolve_photo_abs_path(vault_root, &links, &rel_path) {
            Ok(abs) => {
                if abs.exists() {
                    match crate::safety::safe_trash_file(vault_root, &abs, &rel_path) {
                        Ok(outcome) => {
                            match outcome {
                                crate::safety::TrashOutcome::OsRecycleBin => used_os_bin = true,
                                crate::safety::TrashOutcome::VaultTrash(folder) => {
                                    vault_trash_folder = Some(folder);
                                }
                            }
                            deleted_ids.push(id);
                            deleted_paths.push(rel_path);
                            freed_bytes += size_bytes;
                        }
                        Err(err) => warnings.push(ScanWarning {
                            rel_path,
                            reason: format!("Failed to move file to Trash: {err}"),
                        }),
                    }
                } else {
                    // Already gone on disk — clean up the catalog entry
                    deleted_ids.push(id);
                    deleted_paths.push(rel_path);
                }
            }
            Err(err) => warnings.push(ScanWarning {
                rel_path,
                reason: err.message,
            }),
        }
    }

    let trash_destination = summarize_trash_destination(used_os_bin, vault_trash_folder.as_deref());
    let run_id = new_run_id(kind_label);
    let logs_dir = vault_root.join("vault").join("logs");
    fs::create_dir_all(&logs_dir)?;
    let json_rel = format!("vault/logs/{run_id}.json");
    let json_abs = logs_dir.join(format!("{run_id}.json"));
    let audit_doc = serde_json::json!({
        "runId": run_id,
        "kind": kind_label,
        "timestamp": Utc::now().to_rfc3339(),
        "deletedCount": deleted_ids.len(),
        "trashDestination": trash_destination,
        "freedBytes": freed_bytes,
        "deletedPaths": deleted_paths,
        "warnings": warnings,
    });
    fs::write(&json_abs, serde_json::to_string_pretty(&audit_doc)?)?;

    let tx = conn.unchecked_transaction()?;
    for id in &deleted_ids {
        tx.execute("DELETE FROM photos WHERE id = ?1", params![id])?;
    }
    let stored = StoredAuditPayload {
        kind: "undo".to_string(),
        moves: Vec::new(),
        conflicts: Vec::new(),
        journal: Vec::new(),
        reason: Some(format!(
            "{kind_label}: trashed {} file(s) to {}, freed {} bytes",
            deleted_ids.len(),
            trash_destination.as_deref().unwrap_or("none"),
            freed_bytes
        )),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(EmptyQuarantineResult {
        deleted_count: deleted_ids.len() as u64,
        freed_bytes,
        audit_json_path: Some(json_rel),
        trash_destination,
        skipped_last_copy: 0,
        warnings,
    })
}

/// Restores quarantined photo(s) back to their original folder (looked up from audit journal across app restarts),
/// falling back to `<media_root>/Restored/<filename>` if no prior journal entry exists.
pub fn restore_from_quarantine(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    photo_ids: &[i64],
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot restore photos on a read-only vault mount.",
        ));
    }

    let photos = load_all_photos(conn)?;
    let mut occupied_lower: HashSet<String> = photos
        .iter()
        .filter(|p| p.status != PhotoStatus::Missing)
        .map(|p| p.rel_path.to_lowercase())
        .collect();

    // Look up original pre-quarantine path from persisted audit_runs (most recent first)
    let mut original_paths: HashMap<i64, String> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT summary_json FROM audit_runs WHERE dry_run = 0 ORDER BY started_at DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for raw in rows.flatten() {
            if let Ok(payload) = serde_json::from_str::<StoredAuditPayload>(&raw) {
                for entry in payload.journal {
                    if entry.new_status.as_deref() == Some("quarantined")
                        && !entry.from_rel_path.is_empty()
                    {
                        original_paths
                            .entry(entry.photo_id)
                            .or_insert(entry.from_rel_path);
                    }
                }
            }
        }
    }

    let links = load_links(vault_root);
    let mut completed_fs: Vec<(String, String)> = Vec::new();
    let mut journal: Vec<JournalEntry> = Vec::new();
    let mut moves_log: Vec<DryRunMoveItem> = Vec::new();
    let mut conflicts: Vec<DryRunConflict> = Vec::new();
    let mut rolled_back = false;
    let media_prefix = media_root.trim_matches('/');

    for &pid in photo_ids {
        let Some(photo) = photos.iter().find(|p| p.id == pid) else {
            continue;
        };
        if photo.status != PhotoStatus::Quarantined {
            continue;
        }
        let desired = original_paths
            .get(&pid)
            .filter(|p| !p.to_ascii_lowercase().starts_with("_duplicates_quarantine/"))
            .cloned()
            .unwrap_or_else(|| {
                if media_prefix.is_empty() {
                    format!("Restored/{}", photo.file_name)
                } else {
                    format!("{media_prefix}/Restored/{}", photo.file_name)
                }
            });
        let (target_rel, collided) = resolve_case_insensitive_collision(
            &desired,
            &occupied_lower,
            &photo.sha256,
            "suffix_hash_short",
        );
        assert_relative_path(&target_rel)?;

        let from_abs = resolve_photo_abs_path(vault_root, &links, &photo.rel_path)?;
        let to_abs = resolve_photo_abs_path(vault_root, &links, &target_rel)?;
        if !from_abs.exists() {
            conflicts.push(DryRunConflict {
                rel_path: photo.rel_path.clone(),
                reason: "Quarantined file missing on disk".to_string(),
            });
            continue;
        }
        if let Err(err) = move_file_atomic(&from_abs, &to_abs) {
            conflicts.push(DryRunConflict {
                rel_path: photo.rel_path.clone(),
                reason: format!("Restore failed ({}); rolling back", err.message),
            });
            rolled_back = true;
            break;
        }
        occupied_lower.remove(&photo.rel_path.to_lowercase());
        occupied_lower.insert(target_rel.to_lowercase());
        completed_fs.push((photo.rel_path.clone(), target_rel.clone()));

        moves_log.push(DryRunMoveItem {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path: target_rel.clone(),
            add_tags: Vec::new(),
            set_color: None,
            set_flag: Some(PhotoFlag::Unflagged),
            set_rating: None,
            collision_resolved: collided,
            rule_id: Some("restore_quarantine".to_string()),
        });
        journal.push(JournalEntry {
            photo_id: photo.id,
            from_rel_path: photo.rel_path.clone(),
            to_rel_path: target_rel,
            added_tags: Vec::new(),
            previous_status: Some(PhotoStatus::Quarantined.as_str().to_string()),
            new_status: Some(PhotoStatus::Active.as_str().to_string()),
            previous_color: None,
            new_color: None,
            previous_flag: Some(photo.flag.as_str().to_string()),
            new_flag: Some(PhotoFlag::Unflagged.as_str().to_string()),
            previous_rating: None,
            new_rating: None,
        });
    }

    if rolled_back {
        for (orig_from, orig_to) in completed_fs.into_iter().rev() {
            if let (Ok(from_abs), Ok(to_abs)) = (
                resolve_photo_abs_path(vault_root, &links, &orig_to),
                resolve_photo_abs_path(vault_root, &links, &orig_from),
            ) {
                let _ = move_file_atomic(&from_abs, &to_abs);
            }
        }
        return Ok(AuditRunResult {
            run_id: String::new(),
            dry_run: false,
            mode: SortMode::Move,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: true,
            conflicts,
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    let moved_count = journal.len() as u64;
    let run_id = new_run_id("restore");
    let tx = conn.unchecked_transaction()?;
    for entry in &journal {
        let file_name = entry
            .to_rel_path
            .rsplit('/')
            .next()
            .unwrap_or(&entry.to_rel_path)
            .to_string();
        let raw_f = parent_rel_folder(&entry.to_rel_path);
        let folder_rel = if raw_f.is_empty() { "." } else { raw_f.as_str() };
        tx.execute(
            "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, status = 'active', flag = 'unflagged', updated_at = datetime('now') WHERE id = ?4",
            params![entry.to_rel_path, file_name, folder_rel, entry.photo_id],
        )?;
    }
    let (json_rel, csv_rel) =
        write_audit_files(vault_root, &run_id, false, SortMode::Move, &moves_log, &conflicts)?;
    let stored = StoredAuditPayload {
        kind: "apply".to_string(),
        moves: moves_log,
        conflicts: conflicts.clone(),
        journal,
        reason: Some("restore_from_quarantine".to_string()),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(AuditRunResult {
        run_id,
        dry_run: false,
        mode: SortMode::Move,
        moved_count,
        tagged_count: 0,
        reverted_count: 0,
        rolled_back: false,
        conflicts,
        audit_json_path: Some(json_rel),
        audit_csv_path: Some(csv_rel),
    })
}

/// Atomically swaps a quarantined duplicate (`restore_id`) with its currently kept active original
/// (`quarantine_id`) so the chosen duplicate becomes the active original and the previous original
/// moves safely into Quarantine. Recorded as a single reversible `audit_runs` entry for `Ctrl+Z`.
pub fn swap_quarantine_original(
    conn: &Connection,
    vault_root: &Path,
    media_root: &str,
    quarantine_folder: &str,
    restore_id: i64,
    quarantine_id: i64,
    read_only: bool,
) -> EngineResult<AuditRunResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot swap original and duplicate on a read-only vault mount.",
        ));
    }
    if restore_id == quarantine_id {
        return Err(IpcError::invalid_rule(
            "Cannot swap a photo with itself.",
        ));
    }

    let photos = load_all_photos(conn)?;
    let restore_photo = photos
        .iter()
        .find(|p| p.id == restore_id)
        .ok_or_else(|| IpcError::invalid_rule(format!("Quarantined photo #{restore_id} not found")))?
        .clone();
    let quarantine_photo = photos
        .iter()
        .find(|p| p.id == quarantine_id)
        .ok_or_else(|| IpcError::invalid_rule(format!("Active photo #{quarantine_id} not found")))?
        .clone();

    if restore_photo.status != PhotoStatus::Quarantined {
        return Err(IpcError::invalid_rule(format!(
            "Photo #{} is not currently in Quarantine.",
            restore_id
        )));
    }
    if quarantine_photo.status != PhotoStatus::Active {
        return Err(IpcError::invalid_rule(format!(
            "Photo #{} is not an active photo.",
            quarantine_id
        )));
    }

    let mut occupied_lower: HashSet<String> = photos
        .iter()
        .filter(|p| p.status != PhotoStatus::Missing)
        .map(|p| p.rel_path.to_lowercase())
        .collect();

    // Look up restore_photo's original pre-quarantine path from persisted audit_runs (most recent first)
    let mut restored_orig_path: Option<String> = None;
    {
        let mut stmt = conn.prepare(
            "SELECT summary_json FROM audit_runs WHERE dry_run = 0 ORDER BY started_at DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        'outer: for raw in rows.flatten() {
            if let Ok(payload) = serde_json::from_str::<StoredAuditPayload>(&raw) {
                for entry in payload.journal {
                    if entry.photo_id == restore_id
                        && entry.new_status.as_deref() == Some("quarantined")
                        && !entry.from_rel_path.is_empty()
                    {
                        restored_orig_path = Some(entry.from_rel_path);
                        break 'outer;
                    }
                }
            }
        }
    }

    let q_folder_clean = quarantine_folder.trim_matches('/');
    let q_prefix_lower = format!("{}/", q_folder_clean.to_ascii_lowercase());
    let media_prefix = media_root.trim_matches('/');

    // Target 1: move active original into Quarantine
    let quar_desired = format!("{q_folder_clean}/{}", quarantine_photo.file_name);
    let (quar_target_rel, quar_collided) = resolve_case_insensitive_collision(
        &quar_desired,
        &occupied_lower,
        &quarantine_photo.sha256,
        "suffix_hash_short",
    );
    assert_relative_path(&quar_target_rel)?;
    // Update occupied set for step 1 so step 2 can reclaim quarantine_photo's old path if it matches
    occupied_lower.remove(&quarantine_photo.rel_path.to_lowercase());
    occupied_lower.insert(quar_target_rel.to_lowercase());

    // Target 2: restore duplicate to its pre-quarantine path, else beside the old original, else Restored/
    let restore_desired = restored_orig_path
        .filter(|p| !p.to_ascii_lowercase().starts_with(&q_prefix_lower))
        .unwrap_or_else(|| {
            if let Some((parent, _)) = quarantine_photo.rel_path.rsplit_once('/') {
                format!("{parent}/{}", restore_photo.file_name)
            } else if media_prefix.is_empty() {
                format!("Restored/{}", restore_photo.file_name)
            } else {
                format!("{media_prefix}/Restored/{}", restore_photo.file_name)
            }
        });
    occupied_lower.remove(&restore_photo.rel_path.to_lowercase());
    let (restore_target_rel, restore_collided) = resolve_case_insensitive_collision(
        &restore_desired,
        &occupied_lower,
        &restore_photo.sha256,
        "suffix_hash_short",
    );
    assert_relative_path(&restore_target_rel)?;

    let links = load_links(vault_root);
    let quar_from_abs = resolve_photo_abs_path(vault_root, &links, &quarantine_photo.rel_path)?;
    let quar_to_abs = resolve_photo_abs_path(vault_root, &links, &quar_target_rel)?;
    let rest_from_abs = resolve_photo_abs_path(vault_root, &links, &restore_photo.rel_path)?;
    let rest_to_abs = resolve_photo_abs_path(vault_root, &links, &restore_target_rel)?;

    if !quar_from_abs.exists() {
        return Err(IpcError::missing_file(
            format!("Active original missing on disk: {}", quarantine_photo.rel_path),
            Some(quarantine_photo.rel_path),
        ));
    }
    if !rest_from_abs.exists() {
        return Err(IpcError::missing_file(
            format!("Quarantined duplicate missing on disk: {}", restore_photo.rel_path),
            Some(restore_photo.rel_path),
        ));
    }

    // Step 1: move active original into Quarantine first (frees its path if filenames match)
    if let Err(err) = move_file_atomic(&quar_from_abs, &quar_to_abs) {
        return Ok(AuditRunResult {
            run_id: String::new(),
            dry_run: false,
            mode: SortMode::Move,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: true,
            conflicts: vec![DryRunConflict {
                rel_path: quarantine_photo.rel_path,
                reason: format!("Swap failed moving original to Quarantine: {}", err.message),
            }],
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    // Step 2: restore duplicate to active vault; roll back step 1 on any failure
    if let Err(err) = move_file_atomic(&rest_from_abs, &rest_to_abs) {
        let _ = move_file_atomic(&quar_to_abs, &quar_from_abs);
        return Ok(AuditRunResult {
            run_id: String::new(),
            dry_run: false,
            mode: SortMode::Move,
            moved_count: 0,
            tagged_count: 0,
            reverted_count: 0,
            rolled_back: true,
            conflicts: vec![DryRunConflict {
                rel_path: restore_photo.rel_path,
                reason: format!("Swap failed restoring duplicate (rolled back): {}", err.message),
            }],
            audit_json_path: None,
            audit_csv_path: None,
        });
    }

    let moves_log = vec![
        DryRunMoveItem {
            photo_id: quarantine_photo.id,
            from_rel_path: quarantine_photo.rel_path.clone(),
            to_rel_path: quar_target_rel.clone(),
            add_tags: Vec::new(),
            set_color: None,
            set_flag: None,
            set_rating: None,
            collision_resolved: quar_collided,
            rule_id: Some("swap_original_out".to_string()),
        },
        DryRunMoveItem {
            photo_id: restore_photo.id,
            from_rel_path: restore_photo.rel_path.clone(),
            to_rel_path: restore_target_rel.clone(),
            add_tags: Vec::new(),
            set_color: None,
            set_flag: Some(PhotoFlag::Unflagged),
            set_rating: None,
            collision_resolved: restore_collided,
            rule_id: Some("swap_original_in".to_string()),
        },
    ];

    let journal = vec![
        JournalEntry {
            photo_id: quarantine_photo.id,
            from_rel_path: quarantine_photo.rel_path.clone(),
            to_rel_path: quar_target_rel.clone(),
            added_tags: Vec::new(),
            previous_status: Some(PhotoStatus::Active.as_str().to_string()),
            new_status: Some(PhotoStatus::Quarantined.as_str().to_string()),
            previous_color: None,
            new_color: None,
            previous_flag: None,
            new_flag: None,
            previous_rating: None,
            new_rating: None,
        },
        JournalEntry {
            photo_id: restore_photo.id,
            from_rel_path: restore_photo.rel_path.clone(),
            to_rel_path: restore_target_rel.clone(),
            added_tags: Vec::new(),
            previous_status: Some(PhotoStatus::Quarantined.as_str().to_string()),
            new_status: Some(PhotoStatus::Active.as_str().to_string()),
            previous_color: None,
            new_color: None,
            previous_flag: Some(restore_photo.flag.as_str().to_string()),
            new_flag: Some(PhotoFlag::Unflagged.as_str().to_string()),
            previous_rating: None,
            new_rating: None,
        },
    ];

    let quar_new_name = quar_target_rel
        .rsplit('/')
        .next()
        .unwrap_or(&quar_target_rel)
        .to_string();
    let rest_new_name = restore_target_rel
        .rsplit('/')
        .next()
        .unwrap_or(&restore_target_rel)
        .to_string();

    let run_id = new_run_id("swap");
    let tx = conn.unchecked_transaction()?;
    let q_raw_f = parent_rel_folder(&quar_target_rel);
    let q_folder_rel = if q_raw_f.is_empty() { "." } else { q_raw_f.as_str() };
    let r_raw_f = parent_rel_folder(&restore_target_rel);
    let r_folder_rel = if r_raw_f.is_empty() { "." } else { r_raw_f.as_str() };
    tx.execute(
        "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, status = 'quarantined', updated_at = datetime('now') WHERE id = ?4",
        params![quar_target_rel, quar_new_name, q_folder_rel, quarantine_photo.id],
    )?;
    tx.execute(
        "UPDATE photos SET rel_path = ?1, file_name = ?2, folder_rel = ?3, status = 'active', flag = 'unflagged', updated_at = datetime('now') WHERE id = ?4",
        params![restore_target_rel, rest_new_name, r_folder_rel, restore_photo.id],
    )?;

    let (json_rel, csv_rel) =
        write_audit_files(vault_root, &run_id, false, SortMode::Move, &moves_log, &[])?;
    let stored = StoredAuditPayload {
        kind: "apply".to_string(),
        moves: moves_log,
        conflicts: Vec::new(),
        journal,
        reason: Some("swap_quarantine_original".to_string()),
        reverted_from: None,
    };
    tx.execute(
        "INSERT INTO audit_runs (id, started_at, dry_run, mode, summary_json)
         VALUES (?1, ?2, 0, 'move', ?3)",
        params![
            run_id,
            Utc::now().to_rfc3339(),
            serde_json::to_string(&stored)?
        ],
    )?;
    tx.commit()?;
    rebuild_fts_index(conn)?;

    Ok(AuditRunResult {
        run_id,
        dry_run: false,
        mode: SortMode::Move,
        moved_count: 2,
        tagged_count: 0,
        reverted_count: 0,
        rolled_back: false,
        conflicts: Vec::new(),
        audit_json_path: Some(json_rel),
        audit_csv_path: Some(csv_rel),
    })
}
