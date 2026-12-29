use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};

use crate::error::EngineResult;

pub const SCHEMA_SQL: &str = include_str!("../../../db/schema.sql");

pub struct DbHandle {
    pub conn: Connection,
    pub db_path: PathBuf,
    pub read_only: bool,
    pub wal_recovered: bool,
    pub warning: Option<String>,
}

pub fn catalog_path(vault_root: &Path) -> PathBuf {
    vault_root.join("vault").join("catalog.sqlite")
}

pub fn open_vault_db(vault_root: &Path) -> EngineResult<DbHandle> {
    let vault_dir = vault_root.join("vault");
    let db_path = catalog_path(vault_root);

    let wal_path = vault_dir.join("catalog.sqlite-wal");
    let had_nonempty_wal = wal_path
        .metadata()
        .map(|m| m.len() > 0)
        .unwrap_or(false);

    // Probe writability safely without mutating read-only media.
    let mut read_only = false;
    let mut warning: Option<String> = None;

    if !vault_dir.exists() {
        if let Err(err) = fs::create_dir_all(&vault_dir) {
            if !db_path.exists() {
                return Err(err.into());
            }
            read_only = true;
            warning = Some(format!(
                "Vault directory is read-only ({err}); opened in catalog-only mode."
            ));
        }
    }

    if !read_only {
        // Test creating/removing a tiny lock probe file to detect read-only mounts.
        let probe = vault_dir.join(".cv_write_probe");
        match fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&probe)
        {
            Ok(_) => {
                let _ = fs::remove_file(&probe);
            }
            Err(err) => {
                read_only = true;
                warning = Some(format!(
                    "Vault appears read-only ({err}); catalog-only / no-move fallback active."
                ));
            }
        }
    }

    if read_only {
        let conn = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_millis(5000))?;
        let _ = conn.execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA cache_size = -8000; PRAGMA mmap_size = 0; PRAGMA temp_store = MEMORY;",
        );
        return Ok(DbHandle {
            conn,
            db_path,
            read_only: true,
            wal_recovered: false,
            warning,
        });
    }

    let _ = fs::create_dir_all(vault_dir.join("thumbs"));
    let _ = fs::create_dir_all(vault_dir.join("logs"));

    let conn = Connection::open(&db_path)?;
    conn.busy_timeout(std::time::Duration::from_millis(5000))?;
    // Some removable exFAT/FAT32 drives reject WAL shared memory (-shm); fall back cleanly to DELETE mode.
    match conn.query_row("PRAGMA journal_mode = WAL;", [], |r| r.get::<_, String>(0)) {
        Ok(mode) if mode.eq_ignore_ascii_case("wal") => {}
        Ok(other) => {
            if warning.is_none() {
                warning = Some(format!(
                    "Filesystem returned SQLite journal mode '{other}'; safe portable fallback active."
                ));
            }
        }
        Err(err) => {
            let _ = conn.execute_batch("PRAGMA journal_mode = DELETE;");
            if warning.is_none() {
                warning = Some(format!(
                    "WAL journal unavailable on this drive ({err}); using safe DELETE journal mode."
                ));
            }
        }
    }
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    migrate_legacy_photos_columns(&conn)?;
    // Apply schema without re-forcing WAL if this mount fell back to DELETE
    let schema_without_wal = SCHEMA_SQL.replace("PRAGMA journal_mode = WAL;", "");
    conn.execute_batch(&schema_without_wal)?;
    migrate_fts_contentless_delete(&conn)?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -8000; PRAGMA mmap_size = 0; PRAGMA temp_store = MEMORY;",
    )?;

    let mut wal_recovered = false;
    if had_nonempty_wal {
        let check: String = conn
            .query_row("PRAGMA quick_check;", [], |row| row.get(0))
            .unwrap_or_else(|_| "unknown".to_string());
        if check.eq_ignore_ascii_case("ok") {
            wal_recovered = true;
            warning = Some(
                "Previous WAL journal was present and verified cleanly (unclean unplug recovery)."
                    .to_string(),
            );
        } else {
            warning = Some(format!(
                "SQLite quick_check reported '{check}'; review vault backups before batch moves."
            ));
        }
    }

    // Safe truncate checkpoint on mount to clear stale WAL frames cleanly.
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

    Ok(DbHandle {
        conn,
        db_path,
        read_only: false,
        wal_recovered,
        warning,
    })
}

pub fn checkpoint_wal(conn: &Connection) {
    if conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").is_err() {
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);");
    }
}

