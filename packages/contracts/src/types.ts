export type SortMode = 'tag_only' | 'move' | 'hybrid';

export type PhotoStatus = 'active' | 'quarantined' | 'missing';

export type PhotoFlag = 'unflagged' | 'pick' | 'reject';

export type ColorLabel = 'none' | 'red' | 'yellow' | 'green' | 'blue' | 'purple';

export type AutoCategory = 'photo' | 'video' | 'screenshot' | 'messaging' | 'document';

export type ImportMode = 'copy' | 'move';

export type DateFolderLayout = 'year_month' | 'year_month_day' | 'year' | 'custom';

export interface LinkedFolder {
  id: string;
  label: string;
  absPath: string;
  relToVault?: string;
  linkedAt?: string;
  available: boolean;
  excludedSubfolders?: string[];
}

export interface AutoBucketsSummary {
  photos: number;
  videos: number;
  screenshots: number;
  messaging: number;
  documents: number;
  blurryOrDark: number;
  exactDuplicates: number;
  nearDuplicates: number;
}

export type SortOrder =
  | 'date_desc'
  | 'date_asc'
  | 'name_asc'
  | 'name_desc'
  | 'rating_desc'
  | 'size_desc';

export type TagMatchMode = 'and' | 'or';

export type ErrorCode =
  | 'IO_CONFLICT'
  | 'READ_ONLY_VAULT'
  | 'MISSING_FILE'
  | 'INVALID_RULE'
  | 'DB_BUSY';

export interface IpcError {
  code: ErrorCode;
  message: string;
  relPath?: string;
  recoverable: boolean;
}

export interface PhotoRecord {
  id: number;
  sha256: string;
  phash: string;
  relPath: string;
  fileName: string;
  ext?: string;
  sizeBytes: number;
  takenAt?: string;
  width?: number;
  height?: number;
  status: PhotoStatus;
  flag: PhotoFlag;
  rating: number;
  colorLabel: ColorLabel;
  autoCategory: AutoCategory;
  isBlurry: boolean;
  isDark: boolean;
  sharpness?: number;
  brightness?: number;
  tags: string[];
  collectionIds?: number[];
}

export interface VaultStatus {
  vaultRoot: string;
  catalogPath: string;
  portable: boolean;
  readOnly: boolean;
  markerFound: boolean;
  relativeMediaRoot: string;
  quarantineFolder: string;
  totalPhotos: number;
  untaggedCount: number;
  quarantinedCount: number;
  missingCount: number;
  pickedCount: number;
  rejectedCount: number;
  ratedCount: number;
  totalBytes: number;
  reclaimableBytes: number;
  linkedFolders: LinkedFolder[];
  buckets: AutoBucketsSummary;
  walRecovered: boolean;
  warning?: string;
}

export interface ScanWarning {
  relPath: string;
  reason: string;
}

export interface ScanSummary {
  scannedFiles: number;
  added: number;
  updated: number;
  skippedUnchanged: number;
  markedMissing: number;
  corruptCount: number;
  warnings: ScanWarning[];
  durationMs: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
}

export interface TagInfo {
  id: number;
  name: string;
  parentId?: number;
  colorHex: string;
  shortcutKey?: string;
  count: number;
}

export interface FolderNode {
  path: string;
  name: string;
  count: number;
  modeBadge: string;
}

export interface SmartView {
  id: string;
  name: string;
  query: string;
  description: string;
}

export interface TagUpdateResult {
  updatedPhotos: number;
  addedLinks: number;
  removedLinks: number;
  xmpWritten: number;
  warnings: ScanWarning[];
}

export interface DryRunMoveItem {
  photoId: number;
  fromRelPath: string;
  toRelPath: string;
  addTags: string[];
  setColor?: ColorLabel;
  setFlag?: PhotoFlag;
  setRating?: number;
  collisionResolved: boolean;
  ruleId?: string;
}

export interface DryRunConflict {
  relPath: string;
  reason: string;
}

export interface DryRunReport {
  runId: string;
  dryRun: boolean;
  mode: SortMode;
  moves: DryRunMoveItem[];
  conflicts: DryRunConflict[];
  auditJsonPath?: string;
  auditCsvPath?: string;
}

export interface AuditRunResult {
  runId: string;
  dryRun: boolean;
  mode: SortMode;
  movedCount: number;
  taggedCount: number;
  revertedCount: number;
  rolledBack: boolean;
  conflicts: DryRunConflict[];
  auditJsonPath?: string;
  auditCsvPath?: string;
}

export interface DuplicateCluster {
  clusterId: string;
  kind: 'exact' | 'near';
  matchKey: string;
  maxHammingDistance: number;
  recommendedKeepId: number;
  photos: PhotoRecord[];
}

export interface DuplicateGroupsReport {
  phashThreshold: number;
  exactClusters: DuplicateCluster[];
  nearClusters: DuplicateCluster[];
  totalExactExtras: number;
  totalNearPairs: number;
}

export interface QuarantineComparisonGroup {
  groupId: string;
  kind: 'exact' | 'near';
  keptOriginal: PhotoRecord;
  duplicates: PhotoRecord[];
}

export interface QuarantineGroupsReport {
  phashThreshold: number;
  groups: QuarantineComparisonGroup[];
  unmatched: PhotoRecord[];
}

