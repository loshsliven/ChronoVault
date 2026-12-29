PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS vault_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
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
  mtime_secs INTEGER,
  folder_rel TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_photos_sha256 ON photos(sha256);
CREATE INDEX IF NOT EXISTS idx_photos_phash ON photos(phash);
CREATE INDEX IF NOT EXISTS idx_photos_status ON photos(status);
CREATE INDEX IF NOT EXISTS idx_photos_flag ON photos(flag);
CREATE INDEX IF NOT EXISTS idx_photos_rating ON photos(rating);
CREATE INDEX IF NOT EXISTS idx_photos_color ON photos(color_label);
CREATE INDEX IF NOT EXISTS idx_photos_category ON photos(auto_category);
CREATE INDEX IF NOT EXISTS idx_photos_quality ON photos(is_blurry, is_dark);
CREATE INDEX IF NOT EXISTS idx_photos_taken_at ON photos(taken_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_folder_rel ON photos(folder_rel);
CREATE INDEX IF NOT EXISTS idx_photos_status_taken_id ON photos(status, taken_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  parent_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
  color_hex TEXT NOT NULL DEFAULT '#4F8EF7',
  shortcut_key TEXT
);

CREATE TABLE IF NOT EXISTS photo_tags (
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'rule', 'xmp_sync')),
  PRIMARY KEY (photo_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_photo_tags_tag_photo ON photo_tags(tag_id, photo_id);
CREATE INDEX IF NOT EXISTS idx_tags_name_nocase ON tags(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collection_photos (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, photo_id)
);
CREATE INDEX IF NOT EXISTS idx_collection_photos_col ON collection_photos(collection_id, photo_id);

CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,
  mode TEXT NOT NULL CHECK (mode IN ('tag_only', 'move', 'hybrid')),
  predicate_json TEXT NOT NULL,
  action_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  dry_run INTEGER NOT NULL,
  mode TEXT NOT NULL,
  summary_json TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS photo_search USING fts5(
  rel_path,
  file_name,
  tag_names,
  content='',
  contentless_delete=1
);