/// Idempotently upgrades existing v0.1 `photos` tables before `SCHEMA_SQL` creates new indexes.
pub fn migrate_legacy_photos_columns(conn: &Connection) -> EngineResult<()> {
    let table_exists: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='photos'",
            [],
            |r| r.get::<_, i64>(0),
        )
        .map(|c| c > 0)?;
    if !table_exists {
        return Ok(());
    }

    let mut stmt = conn.prepare("PRAGMA table_info(photos)")?;
    let existing: Vec<String> = stmt
        .query_map([], |r| r.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    if !existing.iter().any(|c| c == "flag") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN flag TEXT NOT NULL DEFAULT 'unflagged' CHECK (flag IN ('unflagged', 'pick', 'reject'))",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "rating") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5)",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "color_label") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN color_label TEXT NOT NULL DEFAULT 'none' CHECK (color_label IN ('none', 'red', 'yellow', 'green', 'blue', 'purple'))",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "auto_category") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN auto_category TEXT NOT NULL DEFAULT 'photo' CHECK (auto_category IN ('photo', 'video', 'screenshot', 'messaging', 'document'))",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "is_blurry") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN is_blurry INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "is_dark") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN is_dark INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    if !existing.iter().any(|c| c == "sharpness") {
        conn.execute("ALTER TABLE photos ADD COLUMN sharpness REAL", [])?;
    }
    if !existing.iter().any(|c| c == "brightness") {
        conn.execute("ALTER TABLE photos ADD COLUMN brightness REAL", [])?;
    }
    if !existing.iter().any(|c| c == "mtime_secs") {
        conn.execute("ALTER TABLE photos ADD COLUMN mtime_secs INTEGER", [])?;
    }
    if !existing.iter().any(|c| c == "folder_rel") {
        conn.execute(
            "ALTER TABLE photos ADD COLUMN folder_rel TEXT NOT NULL DEFAULT ''",
            [],
        )?;
    }

    // Backfill folder_rel for any legacy rows inside one transaction
    let missing_folder_rows: Vec<(i64, String)> = {
        let mut s = conn.prepare("SELECT id, rel_path FROM photos WHERE folder_rel = ''")?;
        let rows = s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    if !missing_folder_rows.is_empty() {
        let tx = conn.unchecked_transaction()?;
        {
            let mut upd = tx.prepare_cached("UPDATE photos SET folder_rel = ?1 WHERE id = ?2")?;
            for (id, rel) in missing_folder_rows {
                let folder = crate::paths::parent_rel_folder(&rel);
                let val = if folder.is_empty() { "." } else { folder.as_str() };
                upd.execute(rusqlite::params![val, id])?;
            }
        }
        tx.commit()?;
    }

    // Ensure existing pre-v0.9 vaults allow auto_category = 'video' in the CHECK constraint
    let create_sql: String = conn
        .query_row(
            "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type='table' AND name='photos'",
            [],
            |r| r.get(0),
        )
        .unwrap_or_default();
    if !create_sql.contains("'video'") {
        conn.execute_batch(
            "PRAGMA foreign_keys = OFF;
             BEGIN TRANSACTION;
             CREATE TABLE photos_new (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               sha256 TEXT NOT NULL,
               phash TEXT NOT NULL,
               rel_path TEXT NOT NULL UNIQUE,
               file_name TEXT NOT NULL,
               ext TEXT NOT NULL,
               size_bytes INTEGER NOT NULL,
               taken_at TEXT,
               width INTEGER,
               height INTEGER,
               status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'missing')),
               flag TEXT NOT NULL DEFAULT 'unflagged' CHECK (flag IN ('unflagged', 'pick', 'reject')),
               rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
               color_label TEXT NOT NULL DEFAULT 'none' CHECK (color_label IN ('none', 'red', 'yellow', 'green', 'blue', 'purple')),
               auto_category TEXT NOT NULL DEFAULT 'photo' CHECK (auto_category IN ('photo', 'video', 'screenshot', 'messaging', 'document')),
               is_blurry INTEGER NOT NULL DEFAULT 0,
               is_dark INTEGER NOT NULL DEFAULT 0,
               sharpness REAL,
               brightness REAL,
               created_at TEXT NOT NULL DEFAULT (datetime('now')),
               updated_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             INSERT INTO photos_new (id, sha256, phash, rel_path, file_name, ext, size_bytes, taken_at, width, height, status, flag, rating, color_label, auto_category, is_blurry, is_dark, sharpness, brightness, created_at, updated_at)
             SELECT id, sha256, phash, rel_path, file_name, ext, size_bytes, taken_at, width, height, status, flag, rating, color_label, auto_category, is_blurry, is_dark, sharpness, brightness, created_at, updated_at FROM photos;
             DROP TABLE photos;
             ALTER TABLE photos_new RENAME TO photos;
             COMMIT;
             PRAGMA foreign_keys = ON;",
        )?;
    }
    Ok(())
}

