use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};

use crate::db::{catalog_path, rebuild_fts_index};
use crate::error::{EngineResult, IpcError};
use crate::models::{ColorLabel, PhotoFlag, PhotoRecord, PhotoStatus, SyncSampleItem, VaultSyncReport};
use crate::search::load_all_photos;
use crate::tags::ensure_tag;

struct SourcePhotoMeta {
    id: i64,
    sha256: String,
    flag: PhotoFlag,
    rating: u8,
    color_label: ColorLabel,
    updated_at: String,
}

fn resolve_source_catalog_path(source_input: &str) -> EngineResult<PathBuf> {
    let trimmed = source_input.trim();
    if trimmed.is_empty() {
        return Err(IpcError::invalid_rule(
            "Please select a source vault folder or catalog.sqlite file.",
        ));
    }
    let p = PathBuf::from(trimmed);
    if p.is_file() {
        return Ok(p);
    }
    let nested = p.join("vault").join("catalog.sqlite");
    if nested.is_file() {
        return Ok(nested);
    }
    let direct = p.join("catalog.sqlite");
    if direct.is_file() {
        return Ok(direct);
    }
    Err(IpcError::missing_file(
        format!(
            "Could not find catalog.sqlite inside '{}'. Choose a ChronoVault folder or catalog.sqlite file.",
            trimmed
        ),
        None,
    ))
}

fn table_exists(conn: &Connection, table_name: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
        params![table_name],
        |_| Ok(()),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

fn table_has_column(conn: &Connection, table_name: &str, column_name: &str) -> bool {
    let Ok(mut stmt) = conn.prepare(&format!("PRAGMA table_info({table_name})")) else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) else {
        return false;
    };
    for name in rows.flatten() {
        if name.eq_ignore_ascii_case(column_name) {
            return true;
        }
    }
    false
}

