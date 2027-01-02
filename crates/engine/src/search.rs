use std::collections::{BTreeMap, HashMap};

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection};

use crate::error::EngineResult;
use crate::models::{
    AutoCategory, ColorLabel, FolderNode, LinkedFolder, Page, PhotoFlag, PhotoRecord, PhotoStatus,
    SearchFacets, SearchQuery, SortOrder, TagFacetCount, TagInfo, TagMatchMode,
};
use crate::paths::parent_rel_folder;

fn load_tags_by_photo(conn: &Connection) -> EngineResult<HashMap<i64, Vec<String>>> {
    let mut stmt = conn.prepare(
        "SELECT pt.photo_id, t.name
         FROM photo_tags pt
         JOIN tags t ON t.id = pt.tag_id
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let mut map: HashMap<i64, Vec<String>> = HashMap::new();
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    for r in rows {
        let (pid, name) = r?;
        map.entry(pid).or_default().push(name);
    }
    Ok(map)
}

fn load_tags_for_photo_ids(
    conn: &Connection,
    ids: &[i64],
) -> EngineResult<HashMap<i64, Vec<String>>> {
    let mut map: HashMap<i64, Vec<String>> = HashMap::new();
    if ids.is_empty() {
        return Ok(map);
    }
    // Chunk IN (...) safely below SQLite's variable limit (999)
    for chunk in ids.chunks(500) {
        let placeholders = std::iter::repeat("?")
            .take(chunk.len())
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "SELECT pt.photo_id, t.name
             FROM photo_tags pt
             JOIN tags t ON t.id = pt.tag_id
             WHERE pt.photo_id IN ({placeholders})
             ORDER BY t.name COLLATE NOCASE ASC"
        );
        let params: Vec<Value> = chunk.iter().copied().map(Value::Integer).collect();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(params), |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?;
        for r in rows {
            let (pid, name) = r?;
            map.entry(pid).or_default().push(name);
        }
    }
    Ok(map)
}

fn load_collections_by_photo(conn: &Connection) -> EngineResult<HashMap<i64, Vec<i64>>> {
    let mut stmt = conn.prepare(
        "SELECT photo_id, collection_id
         FROM collection_photos
         ORDER BY collection_id ASC",
    )?;
    let mut map: HashMap<i64, Vec<i64>> = HashMap::new();
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
    })?;
    for r in rows {
        let (pid, cid) = r?;
        map.entry(pid).or_default().push(cid);
    }
    Ok(map)
}

fn load_collections_for_photo_ids(
    conn: &Connection,
    ids: &[i64],
) -> EngineResult<HashMap<i64, Vec<i64>>> {
    let mut map: HashMap<i64, Vec<i64>> = HashMap::new();
    if ids.is_empty() {
        return Ok(map);
    }
    for chunk in ids.chunks(500) {
        let placeholders = std::iter::repeat("?")
            .take(chunk.len())
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "SELECT photo_id, collection_id
             FROM collection_photos
             WHERE photo_id IN ({placeholders})
             ORDER BY collection_id ASC"
        );
        let params: Vec<Value> = chunk.iter().copied().map(Value::Integer).collect();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(params), |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (pid, cid) = r?;
            map.entry(pid).or_default().push(cid);
        }
    }
    Ok(map)
}

pub fn load_all_photos(conn: &Connection) -> EngineResult<Vec<PhotoRecord>> {
    let tag_map = load_tags_by_photo(conn)?;
    let col_map = load_collections_by_photo(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, sha256, phash, rel_path, file_name, ext, size_bytes, taken_at, width, height, status,
                flag, rating, color_label, auto_category, is_blurry, is_dark, sharpness, brightness
         FROM photos
         ORDER BY rel_path COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let id: i64 = row.get(0)?;
        let status_str: String = row.get(10)?;
        let flag_str: String = row.get(11)?;
        let rating: i64 = row.get(12)?;
        let color_str: String = row.get(13)?;
        let cat_str: String = row.get(14)?;
        let is_blurry: i64 = row.get(15)?;
        let is_dark: i64 = row.get(16)?;
        Ok(PhotoRecord {
            id,
            sha256: row.get(1)?,
            phash: row.get(2)?,
            rel_path: row.get(3)?,
            file_name: row.get(4)?,
            ext: row.get(5)?,
            size_bytes: row.get::<_, i64>(6)? as u64,
            taken_at: row.get(7)?,
            width: row.get::<_, Option<i64>>(8)?.map(|v| v as u32),
            height: row.get::<_, Option<i64>>(9)?.map(|v| v as u32),
            status: PhotoStatus::from_db(&status_str),
            flag: PhotoFlag::from_db(&flag_str),
            rating: rating.clamp(0, 5) as u8,
            color_label: ColorLabel::from_db(&color_str),
            auto_category: AutoCategory::from_db(&cat_str),
            is_blurry: is_blurry != 0,
            is_dark: is_dark != 0,
            sharpness: row.get(17)?,
            brightness: row.get(18)?,
            tags: tag_map.get(&id).cloned().unwrap_or_default(),
            collection_ids: col_map.get(&id).cloned().unwrap_or_default(),
        })
    })?;
    let out = rows.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

