use std::collections::HashSet;
use std::fs;
use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};

use crate::db::update_fts_for_ids;
use crate::error::{EngineResult, IpcError};
use crate::links::{load_links, resolve_photo_abs_path};
use crate::models::{ScanWarning, TagInfo, TagUpdateResult};

const DEFAULT_PALETTE: &[&str] = &[
    "#4F8EF7", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#06B6D4",
    "#EC4899", "#84CC16", "#F97316", "#14B8A6", "#6366F1", "#EAB308",
    "#D946EF", "#22C55E", "#FB7185", "#0EA5E9", "#A855F7", "#FACC15",
    "#2DD4BF", "#F43F5E", "#38BDF8", "#C084FC", "#4ADE80", "#FB923C",
];

fn hsl_to_hex(hue_deg: f64, sat: f64, light: f64) -> String {
    let h = ((hue_deg % 360.0) + 360.0) % 360.0;
    let c = (1.0 - (2.0 * light - 1.0).abs()) * sat;
    let x = c * (1.0 - (((h / 60.0) % 2.0) - 1.0).abs());
    let m = light - c / 2.0;
    let (r1, g1, b1) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };
    let r = ((r1 + m) * 255.0).round().clamp(0.0, 255.0) as u8;
    let g = ((g1 + m) * 255.0).round().clamp(0.0, 255.0) as u8;
    let b = ((b1 + m) * 255.0).round().clamp(0.0, 255.0) as u8;
    format!("#{r:02X}{g:02X}{b:02X}")
}

fn pick_unique_tag_color(used_lower: &HashSet<String>, seed_count: usize) -> String {
    for &hex in DEFAULT_PALETTE {
        if !used_lower.contains(&hex.to_ascii_lowercase()) {
            return hex.to_string();
        }
    }
    // Past 24 tags: step around the color wheel via the golden angle (137.508°) so adjacent tags stay visually distinct
    let mut step = seed_count;
    for _ in 0..512 {
        let hue = (step as f64 * 137.508) % 360.0;
        let light = 0.50 + ((step % 3) as f64) * 0.06;
        let candidate = hsl_to_hex(hue, 0.72, light);
        if !used_lower.contains(&candidate.to_ascii_lowercase()) {
            return candidate;
        }
        step += 1;
    }
    hsl_to_hex((seed_count as f64 * 137.508) % 360.0, 0.72, 0.56)
}

pub fn ensure_tag(conn: &Connection, tag_name: &str) -> EngineResult<i64> {
    let trimmed = tag_name.trim();
    if trimmed.is_empty() {
        return Err(IpcError::invalid_rule("Tag name cannot be empty"));
    }
    if let Some(id) = conn
        .query_row(
            "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
            params![trimmed],
            |row| row.get::<_, i64>(0),
        )
        .optional()?
    {
        return Ok(id);
    }

    let used_colors: HashSet<String> = {
        let mut stmt = conn.prepare("SELECT color_hex FROM tags")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.flatten().map(|s| s.to_ascii_lowercase()).collect()
    };
    let count = used_colors.len();
    let color = pick_unique_tag_color(&used_colors, count);
    let shortcut = if count < 9 {
        Some((count + 1).to_string())
    } else {
        None
    };

    conn.execute(
        "INSERT INTO tags (name, color_hex, shortcut_key) VALUES (?1, ?2, ?3)",
        params![trimmed, color, shortcut],
    )?;
    Ok(conn.last_insert_rowid())
}

fn load_tag_info(conn: &Connection, tag_id: i64) -> EngineResult<TagInfo> {
    let info = conn
        .query_row(
            "SELECT t.id, t.name, t.parent_id, t.color_hex, t.shortcut_key, COUNT(pt.photo_id) AS cnt
             FROM tags t
             LEFT JOIN photo_tags pt ON pt.tag_id = t.id
             WHERE t.id = ?1
             GROUP BY t.id",
            params![tag_id],
            |row| {
                Ok(TagInfo {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    parent_id: row.get(2)?,
                    color_hex: row.get(3)?,
                    shortcut_key: row.get(4)?,
                    count: row.get::<_, i64>(5)? as u64,
                })
            },
        )
        .optional()?
        .ok_or_else(|| IpcError::invalid_rule(format!("Tag #{tag_id} not found.")))?;
    Ok(info)
}

pub fn create_tag(conn: &Connection, name: &str, read_only: bool) -> EngineResult<TagInfo> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot create tags on a read-only vault mount.",
        ));
    }
    let id = ensure_tag(conn, name)?;
    load_tag_info(conn, id)
}

pub fn rename_tag(
    conn: &Connection,
    tag_id: i64,
    new_name: &str,
    read_only: bool,
) -> EngineResult<TagInfo> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot rename tags on a read-only vault mount.",
        ));
    }
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err(IpcError::invalid_rule("Tag name cannot be empty."));
    }
    if let Some(other_id) = conn
        .query_row(
            "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
            params![trimmed],
            |r| r.get::<_, i64>(0),
        )
        .optional()?
    {
        if other_id != tag_id {
            return Err(IpcError::invalid_rule(
                "A tag with that name already exists. Use Merge Tags instead.",
            ));
        }
    }
    let affected_ids: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT photo_id FROM photo_tags WHERE tag_id = ?1")?;
        let rows = stmt.query_map(params![tag_id], |r| r.get::<_, i64>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    let updated = conn.execute(
        "UPDATE tags SET name = ?1 WHERE id = ?2",
        params![trimmed, tag_id],
    )?;
    if updated == 0 {
        return Err(IpcError::invalid_rule(format!("Tag #{tag_id} not found.")));
    }
    update_fts_for_ids(conn, &affected_ids)?;
    load_tag_info(conn, tag_id)
}