/// Upgrades legacy FTS5 `photo_search` tables to `contentless_delete=1` so incremental
/// per-photo tag updates execute in < 2ms without rebuilding the entire index.
fn migrate_fts_contentless_delete(conn: &Connection) -> EngineResult<()> {
    let sql: String = conn
        .query_row(
            "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type='table' AND name='photo_search'",
            [],
            |r| r.get(0),
        )
        .unwrap_or_default();
    if sql.is_empty() || sql.contains("contentless_delete") {
        return Ok(());
    }
    let upgraded = conn.execute_batch(
        "DROP TABLE IF EXISTS photo_search;
         CREATE VIRTUAL TABLE photo_search USING fts5(
           rel_path,
           file_name,
           tag_names,
           content='',
           contentless_delete=1
         );",
    );
    if upgraded.is_ok() {
        let _ = rebuild_fts_index(conn);
    }
    Ok(())
}

/// Incrementally updates FTS5 `photo_search` only for the specified `photo_ids`.
/// Falls back cleanly to a transactional full rebuild if the vault uses a legacy table.
pub fn update_fts_for_ids(conn: &Connection, photo_ids: &[i64]) -> EngineResult<()> {
    if photo_ids.is_empty() {
        return Ok(());
    }
    let tx_res = (|| -> EngineResult<()> {
        let tx = conn.unchecked_transaction()?;
        {
            let mut del_stmt = tx.prepare_cached("DELETE FROM photo_search WHERE rowid = ?1")?;
            let mut sel_stmt = tx.prepare_cached(
                "SELECT p.rel_path, p.file_name,
                        COALESCE(GROUP_CONCAT(t.name, ' '), '') AS tag_names
                 FROM photos p
                 LEFT JOIN photo_tags pt ON pt.photo_id = p.id
                 LEFT JOIN tags t ON t.id = pt.tag_id
                 WHERE p.id = ?1
                 GROUP BY p.id",
            )?;
            let mut ins_stmt = tx.prepare_cached(
                "INSERT INTO photo_search(rowid, rel_path, file_name, tag_names) VALUES (?1, ?2, ?3, ?4)",
            )?;

            for &pid in photo_ids {
                del_stmt.execute(rusqlite::params![pid])?;
                let mut rows = sel_stmt.query(rusqlite::params![pid])?;
                if let Some(row) = rows.next()? {
                    let rel: String = row.get(0)?;
                    let fname: String = row.get(1)?;
                    let tnames: String = row.get(2)?;
                    ins_stmt.execute(rusqlite::params![pid, rel, fname, tnames])?;
                }
            }
        }
        tx.commit()?;
        Ok(())
    })();

    if tx_res.is_err() {
        return rebuild_fts_index(conn);
    }
    Ok(())
}

/// Rebuilds the contentless FTS5 `photo_search` index from `photos` + `photo_tags` inside one transaction.
pub fn rebuild_fts_index(conn: &Connection) -> EngineResult<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO photo_search(photo_search) VALUES('delete-all')",
        [],
    )?;
    let rows: Vec<(i64, String, String, String)> = {
        let mut stmt = tx.prepare(
            "SELECT p.id, p.rel_path, p.file_name,
                    COALESCE(GROUP_CONCAT(t.name, ' '), '') AS tag_names
             FROM photos p
             LEFT JOIN photo_tags pt ON pt.photo_id = p.id
             LEFT JOIN tags t ON t.id = pt.tag_id
             GROUP BY p.id",
        )?;
        let out = stmt
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        out
    };
    {
        let mut ins = tx.prepare_cached(
            "INSERT INTO photo_search(rowid, rel_path, file_name, tag_names) VALUES (?1, ?2, ?3, ?4)",
        )?;
        for (id, rel_path, file_name, tag_names) in rows {
            ins.execute(rusqlite::params![id, rel_path, file_name, tag_names])?;
        }
    }
    tx.commit()?;
    Ok(())
}
