pub mod analyzer;
pub mod cancel;
pub mod curation;
pub mod db;
pub mod dedupe;
pub mod error;
pub mod executor;
pub mod hasher;
pub mod importer;
pub mod links;
pub mod models;
pub mod paths;
pub mod rules;
pub mod safety;
pub mod scanner;
pub mod search;
pub mod sync;
pub mod tags;

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use db::{catalog_path, checkpoint_wal, open_vault_db, DbHandle};
pub use cancel::{is_cancelled, request_cancel, reset_cancel};
use error::EngineResult;
use models::{
    AuditRunResult, AutoBucketsSummary, AutoCategory, CategoryStat, CollectionInfo, ColorLabel,
    CurationUpdateResult, DateFolderLayout, DryRunReport, DuplicateGroupsReport,
    EmptyQuarantineResult, ExportRequest, ExportResult, ExtStat, FolderNode, FolderStat,
    ImportMode, ImportResult, LinkedFolder, MonthBucket, OrganizeRequest, Page, PhotoFlag, PhotoRecord,
    QuarantineGroupsReport, RuleConfigFile, ScanSummary, SearchFacets, SearchQuery,
    SortMode, TagInfo, TagStat, TagUpdateResult, ThumbGenResult, VaultAnalytics, VaultMarker,
    VaultStatus, VaultSyncReport, VaultTrashItem, YearStat,
};

pub struct VaultEngine {
    vault_root: PathBuf,
    portable: bool,
    db: DbHandle,
    marker: VaultMarker,
    marker_found: bool,
}

impl VaultEngine {
    /// Opens or initializes a ChronoVault catalog rooted at `vault_root`.
    /// All paths stored in `catalog.sqlite` remain strictly relative to `vault_root`.
    pub fn mount(vault_root: impl AsRef<Path>, portable: bool) -> EngineResult<Self> {
        Self::mount_with_link_only(vault_root, portable, false)
    }

    /// Opens or initializes a ChronoVault catalog rooted at `vault_root`, specifying
    /// whether a newly initialized `vault.marker` should default to `link_only` mode.
    pub fn mount_with_link_only(
        vault_root: impl AsRef<Path>,
        portable: bool,
        default_link_only: bool,
    ) -> EngineResult<Self> {
        let vault_root = vault_root.as_ref().to_path_buf();
        let db = open_vault_db(&vault_root)?;

        let marker_path = vault_root.join("vault.marker");
        let (marker, marker_found) = if marker_path.exists() {
            let raw = fs::read_to_string(&marker_path).unwrap_or_default();
            let parsed = serde_json::from_str::<VaultMarker>(&raw).unwrap_or_default();
            (parsed, true)
        } else {
            let m = VaultMarker {
                portable,
                link_only: default_link_only,
                ..VaultMarker::default()
            };
            if !db.read_only {
                let _ = fs::write(
                    &marker_path,
                    serde_json::to_string_pretty(&m).unwrap_or_default(),
                );
            }
            (m, false)
        };

        if !db.read_only {
            let _ = db.conn.execute(
                "INSERT INTO vault_meta (key, value) VALUES ('portable', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [if portable { "true" } else { "false" }],
            );
            let _ = db.conn.execute(
                "INSERT INTO vault_meta (key, value) VALUES ('schema_version', '1')
                 ON CONFLICT(key) DO NOTHING",
                [],
            );
            // Clean up legacy "!! DO NOT DELETE - CONTAINS PHOTOS.txt" notice file if present
            let _ = fs::remove_file(vault_root.join(safety::VAULT_NOTICE_FILE));
        }

        Ok(Self {
            vault_root,
            portable,
            db,
            marker,
            marker_found,
        })
    }

    pub fn vault_root(&self) -> &Path {
        &self.vault_root
    }

    pub fn is_read_only(&self) -> bool {
        self.db.read_only
    }