pub fn merge_tags(
    conn: &Connection,
    source_tag_id: i64,
    target_tag_id: i64,
    read_only: bool,
) -> EngineResult<TagInfo> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot merge tags on a read-only vault mount.",
        ));
    }
    if source_tag_id == target_tag_id {
        return Err(IpcError::invalid_rule(
            "Cannot merge a tag into itself.",
        ));
    }
    // Verify both tags exist before mutating
    let _ = load_tag_info(conn, source_tag_id)?;
    let _ = load_tag_info(conn, target_tag_id)?;

    let affected_ids: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT photo_id FROM photo_tags WHERE tag_id = ?1")?;
        let rows = stmt.query_map(params![source_tag_id], |r| r.get::<_, i64>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, source)
         SELECT photo_id, ?1, source FROM photo_tags WHERE tag_id = ?2",
        params![target_tag_id, source_tag_id],
    )?;
    tx.execute("DELETE FROM tags WHERE id = ?1", params![source_tag_id])?;
    tx.commit()?;
    update_fts_for_ids(conn, &affected_ids)?;
    load_tag_info(conn, target_tag_id)
}

pub fn delete_tag(conn: &Connection, tag_id: i64, read_only: bool) -> EngineResult<()> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot delete tags on a read-only vault mount.",
        ));
    }
    let affected_ids: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT photo_id FROM photo_tags WHERE tag_id = ?1")?;
        let rows = stmt.query_map(params![tag_id], |r| r.get::<_, i64>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    conn.execute("DELETE FROM tags WHERE id = ?1", params![tag_id])?;
    update_fts_for_ids(conn, &affected_ids)?;
    Ok(())
}

fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn write_xmp_sidecar(abs_photo_path: &Path, tags: &[String]) -> EngineResult<()> {
    let xmp_path = abs_photo_path.with_extension("xmp");
    let items: String = tags
        .iter()
        .map(|t| format!("     <rdf:li>{}</rdf:li>\n", xml_escape(t)))
        .collect();
    let content = format!(
        "<?xpacket begin=\"\u{feff}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n\
<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">\n\
 <rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">\n\
  <rdf:Description xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n\
   <dc:subject>\n\
    <rdf:Bag>\n\
{items}\
    </rdf:Bag>\n\
   </dc:subject>\n\
  </rdf:Description>\n\
 </rdf:RDF>\n\
</x:xmpmeta>\n\
<?xpacket end=\"w\"?>\n"
    );
    fs::write(xmp_path, content)?;
    Ok(())
}

pub fn set_photo_tags(
    conn: &Connection,
    vault_root: &Path,
    photo_ids: &[i64],
    add_tags: &[String],
    remove_tags: &[String],
    source: &str,
    sync_xmp: bool,
    read_only: bool,
) -> EngineResult<TagUpdateResult> {
    if read_only {
        return Err(IpcError::read_only(
            "Cannot modify tags on a read-only vault mount.",
        ));
    }

    let mut add_ids = Vec::new();
    for name in add_tags {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            add_ids.push(ensure_tag(conn, trimmed)?);
        }
    }

    let mut remove_ids = Vec::new();
    for name in remove_tags {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(id) = conn
            .query_row(
                "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
                params![trimmed],
                |row| row.get::<_, i64>(0),
            )
            .optional()?
        {
            remove_ids.push(id);
        }
    }

    let mut added_links = 0u64;
    let mut removed_links = 0u64;
    let mut xmp_written = 0u64;
    let mut warnings = Vec::new();

    {
        let tx = conn.unchecked_transaction()?;
        {
            let mut ins_stmt = tx.prepare_cached(
                "INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, source) VALUES (?1, ?2, ?3)",
            )?;
            let mut del_stmt = tx.prepare_cached(
                "DELETE FROM photo_tags WHERE photo_id = ?1 AND tag_id = ?2",
            )?;
            for &photo_id in photo_ids {
                for &tag_id in &add_ids {
                    let changed = ins_stmt.execute(params![photo_id, tag_id, source])?;
                    added_links += changed as u64;
                }
                for &tag_id in &remove_ids {
                    let changed = del_stmt.execute(params![photo_id, tag_id])?;
                    removed_links += changed as u64;
                }
            }
        }
        tx.commit()?;
    }

    if sync_xmp {
        let links = load_links(vault_root);
        for &photo_id in photo_ids {
            let rel_path: Option<String> = conn
                .query_row(
                    "SELECT rel_path FROM photos WHERE id = ?1",
                    params![photo_id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(rel) = rel_path {
                let mut stmt = conn.prepare_cached(
                    "SELECT t.name FROM photo_tags pt JOIN tags t ON t.id = pt.tag_id
                     WHERE pt.photo_id = ?1 ORDER BY t.name COLLATE NOCASE ASC",
                )?;
                let tags: Vec<String> = stmt
                    .query_map(params![photo_id], |r| r.get(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                drop(stmt);

                match resolve_photo_abs_path(vault_root, &links, &rel)
                    .and_then(|abs| write_xmp_sidecar(&abs, &tags))
                {
                    Ok(()) => xmp_written += 1,
                    Err(err) => warnings.push(ScanWarning {
                        rel_path: rel,
                        reason: format!("XMP sidecar write skipped: {}", err.message),
                    }),
                }
            }
        }
    }

    update_fts_for_ids(conn, photo_ids)?;

    Ok(TagUpdateResult {
        updated_photos: photo_ids.len() as u64,
        added_links,
        removed_links,
        xmp_written,
        warnings,
    })
}
