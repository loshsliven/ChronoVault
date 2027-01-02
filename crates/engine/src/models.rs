use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortMode {
    TagOnly,
    Move,
    Hybrid,
}

impl SortMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            SortMode::TagOnly => "tag_only",
            SortMode::Move => "move",
            SortMode::Hybrid => "hybrid",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PhotoStatus {
    Active,
    Quarantined,
    Missing,
}

impl PhotoStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            PhotoStatus::Active => "active",
            PhotoStatus::Quarantined => "quarantined",
            PhotoStatus::Missing => "missing",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "quarantined" => PhotoStatus::Quarantined,
            "missing" => PhotoStatus::Missing,
            _ => PhotoStatus::Active,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PhotoFlag {
    #[default]
    Unflagged,
    Pick,
    Reject,
}

impl PhotoFlag {
    pub fn as_str(&self) -> &'static str {
        match self {
            PhotoFlag::Unflagged => "unflagged",
            PhotoFlag::Pick => "pick",
            PhotoFlag::Reject => "reject",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "pick" => PhotoFlag::Pick,
            "reject" => PhotoFlag::Reject,
            _ => PhotoFlag::Unflagged,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ColorLabel {
    #[default]
    None,
    Red,
    Yellow,
    Green,
    Blue,
    Purple,
}

impl ColorLabel {
    pub fn as_str(&self) -> &'static str {
        match self {
            ColorLabel::None => "none",
            ColorLabel::Red => "red",
            ColorLabel::Yellow => "yellow",
            ColorLabel::Green => "green",
            ColorLabel::Blue => "blue",
            ColorLabel::Purple => "purple",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "red" => ColorLabel::Red,
            "yellow" => ColorLabel::Yellow,
            "green" => ColorLabel::Green,
            "blue" => ColorLabel::Blue,
            "purple" => ColorLabel::Purple,
            _ => ColorLabel::None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AutoCategory {
    #[default]
    Photo,
    Video,
    Screenshot,
    Messaging,
    Document,
}

impl AutoCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            AutoCategory::Photo => "photo",
            AutoCategory::Video => "video",
            AutoCategory::Screenshot => "screenshot",
            AutoCategory::Messaging => "messaging",
            AutoCategory::Document => "document",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "video" => AutoCategory::Video,
            "screenshot" => AutoCategory::Screenshot,
            "messaging" => AutoCategory::Messaging,
            "document" => AutoCategory::Document,
            _ => AutoCategory::Photo,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ImportMode {
    #[default]
    Copy,
    Move,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum DateFolderLayout {
    #[default]
    YearMonth,
    YearMonthDay,
    Year,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedFolder {
    pub id: String,
    pub label: String,
    pub abs_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rel_to_vault: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_at: Option<String>,
    #[serde(default = "default_true")]
    pub available: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub excluded_subfolders: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBucketsSummary {
    pub photos: u64,
    #[serde(default)]
    pub videos: u64,
    pub screenshots: u64,
    pub messaging: u64,
    pub documents: u64,
    pub blurry_or_dark: u64,
    pub exact_duplicates: u64,
    pub near_duplicates: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    #[default]
    DateDesc,
    DateAsc,
    NameAsc,
    NameDesc,
    RatingDesc,
    SizeDesc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TagMatchMode {
    #[default]
    And,
    Or,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoRecord {
    pub id: i64,
    pub sha256: String,
    pub phash: String,
    pub rel_path: String,
    pub file_name: String,
    pub ext: String,
    pub size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taken_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    pub status: PhotoStatus,
    pub flag: PhotoFlag,
    pub rating: u8,
    pub color_label: ColorLabel,
    pub auto_category: AutoCategory,
    pub is_blurry: bool,
    pub is_dark: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sharpness: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub brightness: Option<f64>,
    pub tags: Vec<String>,
    #[serde(default)]
    pub collection_ids: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub vault_root: String,
    pub catalog_path: String,
    pub portable: bool,
    pub read_only: bool,
    pub marker_found: bool,
    pub relative_media_root: String,
    pub quarantine_folder: String,
    pub total_photos: u64,
    pub untagged_count: u64,
    pub quarantined_count: u64,
    pub missing_count: u64,
    pub picked_count: u64,
    pub rejected_count: u64,
    pub rated_count: u64,
    #[serde(default)]
    pub total_bytes: u64,
    #[serde(default)]
    pub reclaimable_bytes: u64,
    pub linked_folders: Vec<LinkedFolder>,
    pub buckets: AutoBucketsSummary,
    pub wal_recovered: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanWarning {
    pub rel_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub scanned_files: u64,
    pub added: u64,
    pub updated: u64,
    pub skipped_unchanged: u64,
    pub marked_missing: u64,
    pub corrupt_count: u64,
    pub warnings: Vec<ScanWarning>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default)]
    pub include_tags: Vec<String>,
    #[serde(default)]
    pub include_tags_mode: TagMatchMode,
    #[serde(default)]
    pub exclude_tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_prefix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<PhotoStatus>,
    #[serde(default)]
    pub untagged_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flag: Option<PhotoFlag>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_rating: Option<u8>,
    #[serde(default)]
    pub favorite_only: bool,
    #[serde(default)]
    pub color_labels: Vec<ColorLabel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor_taken_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collection_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_category: Option<AutoCategory>,
    #[serde(default)]
    pub auto_categories: Vec<AutoCategory>,
    #[serde(default)]
    pub blurry_or_dark_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orientation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_by: Option<SortOrder>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthBucket {
    pub month: String,
    pub count: u64,
    pub total_bytes: u64,
    pub rejected_count: u64,
    pub favorite_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagFacetCount {
    pub id: i64,
    pub name: String,
    pub color_hex: String,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchFacets {
    pub total_matches: u64,
    pub total_bytes: u64,
    pub tag_counts: Vec<TagFacetCount>,
    pub active_dates: Vec<String>,
    #[serde(default)]
    pub category_counts: std::collections::HashMap<String, u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ExportLayout {
    #[default]
    SingleFolder,
    ByTag,
    ByDate,
    ByTagAndDate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub query: Option<SearchQuery>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub photo_ids: Option<Vec<i64>>,
    pub destination_dir: String,
    #[serde(default)]
    pub layout: ExportLayout,
    #[serde(default)]
    pub preferred_tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurationUpdateResult {
    pub updated_photos: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionInfo {
    pub id: i64,
    pub name: String,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub copied_count: u64,
    pub skipped_count: u64,
    pub collision_renamed: u64,
    pub target_folder: String,
    pub warnings: Vec<ScanWarning>,
    pub scan: ScanSummary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrganizePattern {
    ByYear,
    ByYearMonth,
    ByYearMonthDay,
    ByTag,
    ByYearTag,
    CustomFolder,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizeRequest {
    #[serde(default)]
    pub photo_ids: Vec<i64>,
    pub pattern: OrganizePattern,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_folder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_tag: Option<String>,
    #[serde(default)]
    pub exact_target: bool,
    #[serde(default)]
    pub prefix_date: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearStat {
    pub year: String,
    pub count: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtStat {
    pub ext: String,
    pub count: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryStat {
    pub category: String,
    pub count: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagStat {
    pub id: i64,
    pub name: String,
    pub color_hex: String,
    pub count: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStat {
    pub path: String,
    pub count: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultAnalytics {
    pub total_photos: u64,
    pub active_photos: u64,
    pub total_bytes: u64,
    pub picked_count: u64,
    pub rejected_count: u64,
    pub unflagged_count: u64,
    pub tagged_count: u64,
    pub untagged_count: u64,
    pub quarantined_count: u64,
    pub exact_duplicate_extras: u64,
    pub exact_duplicate_bytes: u64,
    pub rejected_bytes: u64,
    pub quarantined_bytes: u64,
    pub blurry_dark_count: u64,
    pub blurry_dark_bytes: u64,
    pub reclaimable_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub earliest_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_date: Option<String>,
    pub by_year: Vec<YearStat>,
    pub by_extension: Vec<ExtStat>,
    pub by_category: Vec<CategoryStat>,
    pub top_tags: Vec<TagStat>,
    pub top_folders: Vec<FolderStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSampleItem {
    pub photo_id: i64,
    pub file_name: String,
    pub added_tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_rating: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_flag: Option<PhotoFlag>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_color: Option<ColorLabel>,
    pub added_collections: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncReport {
    pub source_catalog_path: String,
    pub dry_run: bool,
    pub source_total_photos: u64,
    pub matched_photos: u64,
    pub unmatched_source_photos: u64,
    pub tags_to_add: u64,
    pub new_tag_names: Vec<String>,
    pub ratings_updated: u64,
    pub flags_updated: u64,
    pub colors_updated: u64,
    pub collections_to_add: u64,
    pub new_collection_names: Vec<String>,
    pub sample_matches: Vec<SyncSampleItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbGenResult {
    pub generated: u64,
    pub existing: u64,
    pub skipped: u64,
    pub pruned: u64,
    pub cache_bytes: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub exported_count: u64,
    pub skipped_count: u64,
    pub collision_renamed: u64,
    pub destination_dir: String,
    pub warnings: Vec<ScanWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultTrashItem {
    pub trash_rel_path: String,
    pub original_rel_path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub trashed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmptyQuarantineResult {
    pub deleted_count: u64,
    pub freed_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit_json_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trash_destination: Option<String>,
    #[serde(default)]
    pub skipped_last_copy: u64,
    pub warnings: Vec<ScanWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPayload {
    pub task: String,
    pub phase: String,
    pub current: u64,
    pub total: u64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: u64,
    pub offset: u64,
    pub limit: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub id: i64,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<i64>,
    pub color_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut_key: Option<String>,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNode {
    pub path: String,
    pub name: String,
    pub count: u64,
    pub mode_badge: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagUpdateResult {
    pub updated_photos: u64,
    pub added_links: u64,
    pub removed_links: u64,
    pub xmp_written: u64,
    pub warnings: Vec<ScanWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DryRunMoveItem {
    pub photo_id: i64,
    pub from_rel_path: String,
    pub to_rel_path: String,
    pub add_tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_color: Option<ColorLabel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_flag: Option<PhotoFlag>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_rating: Option<u8>,
    pub collision_resolved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DryRunConflict {
    pub rel_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DryRunReport {
    pub run_id: String,
    pub dry_run: bool,
    pub mode: SortMode,
    pub moves: Vec<DryRunMoveItem>,
    pub conflicts: Vec<DryRunConflict>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit_json_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit_csv_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRunResult {
    pub run_id: String,
    pub dry_run: bool,
    pub mode: SortMode,
    pub moved_count: u64,
    pub tagged_count: u64,
    pub reverted_count: u64,
    pub rolled_back: bool,
    pub conflicts: Vec<DryRunConflict>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit_json_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit_csv_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateCluster {
    pub cluster_id: String,
    pub kind: String, // "exact" | "near"
    pub match_key: String,
    pub max_hamming_distance: u32,
    pub recommended_keep_id: i64,
    pub photos: Vec<PhotoRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroupsReport {
    pub phash_threshold: u32,
    pub exact_clusters: Vec<DuplicateCluster>,
    pub near_clusters: Vec<DuplicateCluster>,
    pub total_exact_extras: u64,
    pub total_near_pairs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineComparisonGroup {
    pub group_id: String,
    pub kind: String, // "exact" | "near"
    pub kept_original: PhotoRecord,
    pub duplicates: Vec<PhotoRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineGroupsReport {
    pub phash_threshold: u32,
    pub groups: Vec<QuarantineComparisonGroup>,
    pub unmatched: Vec<PhotoRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleConfigFile {
    pub version: u32,
    pub vault_relative_media_root: String,
    pub quarantine_folder: String,
    pub rules: Vec<RuleDefinition>,
}

impl Default for RuleConfigFile {
    fn default() -> Self {
        Self {
            version: 1,
            vault_relative_media_root: "Photos".to_string(),
            quarantine_folder: "_Duplicates_Quarantine".to_string(),
            rules: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleDefinition {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_priority")]
    pub priority: i32,
    pub mode: SortMode,
    pub conditions: RuleConditions,
    pub actions: RuleActions,
}

fn default_true() -> bool {
    true
}

fn default_priority() -> i32 {
    100
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RuleConditions {
    #[serde(default)]
    pub all: Vec<RuleCondition>,
    #[serde(default)]
    pub any: Vec<RuleCondition>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleCondition {
    pub field: String,
    pub op: String,
    pub value: Value,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RuleActions {
    #[serde(default)]
    pub add_tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_color: Option<ColorLabel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_flag: Option<PhotoFlag>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_rating: Option<u8>,
    #[serde(default)]
    pub move_template: Option<String>,
    #[serde(default = "default_collision_strategy")]
    pub on_collision: String,
}

fn default_collision_strategy() -> String {
    "suffix_hash_short".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultMarker {
    pub product: String,
    pub format_version: u32,
    pub portable: bool,
    pub relative_media_root: String,
    pub quarantine_folder: String,
    pub editing_enabled: bool,
    #[serde(default)]
    pub link_only: bool,
}

impl Default for VaultMarker {
    fn default() -> Self {
        Self {
            product: "ChronoVault".to_string(),
            format_version: 1,
            portable: true,
            relative_media_root: "Photos".to_string(),
            quarantine_folder: "_Duplicates_Quarantine".to_string(),
            editing_enabled: false,
            link_only: false,
        }
    }
}