/// Read-only SHA-256 metadata sync from another ChronoVault catalog (e.g. PC workbench → LaCie archive).
/// Matches photos by exact file content hash even if renamed or placed in different folders.
/// Never modifies any image files on disk!
pub fn sync_from_catalog(
    conn: &Connection,
    local_vault_root: &Path,
    source_input: &str,
    dry_run: bool,
    read_only: bool,
) -> EngineResult<VaultSyncReport> {
    if !dry_run && read_only {
        return Err(IpcError::read_only(
            "Cannot apply vault sync on a read-only vault mount.",
        ));
    }

    let source_db_path = resolve_source_catalog_path(source_input)?;
    let local_db_path = catalog_path(local_vault_root);
    if let (Ok(sc), Ok(lc)) = (
        fs::canonicalize(&source_db_path),
        fs::canonicalize(&local_db_path),
    ) {
        if sc == lc {
            return Err(IpcError::invalid_rule(
                "Cannot sync a vault with itself. Choose a different vault folder or catalog.sqlite.",
            ));
        }
    }

    let src_conn =
        Connection::open_with_flags(&source_db_path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(
            |e| {
                IpcError::io_conflict(
                    format!(
                        "Could not open source catalog read-only ({e}). Close the other ChronoVault window if it is running."
                    ),
                    None,
                )
            },
        )?;

    if !table_exists(&src_conn, "photos") {
        return Err(IpcError::invalid_rule(
            "The selected SQLite file does not contain a ChronoVault 'photos' table.",
        ));
    }

    let has_flag = table_has_column(&src_conn, "photos", "flag");
    let has_rating = table_has_column(&src_conn, "photos", "rating");
    let has_color = table_has_column(&src_conn, "photos", "color_label");
    let has_updated = table_has_column(&src_conn, "photos", "updated_at");

    let sql = format!(
        "SELECT id, sha256, {flag_col}, {rating_col}, {color_col}, {upd_col}
         FROM photos
         WHERE status != 'missing'",
        flag_col = if has_flag { "flag" } else { "'unflagged'" },
        rating_col = if has_rating { "rating" } else { "0" },
        color_col = if has_color { "color_label" } else { "'none'" },
        upd_col = if has_updated { "COALESCE(updated_at, '')" } else { "''" },
    );

    let mut src_photos: Vec<SourcePhotoMeta> = Vec::new();
    {
        let mut stmt = src_conn.prepare(&sql)?;
        let rows = stmt.query_map([], |r| {
            let flag_s: String = r.get(2)?;
            let rating_i: i64 = r.get(3)?;
            let color_s: String = r.get(4)?;
            Ok(SourcePhotoMeta {
                id: r.get(0)?,
                sha256: r.get(1)?,
                flag: PhotoFlag::from_db(&flag_s),
                rating: rating_i.clamp(0, 5) as u8,
                color_label: ColorLabel::from_db(&color_s),
                updated_at: r.get(5)?,
            })
        })?;
        for row in rows {
            src_photos.push(row?);
        }
    }

    // Load source tags map: photo_id -> Vec<tag_name>
    let mut src_tags_map: HashMap<i64, Vec<String>> = HashMap::new();
    if table_exists(&src_conn, "tags") && table_exists(&src_conn, "photo_tags") {
        let mut stmt = src_conn.prepare(
            "SELECT pt.photo_id, t.name
             FROM photo_tags pt
             JOIN tags t ON t.id = pt.tag_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (pid, name) = row?;
            src_tags_map.entry(pid).or_default().push(name);
        }
    }

    // Load source collections map: photo_id -> Vec<collection_name>
    let mut src_cols_map: HashMap<i64, Vec<String>> = HashMap::new();
    if table_exists(&src_conn, "collections") && table_exists(&src_conn, "collection_photos") {
        let mut stmt = src_conn.prepare(
            "SELECT cp.photo_id, c.name
             FROM collection_photos cp
             JOIN collections c ON c.id = cp.collection_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (pid, name) = row?;
            src_cols_map.entry(pid).or_default().push(name);
        }
    }

    // Load local active photos & updated_at timestamps
    let local_photos: Vec<PhotoRecord> = load_all_photos(conn)?
        .into_iter()
        .filter(|p| p.status == PhotoStatus::Active)
        .collect();

    let mut local_updated_map: HashMap<i64, String> = HashMap::new();
    {
        let mut stmt = conn.prepare("SELECT id, COALESCE(updated_at, '') FROM photos")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, upd) = row?;
            local_updated_map.insert(id, upd);
        }
    }

    // Load local existing collection memberships: photo_id -> HashSet<lowercase_col_name>
    let mut local_cols_by_photo: HashMap<i64, HashSet<String>> = HashMap::new();
    if table_exists(conn, "collections") && table_exists(conn, "collection_photos") {
        let mut stmt = conn.prepare(
            "SELECT cp.photo_id, c.name
             FROM collection_photos cp
             JOIN collections c ON c.id = cp.collection_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (pid, name) = row?;
            local_cols_by_photo
                .entry(pid)
                .or_default()
                .insert(name.to_lowercase());
        }
    }

    let mut local_by_sha: HashMap<&str, Vec<&PhotoRecord>> = HashMap::new();
    for p in &local_photos {
        local_by_sha.entry(p.sha256.as_str()).or_default().push(p);
    }

    // Compute merge plan
    struct PlannedUpdate {
        photo_id: i64,
        file_name: String,
        added_tags: Vec<String>,
        new_rating: Option<u8>,
        new_flag: Option<PhotoFlag>,
        new_color: Option<ColorLabel>,
        added_collections: Vec<String>,
    }

    let source_total_photos = src_photos.len() as u64;
    let mut matched_local_ids: HashSet<i64> = HashSet::new();
    let mut unmatched_source_photos = 0u64;
    let mut tags_to_add = 0u64;
    let mut new_tag_names: BTreeSet<String> = BTreeSet::new();
    let mut ratings_updated = 0u64;
    let mut flags_updated = 0u64;
    let mut colors_updated = 0u64;
    let mut collections_to_add = 0u64;
    let mut new_collection_names: BTreeSet<String> = BTreeSet::new();
    let mut updates: Vec<PlannedUpdate> = Vec::new();

    for sp in &src_photos {
        let Some(targets) = local_by_sha.get(sp.sha256.as_str()) else {
            unmatched_source_photos += 1;
            continue;
        };

        let s_tags = src_tags_map.get(&sp.id);
        let s_cols = src_cols_map.get(&sp.id);

        for lp in targets {
            matched_local_ids.insert(lp.id);
            let local_tag_lower: HashSet<String> = lp.tags.iter().map(|t| t.to_lowercase()).collect();
            let mut added_tags = Vec::new();
            if let Some(list) = s_tags {
                for t in list {
                    if !local_tag_lower.contains(&t.to_lowercase()) {
                        added_tags.push(t.clone());
                        new_tag_names.insert(t.clone());
                        tags_to_add += 1;
                    }
                }
            }

            let local_upd = local_updated_map
                .get(&lp.id)
                .map(String::as_str)
                .unwrap_or("");
            let source_newer = sp.updated_at.as_str() > local_upd;

            let new_rating = if sp.rating > lp.rating {
                ratings_updated += 1;
                Some(sp.rating)
            } else {
                None
            };

            let new_flag = if (lp.flag == PhotoFlag::Unflagged && sp.flag != PhotoFlag::Unflagged)
                || (sp.flag != lp.flag && sp.flag != PhotoFlag::Unflagged && source_newer)
            {
                flags_updated += 1;
                Some(sp.flag)
            } else {
                None
            };

            let new_color = if (lp.color_label == ColorLabel::None
                && sp.color_label != ColorLabel::None)
                || (sp.color_label != lp.color_label
                    && sp.color_label != ColorLabel::None
                    && source_newer)
            {
                colors_updated += 1;
                Some(sp.color_label)
            } else {
                None
            };

            let local_col_set = local_cols_by_photo.get(&lp.id);
            let mut added_collections = Vec::new();
            if let Some(list) = s_cols {
                for cname in list {
                    let already = local_col_set
                        .map(|s| s.contains(&cname.to_lowercase()))
                        .unwrap_or(false);
                    if !already {
                        added_collections.push(cname.clone());
                        new_collection_names.insert(cname.clone());
                        collections_to_add += 1;
                    }
                }
            }

            if !added_tags.is_empty()
                || new_rating.is_some()
                || new_flag.is_some()
                || new_color.is_some()
                || !added_collections.is_empty()
            {
                updates.push(PlannedUpdate {
                    photo_id: lp.id,
                    file_name: lp.file_name.clone(),
                    added_tags,
                    new_rating,
                    new_flag,
                    new_color,
                    added_collections,
                });
            }
        }
    }

    if !dry_run && !updates.is_empty() {
        let tx = conn.unchecked_transaction()?;
        for u in &updates {
            for t in &u.added_tags {
                let tag_id = ensure_tag(&tx, t)?;
                tx.execute(
                    "INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, source) VALUES (?1, ?2, 'manual')",
                    params![u.photo_id, tag_id],
                )?;
            }
            if let Some(r) = u.new_rating {
                tx.execute(
                    "UPDATE photos SET rating = ?1, updated_at = datetime('now') WHERE id = ?2",
                    params![r as i64, u.photo_id],
                )?;
            }
            if let Some(f) = u.new_flag {
                tx.execute(
                    "UPDATE photos SET flag = ?1, updated_at = datetime('now') WHERE id = ?2",
                    params![f.as_str(), u.photo_id],
                )?;
            }
            if let Some(c) = u.new_color {
                tx.execute(
                    "UPDATE photos SET color_label = ?1, updated_at = datetime('now') WHERE id = ?2",
                    params![c.as_str(), u.photo_id],
                )?;
            }
            for cname in &u.added_collections {
                let col_id: i64 = match tx
                    .query_row(
                        "SELECT id FROM collections WHERE name = ?1 COLLATE NOCASE",
                        params![cname],
                        |r| r.get(0),
                    )
                    .optional()?
                {
                    Some(id) => id,
                    None => {
                        tx.execute("INSERT INTO collections (name) VALUES (?1)", params![cname])?;
                        tx.last_insert_rowid()
                    }
                };
                tx.execute(
                    "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?1, ?2)",
                    params![col_id, u.photo_id],
                )?;
            }
        }
        tx.commit()?;
        rebuild_fts_index(conn)?;
    }

    let sample_matches: Vec<SyncSampleItem> = updates
        .into_iter()
        .take(15)
        .map(|u| SyncSampleItem {
            photo_id: u.photo_id,
            file_name: u.file_name,
            added_tags: u.added_tags,
            new_rating: u.new_rating,
            new_flag: u.new_flag,
            new_color: u.new_color,
            added_collections: u.added_collections,
        })
        .collect();

    Ok(VaultSyncReport {
        source_catalog_path: source_db_path.to_string_lossy().into_owned(),
        dry_run,
        source_total_photos,
        matched_photos: matched_local_ids.len() as u64,
        unmatched_source_photos,
        tags_to_add,
        new_tag_names: new_tag_names.into_iter().collect(),
        ratings_updated,
        flags_updated,
        colors_updated,
        collections_to_add,
        new_collection_names: new_collection_names.into_iter().collect(),
        sample_matches,
    })
}