export interface SearchQuery {
  text?: string;
  includeTags: string[];
  includeTagsMode?: TagMatchMode;
  excludeTags: string[];
  folderPrefix?: string;
  status?: PhotoStatus;
  untaggedOnly?: boolean;
  flag?: PhotoFlag;
  minRating?: number;
  favoriteOnly?: boolean;
  colorLabels?: ColorLabel[];
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  cursorTakenAt?: string;
  cursorId?: number;
  collectionId?: number;
  autoCategory?: AutoCategory;
  autoCategories?: AutoCategory[];
  blurryOrDarkOnly?: boolean;
  orientation?: string;
  minSizeBytes?: number;
  sortBy?: SortOrder;
  offset?: number;
  limit?: number;
}

export interface MonthBucket {
  month: string;
  count: number;
  totalBytes: number;
  rejectedCount: number;
  favoriteCount: number;
}

export interface TagFacetCount {
  id: number;
  name: string;
  colorHex: string;
  count: number;
}

export interface SearchFacets {
  totalMatches: number;
  totalBytes: number;
  tagCounts: TagFacetCount[];
  activeDates: string[];
  categoryCounts?: Record<string, number>;
}

export type ExportLayout = 'single_folder' | 'by_tag' | 'by_date' | 'by_tag_and_date';

export interface ExportRequest {
  query?: SearchQuery;
  photoIds?: number[];
  destinationDir: string;
  layout: ExportLayout;
  preferredTags: string[];
}

export type GridGroupMode =
  | 'day'
  | 'month'
  | 'year'
  | 'tag'
  | 'type'
  | 'folder'
  | 'color'
  | 'wall'
  | 'flat';

export interface CurationUpdateResult {
  updatedPhotos: number;
}

export interface CollectionInfo {
  id: number;
  name: string;
  count: number;
}

export interface ImportResult {
  copiedCount: number;
  skippedCount: number;
  collisionRenamed: number;
  targetFolder: string;
  warnings: ScanWarning[];
  scan: ScanSummary;
}

export type OrganizePattern =
  | 'by_year'
  | 'by_year_month'
  | 'by_year_month_day'
  | 'by_tag'
  | 'by_year_tag'
  | 'custom_folder';

export interface OrganizeRequest {
  photoIds: number[];
  pattern: OrganizePattern;
  customFolder?: string;
  preferredTag?: string;
  exactTarget?: boolean;
  prefixDate?: boolean;
}

export interface YearStat {
  year: string;
  count: number;
  bytes: number;
}

export interface ExtStat {
  ext: string;
  count: number;
  bytes: number;
}

export interface CategoryStat {
  category: string;
  count: number;
  bytes: number;
}

export interface TagStat {
  id: number;
  name: string;
  colorHex: string;
  count: number;
  bytes: number;
}

export interface FolderStat {
  path: string;
  count: number;
  bytes: number;
}

export interface VaultAnalytics {
  totalPhotos: number;
  activePhotos: number;
  totalBytes: number;
  pickedCount: number;
  rejectedCount: number;
  unflaggedCount: number;
  taggedCount: number;
  untaggedCount: number;
  quarantinedCount: number;
  exactDuplicateExtras: number;
  exactDuplicateBytes: number;
  rejectedBytes: number;
  quarantinedBytes: number;
  blurryDarkCount: number;
  blurryDarkBytes: number;
  reclaimableBytes: number;
  earliestDate?: string;
  latestDate?: string;
  byYear: YearStat[];
  byExtension: ExtStat[];
  byCategory: CategoryStat[];
  topTags: TagStat[];
  topFolders: FolderStat[];
}

export interface SyncSampleItem {
  photoId: number;
  fileName: string;
  addedTags: string[];
  newRating?: number;
  newFlag?: PhotoFlag;
  newColor?: ColorLabel;
  addedCollections: string[];
}

export interface VaultSyncReport {
  sourceCatalogPath: string;
  dryRun: boolean;
  sourceTotalPhotos: number;
  matchedPhotos: number;
  unmatchedSourcePhotos: number;
  tagsToAdd: number;
  newTagNames: string[];
  ratingsUpdated: number;
  flagsUpdated: number;
  colorsUpdated: number;
  collectionsToAdd: number;
  newCollectionNames: string[];
  sampleMatches: SyncSampleItem[];
}

export interface ThumbGenResult {
  generated: number;
  existing: number;
  skipped: number;
  pruned: number;
  cacheBytes: number;
  durationMs: number;
}

export interface ExportResult {
  exportedCount: number;
  skippedCount: number;
  collisionRenamed: number;
  destinationDir: string;
  warnings: ScanWarning[];
}

export interface VaultTrashItem {
  trashRelPath: string;
  originalRelPath: string;
  fileName: string;
  sizeBytes: number;
  trashedAt: string;
}

export interface EmptyQuarantineResult {
  deletedCount: number;
  freedBytes: number;
  auditJsonPath?: string;
  trashDestination?: string;
  skippedLastCopy?: number;
  warnings: ScanWarning[];
}

export interface SafeEjectResult {
  vaultRoot: string;
  exeOnVault: boolean;
}

export interface ProgressPayload {
  task: string;
  phase: string;
  current: number;
  total: number;
  detail: string;
}

export interface RuleCondition {
  field: string;
  op: string;
  value: unknown;
}

export interface RuleConditions {
  all?: RuleCondition[];
  any?: RuleCondition[];
}

export interface RuleActions {
  add_tags: string[];
  set_color?: ColorLabel;
  set_flag?: PhotoFlag;
  set_rating?: number;
  move_template?: string;
  on_collision?: string;
}

export interface RuleDefinition {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  mode: SortMode;
  conditions: RuleConditions;
  actions: RuleActions;
}

export interface RuleConfigFile {
  version: number;
  vault_relative_media_root: string;
  quarantine_folder: string;
  rules: RuleDefinition[];
}
