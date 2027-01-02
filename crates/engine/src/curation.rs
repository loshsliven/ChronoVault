use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{EngineResult, IpcError};
use crate::models::{CollectionInfo, ColorLabel, CurationUpdateResult, MonthBucket, PhotoFlag};

pub fn set_photo_curation(
    conn: &Connection,
    photo_ids: &[i64],
    flag: Option<PhotoFlag>,
    rating: Option<u8>,
    color_label: Option<ColorLabel>,
    read_only: bool,
) -> EngineResult<CurationUpdateResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot update flags, ratings, or color labels on a read-only vault mount.",
        ));
    }
    if let Some(r) = rating {
        if r > 5 {
            return Err(IpcError::invalid_rule("Rating must be between 0 and 5."));
        }
    }

    let mut updated = 0u64;
    let tx = conn.unchecked_transaction()?;
    {
        let mut flag_stmt = flag
            .map(|_| tx.prepare_cached("UPDATE photos SET flag = ?1, updated_at = datetime('now') WHERE id = ?2"))
            .transpose()?;
        let mut rating_stmt = rating
            .map(|_| tx.prepare_cached("UPDATE photos SET rating = ?1, updated_at = datetime('now') WHERE id = ?2"))
            .transpose()?;
        let mut color_stmt = color_label
            .map(|_| tx.prepare_cached("UPDATE photos SET color_label = ?1, updated_at = datetime('now') WHERE id = ?2"))
            .transpose()?;

        for &id in photo_ids {
            let mut touched = false;
            if let (Some(f), Some(stmt)) = (flag, flag_stmt.as_mut()) {
                stmt.execute(params![f.as_str(), id])?;
                touched = true;
            }
            if let (Some(r), Some(stmt)) = (rating, rating_stmt.as_mut()) {
                stmt.execute(params![r as i64, id])?;
                touched = true;
            }
            if let (Some(c), Some(stmt)) = (color_label, color_stmt.as_mut()) {
                stmt.execute(params![c.as_str(), id])?;
                touched = true;
            }
            if touched {
                updated += 1;
            }
        }
    }
    tx.commit()?;

    Ok(CurationUpdateResult {
        updated_photos: updated,
    })
}

pub fn list_collections(conn: &Connection) -> EngineResult<Vec<CollectionInfo>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, COUNT(cp.photo_id) AS cnt
         FROM collections c
         LEFT JOIN collection_photos cp ON cp.collection_id = c.id
         GROUP BY c.id
         ORDER BY c.name COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(CollectionInfo {
            id: row.get(0)?,
            name: row.get(1)?,
            count: row.get::<_, i64>(2)? as u64,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn create_collection(
    conn: &Connection,
    name: &str,
    read_only: bool,
) -> EngineResult<CollectionInfo> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot create collections on a read-only vault mount.",
        ));
    }
    let clean = name.trim();
    if clean.is_empty() {
        return Err(IpcError::invalid_rule("Collection name cannot be empty."));
    }
    if let Some((id, existing_name)) = conn
        .query_row(
            "SELECT id, name FROM collections WHERE name = ?1 COLLATE NOCASE",
            params![clean],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?
    {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM collection_photos WHERE collection_id = ?1",
            params![id],
            |r| r.get(0),
        )?;
        return Ok(CollectionInfo {
            id,
            name: existing_name,
            count: count as u64,
        });
    }
    conn.execute("INSERT INTO collections (name) VALUES (?1)", params![clean])?;
    Ok(CollectionInfo {
        id: conn.last_insert_rowid(),
        name: clean.to_string(),
        count: 0,
    })
}

pub fn delete_collection(
    conn: &Connection,
    collection_id: i64,
    read_only: bool,
) -> EngineResult<()> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot delete collections on a read-only vault mount.",
        ));
    }
    conn.execute(
        "DELETE FROM collections WHERE id = ?1",
        params![collection_id],
    )?;
    Ok(())
}

pub fn set_collection_photos(
    conn: &Connection,
    collection_id: i64,
    photo_ids: &[i64],
    add: bool,
    read_only: bool,
) -> EngineResult<u64> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot modify collections on a read-only vault mount.",
        ));
    }
    let mut changed = 0u64;
    for &pid in photo_ids {
        let c = if add {
            conn.execute(
                "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?1, ?2)",
                params![collection_id, pid],
            )?
        } else {
            conn.execute(
                "DELETE FROM collection_photos WHERE collection_id = ?1 AND photo_id = ?2",
                params![collection_id, pid],
            )?
        };
        changed += c as u64;
    }
    Ok(changed)
}

pub fn list_years(conn: &Connection) -> EngineResult<Vec<i32>> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT CAST(substr(taken_at, 1, 4) AS INTEGER) AS yr
         FROM photos
         WHERE taken_at IS NOT NULL AND length(taken_at) >= 4
         ORDER BY yr DESC",
    )?;
    let rows = stmt.query_map([], |r| r.get::<_, i32>(0))?;
    let mut out = Vec::new();
    for r in rows {
        if let Ok(yr) = r {
            if (1970..=2100).contains(&yr) {
                out.push(yr);
            }
        }
    }
    Ok(out)
}

pub fn list_months(conn: &Connection) -> EngineResult<Vec<MonthBucket>> {
    let mut stmt = conn.prepare(
        "SELECT substr(taken_at, 1, 7) AS ym,
                COUNT(*) AS cnt,
                COALESCE(SUM(size_bytes), 0) AS total_bytes,
                COALESCE(SUM(CASE WHEN flag = 'reject' THEN 1 ELSE 0 END), 0) AS rej_cnt,
                COALESCE(SUM(CASE WHEN rating > 0 THEN 1 ELSE 0 END), 0) AS fav_cnt
         FROM photos
         WHERE status = 'active' AND taken_at IS NOT NULL AND length(taken_at) >= 7
         GROUP BY ym
         ORDER BY ym DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(MonthBucket {
            month: r.get(0)?,
            count: r.get::<_, i64>(1)?.max(0) as u64,
            total_bytes: r.get::<_, i64>(2)?.max(0) as u64,
            rejected_count: r.get::<_, i64>(3)?.max(0) as u64,
            favorite_count: r.get::<_, i64>(4)?.max(0) as u64,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        if let Ok(bucket) = r {
            let b = bucket.month.as_bytes();
            if b.len() == 7
                && b[4] == b'-'
                && b[0..4].iter().all(|c| c.is_ascii_digit())
                && b[5..7].iter().all(|c| c.is_ascii_digit())
            {
                out.push(bucket);
            }
        }
    }
    Ok(out)
}