#[derive(Default)]
struct ParsedInlineQuery {
    include_tags: Vec<String>,
    exclude_tags: Vec<String>,
    include_folders: Vec<String>,
    exclude_folders: Vec<String>,
    include_types: Vec<AutoCategory>,
    favorite_only: bool,
    free_terms: Vec<String>,
}

fn parse_type_token(raw_lower: &str) -> Option<AutoCategory> {
    match raw_lower {
        "photo" | "photos" | "camera" | "img" | "image" | "images" => Some(AutoCategory::Photo),
        "video" | "videos" | "vid" | "vids" | "movie" | "clip" => Some(AutoCategory::Video),
        "screenshot" | "screenshots" | "screen" | "screens" => Some(AutoCategory::Screenshot),
        "chat" | "whatsapp" | "telegram" | "viber" | "messaging" | "message" => {
            Some(AutoCategory::Messaging)
        }
        "doc" | "docs" | "document" | "documents" | "scan" | "scans" => {
            Some(AutoCategory::Document)
        }
        _ => None,
    }
}

fn parse_inline_query(raw: &str) -> ParsedInlineQuery {
    let mut parsed = ParsedInlineQuery::default();
    for token in raw.split_whitespace() {
        let lower = token.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("-tag:") {
            let val = &token[5..];
            if !rest.is_empty() {
                parsed.exclude_tags.push(val.to_string());
            }
        } else if let Some(rest) = lower.strip_prefix("tag:") {
            let val = &token[4..];
            if !rest.is_empty() {
                parsed.include_tags.push(val.to_string());
            }
        } else if let Some(rest) = lower.strip_prefix("-folder:") {
            let val = &token[8..];
            if !rest.is_empty() {
                parsed.exclude_folders.push(val.to_string());
            }
        } else if let Some(rest) = lower.strip_prefix("folder:") {
            let val = &token[7..];
            if !rest.is_empty() {
                parsed.include_folders.push(val.to_string());
            }
        } else if let Some(rest) = lower.strip_prefix("type:") {
            for part in rest.split(',') {
                if let Some(cat) = parse_type_token(part.trim()) {
                    if !parsed.include_types.contains(&cat) {
                        parsed.include_types.push(cat);
                    }
                }
            }
        } else if matches!(
            lower.as_str(),
            "is:fav" | "is:favorite" | "is:favourite" | "fav:true" | "fav:1"
        ) {
            parsed.favorite_only = true;
        } else {
            parsed.free_terms.push(token.to_string());
        }
    }
    parsed
}

fn build_fts_expr(terms: &[String]) -> Option<String> {
    let tokens: Vec<String> = terms
        .iter()
        .filter_map(|t| {
            let clean: String = t
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            if clean.is_empty() {
                None
            } else {
                Some(format!("\"{clean}\"*"))
            }
        })
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" "))
    }
}