    pub fn status(&self) -> EngineResult<VaultStatus> {
        // Single-pass aggregate query for 100k+ HDD performance
        let (
            total_photos,
            quarantined_count,
            missing_count,
            picked_count,
            rejected_count,
            rated_count,
            cat_photo,
            cat_video,
            cat_screenshot,
            cat_messaging,
            cat_document,
            blurry_or_dark,
            total_bytes,
        ): (i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64, i64) = self.db.conn.query_row(
            "SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'missing' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'pick' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'reject' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND rating > 0 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND auto_category = 'photo' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND auto_category = 'video' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND auto_category = 'screenshot' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND auto_category = 'messaging' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND auto_category = 'document' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND (is_blurry = 1 OR is_dark = 1) THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status != 'missing' THEN size_bytes ELSE 0 END), 0)
             FROM photos",
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                    r.get(10)?,
                    r.get(11)?,
                    r.get(12)?,
                ))
            },
        )?;
        let untagged_count: i64 = self.db.conn.query_row(
            "SELECT COUNT(*) FROM photos p
             WHERE p.status = 'active'
               AND NOT EXISTS (SELECT 1 FROM photo_tags pt WHERE pt.photo_id = p.id)",
            [],
            |r| r.get(0),
        )?;
        let exact_duplicates: u64 = self
            .db
            .conn
            .query_row(
                "SELECT COALESCE(SUM(cnt - 1), 0)
                 FROM (SELECT COUNT(*) AS cnt FROM photos WHERE status = 'active' GROUP BY sha256 HAVING cnt > 1)",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
            .max(0) as u64;
        let buckets = AutoBucketsSummary {
            photos: cat_photo.max(0) as u64,
            videos: cat_video.max(0) as u64,
            screenshots: cat_screenshot.max(0) as u64,
            messaging: cat_messaging.max(0) as u64,
            documents: cat_document.max(0) as u64,
            blurry_or_dark: blurry_or_dark.max(0) as u64,
            exact_duplicates,
            near_duplicates: 0,
        };
        let total_bytes = total_bytes.max(0) as u64;

        // Filtered reclaimable bytes calculation (only touches quarantined, rejected, and duplicate sha256 rows)
        let mut reclaim_ids: HashSet<i64> = HashSet::new();
        let mut reclaimable_bytes = 0u64;
        let mut seen_active_sha: HashSet<String> = HashSet::new();
        if let Ok(mut stmt) = self.db.conn.prepare(
            "SELECT id, sha256, status, flag, size_bytes FROM photos
             WHERE status = 'quarantined'
                OR (status = 'active' AND flag = 'reject')
                OR (status = 'active' AND sha256 != '' AND sha256 IN (
                    SELECT sha256 FROM photos WHERE status = 'active' AND sha256 != '' GROUP BY sha256 HAVING COUNT(*) > 1
                ))
             ORDER BY (width * height) DESC, size_bytes DESC, id ASC",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?.max(0) as u64,
                ))
            }) {
                for (id, sha, status_s, flag_s, sz) in rows.flatten() {
                    if status_s == "quarantined" || (status_s == "active" && flag_s == "reject") {
                        if reclaim_ids.insert(id) {
                            reclaimable_bytes += sz;
                        }
                    }
                    if status_s == "active" && !sha.is_empty() && !seen_active_sha.insert(sha) {
                        if reclaim_ids.insert(id) {
                            reclaimable_bytes += sz;
                        }
                    }
                }
            }
        }

        let linked_folders = links::load_links(&self.vault_root);

        Ok(VaultStatus {
            vault_root: self.vault_root.to_string_lossy().into_owned(),
            catalog_path: catalog_path(&self.vault_root)
                .to_string_lossy()
                .into_owned(),
            portable: self.portable || self.marker.portable,
            read_only: self.db.read_only,
            marker_found: self.marker_found,
            relative_media_root: self.marker.relative_media_root.clone(),
            quarantine_folder: self.marker.quarantine_folder.clone(),
            total_photos: total_photos as u64,
            untagged_count: untagged_count as u64,
            quarantined_count: quarantined_count as u64,
            missing_count: missing_count as u64,
            picked_count: picked_count as u64,
            rejected_count: rejected_count as u64,
            rated_count: rated_count as u64,
            total_bytes,
            reclaimable_bytes,
            linked_folders,
            buckets,
            wal_recovered: self.db.wal_recovered,
            warning: self.db.warning.clone(),
        })
    }

    fn refresh_protection_notice(&self) {
        if self.db.read_only {
            return;
        }
        // In link-only mode photos live in user-linked folders, not inside the app folder.
        // Never write the legacy "!! DO NOT DELETE" text notice; remove any leftover copy.
        let _ = fs::remove_file(self.vault_root.join(safety::VAULT_NOTICE_FILE));
    }

    pub fn scan(&self, incremental: bool) -> EngineResult<ScanSummary> {
        let sum = scanner::scan_vault_media_with_options(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            incremental,
            self.db.read_only,
            self.marker.link_only,
            |_, _, _| {},
        )?;
        self.refresh_protection_notice();
        Ok(sum)
    }

    pub fn scan_with_progress<F>(&self, incremental: bool, on_progress: F) -> EngineResult<ScanSummary>
    where
        F: Fn(u64, u64, &str) + Sync,
    {
        let sum = scanner::scan_vault_media_with_options(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            incremental,
            self.db.read_only,
            self.marker.link_only,
            on_progress,
        )?;
        self.refresh_protection_notice();
        Ok(sum)
    }

    pub fn search_photos(&self, query: &SearchQuery) -> EngineResult<Page<PhotoRecord>> {
        search::search_photos(&self.db.conn, query)
    }

    pub fn list_tags(&self) -> EngineResult<Vec<TagInfo>> {
        search::list_tags(&self.db.conn)
    }

    pub fn list_folders(&self) -> EngineResult<Vec<FolderNode>> {
        let links = links::load_links(&self.vault_root);
        search::list_folders(
            &self.db.conn,
            &self.marker.quarantine_folder,
            self.db.read_only,
            &links,
        )
    }

    pub fn get_rules(&self) -> EngineResult<RuleConfigFile> {
        rules::load_rules(&self.vault_root)
    }

    pub fn save_rules(&self, config: &RuleConfigFile) -> EngineResult<RuleConfigFile> {
        rules::save_rules(&self.vault_root, config, self.db.read_only)
    }

    pub fn link_folders(&self, abs_paths: &[String]) -> EngineResult<Vec<LinkedFolder>> {
        links::add_linked_folders_with_mode(
            &self.vault_root,
            abs_paths,
            self.db.read_only,
            self.marker.link_only,
        )
    }

    pub fn unlink_folder(&self, link_id: &str) -> EngineResult<()> {
        links::remove_linked_folder(&self.db.conn, &self.vault_root, link_id, self.db.read_only)
    }

    pub fn unlink_subfolder(&self, folder_rel_path: &str) -> EngineResult<()> {
        links::exclude_linked_subfolder(
            &self.db.conn,
            &self.vault_root,
            folder_rel_path,
            self.db.read_only,
        )
    }

    pub fn restore_subfolder(
        &self,
        link_id: &str,
        sub_path: &str,
    ) -> EngineResult<Vec<LinkedFolder>> {
        links::restore_linked_subfolder(&self.vault_root, link_id, sub_path, self.db.read_only)
    }

    pub fn set_photo_tags(
        &self,
        photo_ids: &[i64],
        add_tags: &[String],
        remove_tags: &[String],
        sync_xmp: bool,
    ) -> EngineResult<TagUpdateResult> {
        tags::set_photo_tags(
            &self.db.conn,
            &self.vault_root,
            photo_ids,
            add_tags,
            remove_tags,
            "manual",
            sync_xmp,
            self.db.read_only,
        )
    }

    pub fn run_dry_run(
        &self,
        mode: SortMode,
        rule_ids: Option<&[String]>,
    ) -> EngineResult<DryRunReport> {
        executor::run_dry_run(
            &self.db.conn,
            &self.vault_root,
            mode,
            rule_ids,
            self.db.read_only,
        )
    }

    pub fn plan_custom_organize(&self, req: &OrganizeRequest) -> EngineResult<DryRunReport> {
        executor::plan_custom_organize(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            req,
            self.db.read_only,
        )
    }

    pub fn create_tag(&self, name: &str) -> EngineResult<TagInfo> {
        tags::create_tag(&self.db.conn, name, self.db.read_only)
    }

    pub fn rename_tag(&self, tag_id: i64, new_name: &str) -> EngineResult<TagInfo> {
        tags::rename_tag(&self.db.conn, tag_id, new_name, self.db.read_only)
    }

    pub fn merge_tags(&self, source_tag_id: i64, target_tag_id: i64) -> EngineResult<TagInfo> {
        tags::merge_tags(
            &self.db.conn,
            source_tag_id,
            target_tag_id,
            self.db.read_only,
        )
    }

    pub fn delete_tag(&self, tag_id: i64) -> EngineResult<()> {
        tags::delete_tag(&self.db.conn, tag_id, self.db.read_only)
    }

    pub fn generate_thumbnails(&self, max_cache_mb: u64) -> EngineResult<ThumbGenResult> {
        scanner::generate_thumbnails(&self.db.conn, &self.vault_root, max_cache_mb, self.db.read_only)
    }

    pub fn generate_thumbnails_with_progress<F>(
        &self,
        max_cache_mb: u64,
        on_progress: F,
    ) -> EngineResult<ThumbGenResult>
    where
        F: Fn(u64, u64, &str) + Sync,
    {
        scanner::generate_thumbnails_with_progress(
            &self.db.conn,
            &self.vault_root,
            max_cache_mb,
            self.db.read_only,
            on_progress,
        )
    }

    pub fn clear_thumb_cache(&self) -> EngineResult<u64> {
        scanner::clear_thumb_cache(&self.vault_root, self.db.read_only)
    }

    pub fn export_photos(
        &self,
        photo_ids: &[i64],
        destination_dir: &str,
    ) -> EngineResult<ExportResult> {
        executor::export_photos(&self.db.conn, &self.vault_root, photo_ids, destination_dir)
    }

    pub fn export_filtered_photos_with_progress<F>(
        &self,
        req: &ExportRequest,
        on_progress: F,
    ) -> EngineResult<ExportResult>
    where
        F: Fn(u64, u64, &str),
    {
        executor::export_filtered_photos_with_progress(
            &self.db.conn,
            &self.vault_root,
            req,
            on_progress,
        )
    }

    pub fn get_search_facets(&self, query: &SearchQuery) -> EngineResult<SearchFacets> {
        search::get_search_facets(&self.db.conn, query)
    }

    pub fn empty_quarantine(
        &self,
        confirm_permanent: bool,
    ) -> EngineResult<EmptyQuarantineResult> {
        executor::empty_quarantine(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            confirm_permanent,
            self.db.read_only,
        )
    }

    pub fn empty_quarantine_category(
        &self,
        confirm_permanent: bool,
        category: Option<AutoCategory>,
    ) -> EngineResult<EmptyQuarantineResult> {
        executor::empty_quarantine_category(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            category,
            confirm_permanent,
            self.db.read_only,
        )
    }

    pub fn delete_rejected_permanently(
        &self,
        confirm_permanent: bool,
    ) -> EngineResult<EmptyQuarantineResult> {
        executor::delete_rejected_permanently(
            &self.db.conn,
            &self.vault_root,
            confirm_permanent,
            self.db.read_only,
        )
    }

    pub fn purge_rejected_from_device(
        &self,
        photo_ids: Option<&[i64]>,
        confirm_permanent: bool,
    ) -> EngineResult<EmptyQuarantineResult> {
        executor::purge_rejected_from_device(
            &self.db.conn,
            &self.vault_root,
            photo_ids,
            confirm_permanent,
            self.db.read_only,
        )
    }

    pub fn delete_quarantined_photos(
        &self,
        photo_ids: &[i64],
        confirm_permanent: bool,
    ) -> EngineResult<EmptyQuarantineResult> {
        executor::delete_quarantined_photos(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            photo_ids,
            confirm_permanent,
            self.db.read_only,
        )
    }

    pub fn restore_from_quarantine(&self, photo_ids: &[i64]) -> EngineResult<AuditRunResult> {
        executor::restore_from_quarantine(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            photo_ids,
            self.db.read_only,
        )
    }

    pub fn list_vault_trash(&self) -> Vec<VaultTrashItem> {
        safety::list_vault_trash(&self.vault_root)
    }

    pub fn restore_vault_trash(&self, trash_rel_paths: &[String]) -> EngineResult<u64> {
        safety::restore_vault_trash(&self.vault_root, trash_rel_paths, self.db.read_only)
    }

    pub fn sync_from_catalog(
        &self,
        source_input: &str,
        dry_run: bool,
    ) -> EngineResult<VaultSyncReport> {
        if !dry_run {
            safety::backup_catalog_rolling(&self.vault_root, &self.db.conn, 3, self.db.read_only);
        }
        sync::sync_from_catalog(
            &self.db.conn,
            &self.vault_root,
            source_input,
            dry_run,
            self.db.read_only,
        )
    }

    pub fn get_analytics(&self) -> EngineResult<VaultAnalytics> {
        let (
            active_photos,
            total_bytes,
            picked_count,
            rejected_count,
            unflagged_count,
            quarantined_count,
            quarantined_bytes,
            rejected_bytes,
            blurry_dark_count,
            blurry_dark_bytes,
            earliest_date,
            latest_date,
        ): (
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
            Option<String>,
            Option<String>,
        ) = self.db.conn.query_row(
            "SELECT
                COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(size_bytes), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'pick' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'reject' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'unflagged' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'quarantined' THEN size_bytes ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND flag = 'reject' THEN size_bytes ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND (is_blurry != 0 OR is_dark != 0) THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'active' AND (is_blurry != 0 OR is_dark != 0) THEN size_bytes ELSE 0 END), 0),
                MIN(CASE WHEN taken_at IS NOT NULL AND length(taken_at) >= 10 THEN substr(taken_at, 1, 10) END),
                MAX(CASE WHEN taken_at IS NOT NULL AND length(taken_at) >= 10 THEN substr(taken_at, 1, 10) END)
             FROM photos
             WHERE status != 'missing'",
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                    r.get(10)?,
                    r.get(11)?,
                ))
            },
        )?;

        let active_photos = active_photos.max(0) as u64;
        let quarantined_count = quarantined_count.max(0) as u64;
        let tagged_count: u64 = self
            .db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM photos p
                 WHERE p.status = 'active'
                   AND EXISTS (SELECT 1 FROM photo_tags pt WHERE pt.photo_id = p.id)",
                [],
                |r| r.get::<_, i64>(0),
            )?
            .max(0) as u64;
        let untagged_count = active_photos.saturating_sub(tagged_count);

        // by_year sorted ascending with 'Undated' last
        let mut by_year: Vec<YearStat> = Vec::new();
        let mut undated_stat: Option<YearStat> = None;
        {
            let mut stmt = self.db.conn.prepare(
                "SELECT
                    CASE WHEN taken_at IS NOT NULL AND length(taken_at) >= 4 THEN substr(taken_at, 1, 4) ELSE 'Undated' END AS yr,
                    COUNT(*),
                    COALESCE(SUM(size_bytes), 0)
                 FROM photos
                 WHERE status != 'missing'
                 GROUP BY yr
                 ORDER BY yr ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(YearStat {
                    year: r.get(0)?,
                    count: r.get::<_, i64>(1)?.max(0) as u64,
                    bytes: r.get::<_, i64>(2)?.max(0) as u64,
                })
            })?;
            for item in rows {
                let st = item?;
                if st.year == "Undated" {
                    undated_stat = Some(st);
                } else {
                    by_year.push(st);
                }
            }
        }
        if let Some(u) = undated_stat {
            by_year.push(u);
        }

        // by_extension
        let by_extension: Vec<ExtStat> = {
            let mut stmt = self.db.conn.prepare(
                "SELECT
                    CASE WHEN ext = '' THEN 'OTHER' ELSE upper(ext) END AS e,
                    COUNT(*),
                    COALESCE(SUM(size_bytes), 0)
                 FROM photos
                 WHERE status != 'missing'
                 GROUP BY e
                 ORDER BY 3 DESC, 2 DESC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ExtStat {
                    ext: r.get(0)?,
                    count: r.get::<_, i64>(1)?.max(0) as u64,
                    bytes: r.get::<_, i64>(2)?.max(0) as u64,
                })
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        };

        // by_category (fixed 5-category order)
        let mut cat_map: HashMap<String, (u64, u64)> = HashMap::new();
        {
            let mut stmt = self.db.conn.prepare(
                "SELECT auto_category, COUNT(*), COALESCE(SUM(size_bytes), 0)
                 FROM photos
                 WHERE status = 'active'
                 GROUP BY auto_category",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?.max(0) as u64,
                    r.get::<_, i64>(2)?.max(0) as u64,
                ))
            })?;
            for r in rows {
                let (cat, cnt, sz) = r?;
                cat_map.insert(cat, (cnt, sz));
            }
        }
        let by_category: Vec<CategoryStat> =
            ["photo", "video", "screenshot", "messaging", "document"]
                .iter()
                .map(|&cat| {
                    let (count, bytes) = cat_map.get(cat).copied().unwrap_or((0, 0));
                    CategoryStat {
                        category: cat.to_string(),
                        count,
                        bytes,
                    }
                })
                .collect();

        // top_tags
        let top_tags: Vec<TagStat> = {
            let mut stmt = self.db.conn.prepare(
                "SELECT t.id, t.name, t.color_hex, COUNT(pt.photo_id) AS cnt,
                        COALESCE(SUM(CASE WHEN p.status = 'active' THEN p.size_bytes ELSE 0 END), 0) AS bytes
                 FROM tags t
                 LEFT JOIN photo_tags pt ON pt.tag_id = t.id
                 LEFT JOIN photos p ON p.id = pt.photo_id
                 GROUP BY t.id
                 ORDER BY cnt DESC, bytes DESC
                 LIMIT 15",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(TagStat {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color_hex: r.get(2)?,
                    count: r.get::<_, i64>(3)?.max(0) as u64,
                    bytes: r.get::<_, i64>(4)?.max(0) as u64,
                })
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        };

        // top_folders
        let top_folders: Vec<FolderStat> = {
            let mut stmt = self.db.conn.prepare(
                "SELECT CASE WHEN folder_rel = '' THEN '.' ELSE folder_rel END AS fp,
                        COUNT(*) AS cnt,
                        COALESCE(SUM(size_bytes), 0) AS bytes
                 FROM photos
                 WHERE status = 'active'
                 GROUP BY fp
                 ORDER BY bytes DESC, cnt DESC
                 LIMIT 10",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(FolderStat {
                    path: r.get(0)?,
                    count: r.get::<_, i64>(1)?.max(0) as u64,
                    bytes: r.get::<_, i64>(2)?.max(0) as u64,
                })
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        };

        // Filtered exact duplicates & deduplicated reclaimable_bytes (never loads unique photos into RAM)
        let mut reclaim_ids: HashSet<i64> = HashSet::new();
        let mut reclaimable_bytes = 0u64;
        let mut exact_duplicate_extras = 0u64;
        let mut exact_duplicate_bytes = 0u64;
        let mut seen_active_sha: HashSet<String> = HashSet::new();
        {
            let mut stmt = self.db.conn.prepare(
                "SELECT id, sha256, status, flag, size_bytes FROM photos
                 WHERE status = 'quarantined'
                    OR (status = 'active' AND flag = 'reject')
                    OR (status = 'active' AND sha256 != '' AND sha256 IN (
                        SELECT sha256 FROM photos WHERE status = 'active' AND sha256 != '' GROUP BY sha256 HAVING COUNT(*) > 1
                    ))
                 ORDER BY (width * height) DESC, size_bytes DESC, id ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?.max(0) as u64,
                ))
            })?;
            for item in rows {
                let (id, sha, status_s, flag_s, sz) = item?;
                if status_s == "quarantined" || (status_s == "active" && flag_s == "reject") {
                    if reclaim_ids.insert(id) {
                        reclaimable_bytes += sz;
                    }
                }
                if status_s == "active" && !sha.is_empty() && !seen_active_sha.insert(sha) {
                    exact_duplicate_extras += 1;
                    exact_duplicate_bytes += sz;
                    if reclaim_ids.insert(id) {
                        reclaimable_bytes += sz;
                    }
                }
            }
        }

        Ok(VaultAnalytics {
            total_photos: active_photos + quarantined_count,
            active_photos,
            total_bytes: total_bytes.max(0) as u64,
            picked_count: picked_count.max(0) as u64,
            rejected_count: rejected_count.max(0) as u64,
            unflagged_count: unflagged_count.max(0) as u64,
            tagged_count,
            untagged_count,
            quarantined_count,
            exact_duplicate_extras,
            exact_duplicate_bytes,
            rejected_bytes: rejected_bytes.max(0) as u64,
            quarantined_bytes: quarantined_bytes.max(0) as u64,
            blurry_dark_count: blurry_dark_count.max(0) as u64,
            blurry_dark_bytes: blurry_dark_bytes.max(0) as u64,
            reclaimable_bytes,
            earliest_date,
            latest_date,
            by_year,
            by_extension,
            by_category,
            top_tags,
            top_folders,
        })
    }

    pub fn apply_sort_plan(&self, run_id: &str, confirm_moves: bool) -> EngineResult<AuditRunResult> {
        executor::apply_sort_plan(
            &self.db.conn,
            &self.vault_root,
            run_id,
            confirm_moves,
            self.db.read_only,
        )
    }

    pub fn undo_last_run(&self, run_id: &str) -> EngineResult<AuditRunResult> {
        executor::undo_last_run(&self.db.conn, &self.vault_root, run_id, self.db.read_only)
    }

    pub fn find_duplicates(&self, phash_threshold: u32) -> EngineResult<DuplicateGroupsReport> {
        dedupe::find_duplicates(&self.db.conn, phash_threshold)
    }

    pub fn dismiss_duplicate_group(&self, photo_ids: &[i64], kind: &str) -> EngineResult<u64> {
        dedupe::dismiss_duplicate_group(&self.db.conn, photo_ids, kind, self.db.read_only)
    }

    pub fn count_ignored_duplicate_pairs(&self) -> EngineResult<u64> {
        dedupe::count_ignored_duplicate_pairs(&self.db.conn)
    }

    pub fn reset_ignored_duplicate_pairs(&self) -> EngineResult<u64> {
        dedupe::reset_ignored_duplicate_pairs(&self.db.conn, self.db.read_only)
    }

    pub fn get_quarantine_groups(
        &self,
        phash_threshold: u32,
    ) -> EngineResult<QuarantineGroupsReport> {
        dedupe::get_quarantine_groups(&self.db.conn, phash_threshold)
    }

    pub fn swap_quarantine_original(
        &self,
        restore_id: i64,
        quarantine_id: i64,
    ) -> EngineResult<AuditRunResult> {
        executor::swap_quarantine_original(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            &self.marker.quarantine_folder,
            restore_id,
            quarantine_id,
            self.db.read_only,
        )
    }

    pub fn quarantine_photos(&self, photo_ids: &[i64], reason: &str) -> EngineResult<AuditRunResult> {
        executor::quarantine_photos(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            photo_ids,
            reason,
            self.db.read_only,
        )
    }

    pub fn quarantine_rejected(&self, reason: &str) -> EngineResult<AuditRunResult> {
        executor::quarantine_rejected(
            &self.db.conn,
            &self.vault_root,
            &self.marker.quarantine_folder,
            reason,
            self.db.read_only,
        )
    }

    pub fn set_photo_curation(
        &self,
        photo_ids: &[i64],
        flag: Option<PhotoFlag>,
        rating: Option<u8>,
        color_label: Option<ColorLabel>,
    ) -> EngineResult<CurationUpdateResult> {
        curation::set_photo_curation(
            &self.db.conn,
            photo_ids,
            flag,
            rating,
            color_label,
            self.db.read_only,
        )
    }

    pub fn import_media(
        &self,
        source_paths: &[String],
        subfolder: Option<&str>,
        mode: ImportMode,
    ) -> EngineResult<ImportResult> {
        let res = importer::import_media(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            &self.marker.quarantine_folder,
            source_paths,
            subfolder,
            mode,
            self.db.read_only,
        )?;
        self.refresh_protection_notice();
        Ok(res)
    }

    pub fn import_media_with_progress<F>(
        &self,
        source_paths: &[String],
        subfolder: Option<&str>,
        mode: ImportMode,
        on_progress: F,
    ) -> EngineResult<ImportResult>
    where
        F: Fn(&str, u64, u64, &str) + Sync,
    {
        let res = importer::import_media_with_progress(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            &self.marker.quarantine_folder,
            source_paths,
            subfolder,
            mode,
            self.db.read_only,
            on_progress,
        )?;
        self.refresh_protection_notice();
        Ok(res)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn import_media_with_options<F>(
        &self,
        source_paths: &[String],
        subfolder: Option<&str>,
        mode: ImportMode,
        date_layout: Option<DateFolderLayout>,
        skip_exact_duplicates: bool,
        on_progress: F,
    ) -> EngineResult<ImportResult>
    where
        F: Fn(&str, u64, u64, &str) + Sync,
    {
        let res = importer::import_media_with_options(
            &self.db.conn,
            &self.vault_root,
            &self.marker.relative_media_root,
            &self.marker.quarantine_folder,
            source_paths,
            subfolder,
            mode,
            date_layout,
            skip_exact_duplicates,
            self.db.read_only,
            on_progress,
        )?;
        self.refresh_protection_notice();
        Ok(res)
    }

    pub fn list_collections(&self) -> EngineResult<Vec<CollectionInfo>> {
        curation::list_collections(&self.db.conn)
    }

    pub fn create_collection(&self, name: &str) -> EngineResult<CollectionInfo> {
        curation::create_collection(&self.db.conn, name, self.db.read_only)
    }

    pub fn delete_collection(&self, collection_id: i64) -> EngineResult<()> {
        curation::delete_collection(&self.db.conn, collection_id, self.db.read_only)
    }

    pub fn set_collection_photos(
        &self,
        collection_id: i64,
        photo_ids: &[i64],
        add: bool,
    ) -> EngineResult<u64> {
        curation::set_collection_photos(
            &self.db.conn,
            collection_id,
            photo_ids,
            add,
            self.db.read_only,
        )
    }

    pub fn list_years(&self) -> EngineResult<Vec<i32>> {
        curation::list_years(&self.db.conn)
    }

    pub fn list_months(&self) -> EngineResult<Vec<MonthBucket>> {
        curation::list_months(&self.db.conn)
    }

    /// Reads the portable persistent action history JSON from `vault/history.json`.
    /// Returns `"[]"` if the file does not exist or cannot be decoded as UTF-8.
    pub fn load_action_history(&self) -> EngineResult<String> {
        let path = self.vault_root.join("vault").join("history.json");
        match fs::read_to_string(&path) {
            Ok(s) if !s.trim().is_empty() => Ok(s),
            _ => Ok("[]".to_string()),
        }
    }

    /// Atomically persists the portable action history JSON to `vault/history.json`.
    pub fn save_action_history(&self, json: &str) -> EngineResult<()> {
        if self.db.read_only {
            return Ok(());
        }
        let vault_dir = self.vault_root.join("vault");
        fs::create_dir_all(&vault_dir)?;
        let tmp_path = vault_dir.join("history.json.tmp");
        let final_path = vault_dir.join("history.json");
        fs::write(&tmp_path, json.as_bytes())?;
        fs::rename(&tmp_path, &final_path)?;
        Ok(())
    }

    /// Checkpoints both `catalog.sqlite` and `vault/thumbs.sqlite` WAL journals and closes cached
    /// thumbnail reader handles so removable drives are safe to unplug.
    pub fn flush_vault(&self) -> EngineResult<()> {
        scanner::close_thumb_reader();
        if !self.db.read_only {
            checkpoint_wal(&self.db.conn);
            scanner::flush_thumbs_wal(&self.vault_root);
        }
        Ok(())
    }

    pub fn conn(&self) -> &rusqlite::Connection {
        &self.db.conn
    }
}

impl Drop for VaultEngine {
    fn drop(&mut self) {
        scanner::close_thumb_reader();
        if !self.db.read_only {
            checkpoint_wal(&self.db.conn);
            scanner::flush_thumbs_wal(&self.vault_root);
        }
    }
}