/// Shared indexed SQL WHERE builder used by `search_photos`, `get_search_facets`,
/// and `export_filtered_photos` so counts and results stay 100% consistent.
pub(crate) fn build_search_where(
    conn: &Connection,
    query: &SearchQuery,
    include_date_bounds: bool,
) -> (String, Vec<Value>) {
    let inline = query
        .text
        .as_deref()
        .map(parse_inline_query)
        .unwrap_or_default();

    let mut include_tags: Vec<String> = query
        .include_tags
        .iter()
        .chain(inline.include_tags.iter())
        .map(|s| s.to_ascii_lowercase())
        .collect();
    include_tags.sort();
    include_tags.dedup();

    let mut exclude_tags: Vec<String> = query
        .exclude_tags
        .iter()
        .chain(inline.exclude_tags.iter())
        .map(|s| s.to_ascii_lowercase())
        .collect();
    exclude_tags.sort();
    exclude_tags.dedup();

    let mut effective_categories: Vec<AutoCategory> = query.auto_categories.clone();
    for cat in &inline.include_types {
        if !effective_categories.contains(cat) {
            effective_categories.push(*cat);
        }
    }

    let mut clauses: Vec<String> = Vec::new();
    let mut sql_params: Vec<Value> = Vec::new();

    if let Some(status) = query.status {
        clauses.push("p.status = ?".to_string());
        sql_params.push(Value::Text(status.as_str().to_string()));
    }
    if query.untagged_only {
        clauses.push("NOT EXISTS (SELECT 1 FROM photo_tags pt WHERE pt.photo_id = p.id)".to_string());
    }
    if let Some(flag) = query.flag {
        clauses.push("p.flag = ?".to_string());
        sql_params.push(Value::Text(flag.as_str().to_string()));
    }
    if query.favorite_only || inline.favorite_only {
        clauses.push("p.rating > 0".to_string());
    }
    if let Some(min_r) = query.min_rating {
        clauses.push("p.rating >= ?".to_string());
        sql_params.push(Value::Integer(min_r as i64));
    }
    if !query.color_labels.is_empty() {
        let ph = std::iter::repeat("?")
            .take(query.color_labels.len())
            .collect::<Vec<_>>()
            .join(",");
        clauses.push(format!("p.color_label IN ({ph})"));
        for c in &query.color_labels {
            sql_params.push(Value::Text(c.as_str().to_string()));
        }
    }
    if include_date_bounds {
        if let Some(yr) = query.year {
            clauses.push("(p.taken_at >= ? AND p.taken_at < ?)".to_string());
            sql_params.push(Value::Text(format!("{yr:04}")));
            sql_params.push(Value::Text(format!("{:04}", yr + 1)));
        }
        if let Some(ref df) = query.date_from {
            let trimmed = df.trim();
            if !trimmed.is_empty() {
                clauses.push("p.taken_at >= ?".to_string());
                sql_params.push(Value::Text(trimmed.to_string()));
            }
        }
        if let Some(ref dt) = query.date_to {
            let trimmed = dt.trim();
            if !trimmed.is_empty() {
                // ISO YYYY-MM-DD~ sorts after any timestamp on YYYY-MM-DD while keeping index range scan active
                clauses.push("(p.taken_at IS NOT NULL AND p.taken_at <= ?)".to_string());
                sql_params.push(Value::Text(format!("{trimmed}~")));
            }
        }
    }
    if let Some(cid) = query.collection_id {
        clauses.push(
            "EXISTS (SELECT 1 FROM collection_photos cp WHERE cp.collection_id = ? AND cp.photo_id = p.id)"
                .to_string(),
        );
        sql_params.push(Value::Integer(cid));
    }
    if let Some(cat) = query.auto_category {
        clauses.push("p.auto_category = ?".to_string());
        sql_params.push(Value::Text(cat.as_str().to_string()));
    }
    if !effective_categories.is_empty() {
        let ph = std::iter::repeat("?")
            .take(effective_categories.len())
            .collect::<Vec<_>>()
            .join(",");
        clauses.push(format!("p.auto_category IN ({ph})"));
        for c in &effective_categories {
            sql_params.push(Value::Text(c.as_str().to_string()));
        }
    }
    if query.blurry_or_dark_only {
        clauses.push("(p.is_blurry != 0 OR p.is_dark != 0)".to_string());
    }
    if let Some(min_bytes) = query.min_size_bytes {
        if min_bytes > 0 {
            clauses.push("p.size_bytes >= ?".to_string());
            sql_params.push(Value::Integer(min_bytes as i64));
        }
    }
    if let Some(ref orient) = query.orientation {
        match orient.as_str() {
            "landscape" => clauses.push(
                "(p.width IS NOT NULL AND p.height IS NOT NULL AND p.height > 0 AND (CAST(p.width AS REAL) / p.height) > 1.05 AND (CAST(p.width AS REAL) / p.height) < 2.1)".to_string(),
            ),
            "portrait" => clauses.push(
                "(p.width IS NOT NULL AND p.height IS NOT NULL AND p.height > 0 AND (CAST(p.width AS REAL) / p.height) < 0.95)".to_string(),
            ),
            "square" => clauses.push(
                "(p.width IS NOT NULL AND p.height IS NOT NULL AND p.height > 0 AND (CAST(p.width AS REAL) / p.height) BETWEEN 0.95 AND 1.05)".to_string(),
            ),
            "panorama" => clauses.push(
                "(p.width IS NOT NULL AND p.height IS NOT NULL AND p.height > 0 AND (CAST(p.width AS REAL) / p.height) >= 2.1)".to_string(),
            ),
            _ => {}
        }
    }

    if let Some(raw_prefix) = query.folder_prefix.as_deref() {
        let prefix = raw_prefix.trim_matches('/').to_ascii_lowercase();
        if !prefix.is_empty() {
            clauses.push("(lower(p.rel_path) = ? OR lower(p.rel_path) LIKE ? || '/%')".to_string());
            sql_params.push(Value::Text(prefix.clone()));
            sql_params.push(Value::Text(prefix));
        }
    }
    for f in &inline.include_folders {
        clauses.push("lower(p.rel_path) LIKE '%' || ? || '%'".to_string());
        sql_params.push(Value::Text(f.to_ascii_lowercase()));
    }
    for f in &inline.exclude_folders {
        clauses.push("lower(p.rel_path) NOT LIKE '%' || ? || '%'".to_string());
        sql_params.push(Value::Text(f.to_ascii_lowercase()));
    }

    // Indexed multi-tag filtering (AND / OR / NOT)
    if !include_tags.is_empty() {
        match query.include_tags_mode {
            TagMatchMode::And => {
                for t in &include_tags {
                    clauses.push(
                        "EXISTS (SELECT 1 FROM photo_tags pt JOIN tags tg ON tg.id = pt.tag_id WHERE pt.photo_id = p.id AND tg.name = ? COLLATE NOCASE)".to_string(),
                    );
                    sql_params.push(Value::Text(t.clone()));
                }
            }
            TagMatchMode::Or => {
                let ph = std::iter::repeat("?")
                    .take(include_tags.len())
                    .collect::<Vec<_>>()
                    .join(",");
                clauses.push(format!(
                    "EXISTS (SELECT 1 FROM photo_tags pt JOIN tags tg ON tg.id = pt.tag_id WHERE pt.photo_id = p.id AND tg.name COLLATE NOCASE IN ({ph}))"
                ));
                for t in &include_tags {
                    sql_params.push(Value::Text(t.clone()));
                }
            }
        }
    }
    if !exclude_tags.is_empty() {
        let ph = std::iter::repeat("?")
            .take(exclude_tags.len())
            .collect::<Vec<_>>()
            .join(",");
        clauses.push(format!(
            "NOT EXISTS (SELECT 1 FROM photo_tags pt JOIN tags tg ON tg.id = pt.tag_id WHERE pt.photo_id = p.id AND tg.name COLLATE NOCASE IN ({ph}))"
        ));
        for t in &exclude_tags {
            sql_params.push(Value::Text(t.clone()));
        }
    }

    // Free text terms: FTS5 prefix match OR substring fallback for dotted/punctuated names
    if !inline.free_terms.is_empty() {
        let mut like_parts = Vec::new();
        let mut like_vals = Vec::new();
        for term in &inline.free_terms {
            like_parts.push("lower(p.rel_path || ' ' || p.file_name) LIKE '%' || ? || '%'".to_string());
            like_vals.push(Value::Text(term.to_ascii_lowercase()));
        }
        let like_clause = like_parts.join(" AND ");
        if let Some(fts_expr) = build_fts_expr(&inline.free_terms) {
            let fts_ok = conn
                .prepare("SELECT rowid FROM photo_search WHERE photo_search MATCH ?1 LIMIT 1")
                .and_then(|mut st| st.query_map(params![fts_expr], |r| r.get::<_, i64>(0)).map(|_| ()))
                .is_ok();
            if fts_ok {
                clauses.push(format!(
                    "(p.id IN (SELECT rowid FROM photo_search WHERE photo_search MATCH ?) OR ({like_clause}))"
                ));
                sql_params.push(Value::Text(fts_expr));
                sql_params.extend(like_vals);
            } else {
                clauses.push(format!("({like_clause})"));
                sql_params.extend(like_vals);
            }
        } else {
            clauses.push(format!("({like_clause})"));
            sql_params.extend(like_vals);
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    (where_sql, sql_params)
}

/// High-speed indexed SQL search (pushes filters, multi-tag AND/OR/NOT, Favorites,
/// date ranges, media types, sorting & keyset/offset pagination directly into SQLite).
pub fn search_photos(conn: &Connection, query: &SearchQuery) -> EngineResult<Page<PhotoRecord>> {
    let (where_sql, sql_params) = build_search_where(conn, query, true);

    let count_sql = format!("SELECT COUNT(*) FROM photos p {where_sql}");
    let total: u64 = conn
        .query_row(&count_sql, params_from_iter(sql_params.clone()), |r| {
            r.get::<_, i64>(0)
        })?
        .max(0) as u64;

    let sort_order = query.sort_by.unwrap_or_default();
    let order_sql = match sort_order {
        SortOrder::DateDesc => "COALESCE(p.taken_at, '') DESC, p.id DESC",
        SortOrder::DateAsc => "COALESCE(p.taken_at, '') ASC, p.id ASC",
        SortOrder::NameAsc => "lower(p.file_name) ASC",
        SortOrder::NameDesc => "lower(p.file_name) DESC",
        SortOrder::RatingDesc => "(CASE WHEN p.rating > 0 THEN 1 ELSE 0 END) DESC, p.rating DESC, COALESCE(p.taken_at, '') DESC",
        SortOrder::SizeDesc => "p.size_bytes DESC",
    };

    let mut data_where = where_sql;
    let mut data_params = sql_params;
    let use_keyset = sort_order == SortOrder::DateDesc
        && query.cursor_taken_at.is_some()
        && query.cursor_id.is_some();
    if use_keyset {
        let c_taken = query.cursor_taken_at.clone().unwrap_or_default();
        let c_id = query.cursor_id.unwrap_or(0);
        let kp = "(COALESCE(p.taken_at, '') < ? OR (COALESCE(p.taken_at, '') = ? AND p.id < ?))";
        if data_where.is_empty() {
            data_where = format!("WHERE {kp}");
        } else {
            data_where = format!("{data_where} AND {kp}");
        }
        data_params.push(Value::Text(c_taken.clone()));
        data_params.push(Value::Text(c_taken));
        data_params.push(Value::Integer(c_id));
    }

    let offset = if use_keyset { 0 } else { query.offset.unwrap_or(0) };
    let limit = query.limit.unwrap_or(2_000).max(1);

    let data_sql = format!(
        "SELECT p.id, p.sha256, p.phash, p.rel_path, p.file_name, p.ext, p.size_bytes, p.taken_at, p.width, p.height, p.status,
                p.flag, p.rating, p.color_label, p.auto_category, p.is_blurry, p.is_dark, p.sharpness, p.brightness
         FROM photos p
         {data_where}
         ORDER BY {order_sql}
         LIMIT ? OFFSET ?"
    );
    data_params.push(Value::Integer(limit as i64));
    data_params.push(Value::Integer(offset as i64));

    let mut stmt = conn.prepare(&data_sql)?;
    let rows = stmt.query_map(params_from_iter(data_params), |row| {
        let id: i64 = row.get(0)?;
        let status_str: String = row.get(10)?;
        let flag_str: String = row.get(11)?;
        let rating: i64 = row.get(12)?;
        let color_str: String = row.get(13)?;
        let cat_str: String = row.get(14)?;
        let is_blurry: i64 = row.get(15)?;
        let is_dark: i64 = row.get(16)?;
        Ok(PhotoRecord {
            id,
            sha256: row.get(1)?,
            phash: row.get(2)?,
            rel_path: row.get(3)?,
            file_name: row.get(4)?,
            ext: row.get(5)?,
            size_bytes: row.get::<_, i64>(6)? as u64,
            taken_at: row.get(7)?,
            width: row.get::<_, Option<i64>>(8)?.map(|v| v as u32),
            height: row.get::<_, Option<i64>>(9)?.map(|v| v as u32),
            status: PhotoStatus::from_db(&status_str),
            flag: PhotoFlag::from_db(&flag_str),
            rating: rating.clamp(0, 5) as u8,
            color_label: ColorLabel::from_db(&color_str),
            auto_category: AutoCategory::from_db(&cat_str),
            is_blurry: is_blurry != 0,
            is_dark: is_dark != 0,
            sharpness: row.get(17)?,
            brightness: row.get(18)?,
            tags: Vec::new(),
            collection_ids: Vec::new(),
        })
    })?;
    let mut items: Vec<PhotoRecord> = rows.collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    // Hydrate tags & collection memberships ONLY for the returned page's IDs
    let page_ids: Vec<i64> = items.iter().map(|p| p.id).collect();
    let tag_map = load_tags_for_photo_ids(conn, &page_ids)?;
    let col_map = load_collections_for_photo_ids(conn, &page_ids)?;
    for p in &mut items {
        if let Some(t) = tag_map.get(&p.id) {
            p.tags = t.clone();
        }
        if let Some(c) = col_map.get(&p.id) {
            p.collection_ids = c.clone();
        }
    }

    Ok(Page {
        items,
        total,
        offset,
        limit,
    })
}

/// Computes live match count, total size, co-occurring tag counts, and active calendar dates
/// for the Interactive Search Studio and Share-Ready Export Wizard.
pub fn get_search_facets(conn: &Connection, query: &SearchQuery) -> EngineResult<SearchFacets> {
    let (where_sql, sql_params) = build_search_where(conn, query, true);
    let summary_sql = format!(
        "SELECT COUNT(*), COALESCE(SUM(p.size_bytes), 0) FROM photos p {where_sql}"
    );
    let (total_matches, total_bytes): (u64, u64) = conn.query_row(
        &summary_sql,
        params_from_iter(sql_params.clone()),
        |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get::<_, i64>(1)?.max(0) as u64)),
    )?;

    let tag_sql = format!(
        "SELECT t.id, t.name, t.color_hex, COUNT(matched.id) AS cnt
         FROM tags t
         LEFT JOIN photo_tags pt ON pt.tag_id = t.id
         LEFT JOIN (SELECT p.id FROM photos p {where_sql}) matched ON matched.id = pt.photo_id
         GROUP BY t.id
         ORDER BY cnt DESC, t.name COLLATE NOCASE ASC"
    );
    let mut tag_stmt = conn.prepare(&tag_sql)?;
    let tag_counts = tag_stmt
        .query_map(params_from_iter(sql_params.clone()), |r| {
            Ok(TagFacetCount {
                id: r.get(0)?,
                name: r.get(1)?,
                color_hex: r.get(2)?,
                count: r.get::<_, i64>(3)?.max(0) as u64,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let cat_sql = format!(
        "SELECT COALESCE(p.auto_category, 'photo'), COUNT(*) FROM photos p {where_sql} GROUP BY COALESCE(p.auto_category, 'photo')"
    );
    let mut cat_stmt = conn.prepare(&cat_sql)?;
    let mut category_counts = std::collections::HashMap::new();
    let cat_rows = cat_stmt.query_map(params_from_iter(sql_params), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?.max(0) as u64))
    })?;
    for row in cat_rows {
        let (k, v) = row?;
        category_counts.insert(k, v);
    }

    let (date_where_sql, date_params) = build_search_where(conn, query, false);
    let date_filter = if date_where_sql.is_empty() {
        "WHERE p.taken_at IS NOT NULL AND length(p.taken_at) >= 10".to_string()
    } else {
        format!("{date_where_sql} AND p.taken_at IS NOT NULL AND length(p.taken_at) >= 10")
    };
    let dates_sql = format!(
        "SELECT DISTINCT substr(p.taken_at, 1, 10) AS d FROM photos p {date_filter} ORDER BY d ASC"
    );
    let mut date_stmt = conn.prepare(&dates_sql)?;
    let active_dates = date_stmt
        .query_map(params_from_iter(date_params), |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(SearchFacets {
        total_matches,
        total_bytes,
        tag_counts,
        active_dates,
        category_counts,
    })
}

pub fn list_tags(conn: &Connection) -> EngineResult<Vec<TagInfo>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name, t.parent_id, t.color_hex, t.shortcut_key, COUNT(pt.photo_id) AS cnt
         FROM tags t
         LEFT JOIN photo_tags pt ON pt.tag_id = t.id
         GROUP BY t.id
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(TagInfo {
            id: row.get(0)?,
            name: row.get(1)?,
            parent_id: row.get(2)?,
            color_hex: row.get(3)?,
            shortcut_key: row.get(4)?,
            count: row.get::<_, i64>(5)? as u64,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn list_folders(
    conn: &Connection,
    quarantine_folder: &str,
    read_only: bool,
    links: &[LinkedFolder],
) -> EngineResult<Vec<FolderNode>> {
    // Fast indexed GROUP BY on folder_rel (falls back to parent_rel_folder only for empty legacy rows)
    let mut stmt = conn.prepare(
        "SELECT folder_rel, COUNT(*) FROM photos GROUP BY folder_rel",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?.max(0) as u64))
    })?;
    let mut counts: BTreeMap<String, u64> = BTreeMap::new();
    let mut legacy_empty_count = 0u64;
    for r in rows {
        let (folder, cnt) = r?;
        if folder.is_empty() {
            legacy_empty_count += cnt;
        } else if folder == "." {
            *counts.entry(".".to_string()).or_default() += cnt;
        } else {
            let mut accum = String::new();
            for seg in folder.split('/') {
                if !accum.is_empty() {
                    accum.push('/');
                }
                accum.push_str(seg);
                *counts.entry(accum.clone()).or_default() += cnt;
            }
        }
    }
    if legacy_empty_count > 0 {
        let mut s = conn.prepare("SELECT rel_path FROM photos WHERE folder_rel = ''")?;
        let lrows = s.query_map([], |r| r.get::<_, String>(0))?;
        for r in lrows {
            let rel = r?;
            let folder = parent_rel_folder(&rel);
            if folder.is_empty() {
                *counts.entry(".".to_string()).or_default() += 1;
            } else {
                let mut accum = String::new();
                for seg in folder.split('/') {
                    if !accum.is_empty() {
                        accum.push('/');
                    }
                    accum.push_str(seg);
                    *counts.entry(accum.clone()).or_default() += 1;
                }
            }
        }
    }

    let link_labels: HashMap<&str, &str> = links
        .iter()
        .map(|l| (l.id.as_str(), l.label.as_str()))
        .collect();

    let mut keyed_nodes: Vec<(String, FolderNode)> = counts
        .into_iter()
        .filter(|(path, _)| path != "@link")
        .map(|(path, count)| {
            let (name, sort_key, mode_badge) = if let Some(rest) = path.strip_prefix("@link/") {
                let (display_name, display_path) = if let Some((id, sub)) = rest.split_once('/') {
                    let label = link_labels.get(id).copied().unwrap_or(id);
                    let leaf = sub.rsplit('/').next().unwrap_or(sub);
                    (leaf.to_string(), format!("{label}/{sub}"))
                } else {
                    let label = link_labels.get(rest).copied().unwrap_or(rest);
                    (label.to_string(), label.to_string())
                };
                let badge = if read_only { "Read-Only" } else { "Linked" };
                (display_name, display_path.to_ascii_lowercase(), badge.to_string())
            } else {
                let display_name = if path == "." {
                    "/ (root)".to_string()
                } else {
                    path.rsplit('/').next().unwrap_or(&path).to_string()
                };
                let badge = if read_only {
                    "Read-Only"
                } else if path.starts_with(quarantine_folder) {
                    "Quarantine"
                } else if path.eq_ignore_ascii_case("inbox") {
                    "Watched"
                } else {
                    "Managed Move"
                };
                (display_name, path.to_ascii_lowercase(), badge.to_string())
            };
            (
                sort_key,
                FolderNode {
                    path,
                    name,
                    count,
                    mode_badge,
                },
            )
        })
        .collect();
    keyed_nodes.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(keyed_nodes.into_iter().map(|(_, n)| n).collect())
}
