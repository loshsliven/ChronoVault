import type {
  AuditRunResult,
  AutoCategory,
  CollectionInfo,
  ColorLabel,
  CurationUpdateResult,
  DateFolderLayout,
  DryRunReport,
  DuplicateCluster,
  DuplicateGroupsReport,
  EmptyQuarantineResult,
  ExportRequest,
  ExportResult,
  FolderNode,
  ImportMode,
  ImportResult,
  IpcError,
  LinkedFolder,
  MonthBucket,
  OrganizeRequest,
  Page,
  PhotoFlag,
  PhotoRecord,
  ProgressPayload,
  QuarantineComparisonGroup,
  QuarantineGroupsReport,
  RuleConfigFile,
  SafeEjectResult,
  ScanSummary,
  SearchFacets,
  SearchQuery,
  SortMode,
  TagInfo,
  TagUpdateResult,
  ThumbGenResult,
  VaultAnalytics,
  VaultStatus,
  VaultSyncReport,
  VaultTrashItem,
} from '@chronovault/contracts';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ASSETS } from '../assets/assetMap';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

let cachedMediaServerBase = '';

export async function initMediaServerBase(): Promise<string> {
  if (!isTauriRuntime()) return '';
  if (cachedMediaServerBase) return cachedMediaServerBase;
  try {
    cachedMediaServerBase = await invoke<string>('get_media_server_base');
  } catch {
    cachedMediaServerBase = '';
  }
  return cachedMediaServerBase;
}

export function resolveVideoStreamUrl(
  vaultRoot: string,
  photo: PhotoRecord,
  linkedFolders: LinkedFolder[] = [],
): string {
  if (isTauriRuntime() && cachedMediaServerBase) {
    return `${cachedMediaServerBase}/stream?path=${encodeURIComponent(photo.relPath)}`;
  }
  return resolvePhotoFullUrl(vaultRoot, photo, linkedFolders);
}

interface AndroidBgBridge {
  start: (title: string, detail: string) => void;
  update: (title: string, detail: string, current: number, total: number) => void;
  stop: () => void;
  openUrl?: (url: string) => void;
  downloadApk?: (url: string, fileName: string, expectedSha256?: string) => void;
}

let androidBgRefCount = 0;

function getAndroidBgBridge(): AndroidBgBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { ChronoVaultAndroidBg?: AndroidBgBridge }).ChronoVaultAndroidBg;
  return bridge && typeof bridge.start === 'function' ? bridge : null;
}

async function withAndroidBackgroundService<T>(
  title: string,
  detail: string,
  task: () => Promise<T>,
): Promise<T> {
  const bridge = getAndroidBgBridge();
  if (bridge) {
    androidBgRefCount += 1;
    try {
      bridge.start(title, detail);
    } catch {
      // ignore bridge errors
    }
  }
  try {
    return await task();
  } finally {
    if (bridge) {
      androidBgRefCount = Math.max(0, androidBgRefCount - 1);
      if (androidBgRefCount === 0) {
        try {
          bridge.stop();
        } catch {
          // ignore bridge errors
        }
      }
    }
  }
}

export async function listenProgress(
  callback: (payload: ProgressPayload) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<ProgressPayload>('chronovault://progress', (event) => {
    const p = event.payload;
    if (androidBgRefCount > 0) {
      const bridge = getAndroidBgBridge();
      if (bridge) {
        try {
          bridge.update(
            p.phase || 'ChronoVault Indexing',
            p.detail || 'Processing media in background…',
            Math.max(0, Math.floor(p.current ?? 0)),
            Math.max(0, Math.floor(p.total ?? 0)),
          );
        } catch {
          // ignore
        }
      }
    }
    callback(p);
  });
}

const RASTER_EXT_SET = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const VIDEO_EXT_SET = new Set(['mp4', 'mov', 'm4v', 'webm', '3gp', 'avi', 'mkv']);

export function isVideoPhoto(photo: PhotoRecord): boolean {
  if (photo.autoCategory === 'video') return true;
  const ext = (photo.ext ?? photo.fileName.split('.').pop() ?? '').toLowerCase();
  return VIDEO_EXT_SET.has(ext);
}

export function resolvePhotoFullUrl(
  vaultRoot: string,
  photo: PhotoRecord,
  linkedFolders: LinkedFolder[] = [],
): string {
  if (photo.phash === 'corrupt' || photo.status === 'missing') {
    return ASSETS.placeholderFallback;
  }
  if (isTauriRuntime()) {
    // Local HTTP media server works reliably on Android (including /storage/emulated/0) and Desktop
    if (cachedMediaServerBase) {
      return `${cachedMediaServerBase}/stream?path=${encodeURIComponent(photo.relPath)}`;
    }
    if (photo.relPath.startsWith('@link/')) {
      const rest = photo.relPath.slice(6);
      const slash = rest.indexOf('/');
      if (slash > 0) {
        const linkId = rest.slice(0, slash);
        const sub = rest.slice(slash + 1);
        const link = linkedFolders.find((l) => l.id === linkId);
        if (link) {
          const clean = link.absPath.replace(/[\\/]+$/, '');
          const sep = clean.includes('\\') ? '\\' : '/';
          const relOs = sep === '\\' ? sub.replace(/\//g, '\\') : sub;
          return convertFileSrc(`${clean}${sep}${relOs}`);
        }
      }
    }
    const cleanRoot = vaultRoot.replace(/[\\/]+$/, '');
    const sep = cleanRoot.includes('\\') ? '\\' : '/';
    const relOs = sep === '\\' ? photo.relPath.replace(/\//g, '\\') : photo.relPath;
    return convertFileSrc(`${cleanRoot}${sep}${relOs}`);
  }
  return makePreviewDataUri(photo);
}

export function resolvePhotoPreviewUrl(
  vaultRoot: string,
  photo: PhotoRecord,
  linkedFolders: LinkedFolder[] = [],
  size: 800 | 1800 = 1800,
): string {
  if (photo.phash === 'corrupt' || photo.status === 'missing') {
    return ASSETS.placeholderFallback;
  }
  if (isTauriRuntime() && cachedMediaServerBase) {
    const ext = (photo.ext ?? photo.fileName.split('.').pop() ?? '').toLowerCase();
    if (RASTER_EXT_SET.has(ext) && photo.sha256 && photo.phash !== 'unsupported') {
      const key = photo.sha256.slice(0, 16);
      return `${cachedMediaServerBase}/preview/${key}?size=${size}&path=${encodeURIComponent(photo.relPath)}`;
    }
  }
  return resolvePhotoFullUrl(vaultRoot, photo, linkedFolders);
}

export function resolvePhotoThumbUrl(
  vaultRoot: string,
  photo: PhotoRecord,
  linkedFolders: LinkedFolder[] = [],
  _useFastThumbs = true,
  tileWidth?: number,
): string {
  if (photo.phash === 'corrupt' || photo.status === 'missing') {
    return ASSETS.placeholderFallback;
  }
  if (isTauriRuntime()) {
    const ext = (photo.ext ?? photo.fileName.split('.').pop() ?? '').toLowerCase();
    if (RASTER_EXT_SET.has(ext) && photo.sha256 && photo.phash !== 'unsupported') {
      if (tileWidth !== undefined && tileWidth > 200) {
        return resolvePhotoPreviewUrl(vaultRoot, photo, linkedFolders, 800);
      }
      const key = photo.sha256.slice(0, 16);
      if (cachedMediaServerBase) {
        return `${cachedMediaServerBase}/thumb/${key}?path=${encodeURIComponent(photo.relPath)}`;
      }
      const cleanRoot = vaultRoot.replace(/[\\/]+$/, '');
      const sep = cleanRoot.includes('\\') ? '\\' : '/';
      return convertFileSrc(`${cleanRoot}${sep}vault${sep}thumbs${sep}${key}.jpg`);
    }
  }
  return resolvePhotoFullUrl(vaultRoot, photo, linkedFolders);
}

function makePreviewDataUri(photo: PhotoRecord): string {
  const palette: Record<string, [string, string, string]> = {
    'receipt_2026_01.jpg': ['#263147', '#3b4e73', '#9db7e8'],
    'beach_01.jpg': ['#1b4965', '#62b6cb', '#f2cc8f'],
    'beach_01_exact_dup.jpg': ['#1b4965', '#62b6cb', '#f2cc8f'],
    'beach_01_near.jpg': ['#245673', '#72c2d4', '#f4d59f'],
    'untagged_note.png': ['#3a3622', '#706538', '#f5e6a3'],
    'mountain_sunset.jpg': ['#3d2344', '#a44a3f', '#f19c79'],
    'passport_scan_2026.png': ['#1d3557', '#457b9d', '#a8dadc'],
    'family_dinner_2025.jpg': ['#3b2c2a', '#8c5a4f', '#e6b89c'],
    'architecture_04.webp': ['#1f2933', '#3e4c59', '#9aa5b1'],
  };
  const [c1, c2, c3] = palette[photo.fileName] ?? ['#1d2432', '#33415c', '#7d92b8'];
  const label = photo.fileName.replace(/[<>&'"]/g, '');
  const dims = photo.width && photo.height ? `${photo.width}×${photo.height}` : 'RAW / Meta';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="330" viewBox="0 0 320 220">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="65%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="220" fill="url(#g)"/>
    <circle cx="248" cy="54" r="24" fill="${c3}" fill-opacity="0.65"/>
    <path d="M0 172 L95 108 L175 152 L245 96 L320 165 L320 220 L0 220 Z" fill="#0d1118" fill-opacity="0.38"/>
    <rect x="0" y="182" width="320" height="38" fill="#0b0d12" fill-opacity="0.58"/>
    <text x="12" y="200" fill="#eef2fa" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${label}</text>
    <text x="12" y="213" fill="#b4bfd4" font-family="monospace" font-size="9">${dims} · ${photo.status}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// =========================================================================
// Browser-preview fallback store
// =========================================================================
interface MockJournalEntry {
  photoId: number;
  fromRelPath: string;
  toRelPath: string;
  addedTags: string[];
  prevStatus: PhotoRecord['status'];
}

interface MockRun {
  runId: string;
  dryRun: boolean;
  mode: SortMode;
  moves: DryRunReport['moves'];
  journal: MockJournalEntry[];
}

interface MockCollection {
  id: number;
  name: string;
  photoIds: Set<number>;
}

const TAG_COLORS = [
  '#4F8EF7', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4',
  '#EC4899', '#84CC16', '#F97316', '#14B8A6', '#6366F1', '#EAB308',
  '#D946EF', '#22C55E', '#FB7185', '#0EA5E9', '#A855F7', '#FACC15',
  '#2DD4BF', '#F43F5E', '#38BDF8', '#C084FC', '#4ADE80', '#FB923C',
];

const MOCK_RULES: RuleConfigFile = {
  version: 1,
  vault_relative_media_root: 'Photos',
  quarantine_folder: '_Duplicates_Quarantine',
  rules: [
    {
      id: 'rule-receipts-2026',
      name: 'Receipts -> Label & Optional Archive',
      enabled: true,
      priority: 10,
      mode: 'hybrid',
      conditions: {
        all: [
          { field: 'filename', op: 'regex', value: '^(IMG_|SCAN_)?receipt' },
          { field: 'taken_year', op: 'eq', value: 2026 },
        ],
      },
      actions: {
        add_tags: ['Receipts', '2026', 'Tax'],
        move_template: '{yyyy}/{mm}/Receipts/{filename}',
        on_collision: 'suffix_hash_short',
      },
    },
  ],
};

function seedPhotos(): PhotoRecord[] {
  return [
    {
      id: 1,
      sha256: '4b91e08a7f112233445566778899aabbccddeeff00112233445566778899aa01',
      phash: 'a3b4c5d6e7f80910',
      relPath: '@link/demo-photos/2026/Receipts/receipt_2026_01.jpg',
      fileName: 'receipt_2026_01.jpg',
      ext: 'jpg',
      sizeBytes: 11479,
      takenAt: '2026-01-01T00:00:00Z',
      width: 240,
      height: 320,
      status: 'active',
      flag: 'unflagged',
      rating: 0,
      colorLabel: 'yellow',
      autoCategory: 'document',
      isBlurry: false,
      isDark: false,
      sharpness: 185,
      brightness: 210,
      tags: [],
    },
    {
      id: 2,
      sha256: '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b102',
      phash: 'f0e1d2c3b4a59687',
      relPath: '@link/demo-photos/2026/Vacation/beach_01.jpg',
      fileName: 'beach_01.jpg',
      ext: 'jpg',
      sizeBytes: 13171,
      takenAt: '2026-07-14T16:42:00Z',
      width: 256,
      height: 192,
      status: 'active',
      flag: 'pick',
      rating: 5,
      colorLabel: 'green',
      autoCategory: 'photo',
      isBlurry: false,
      isDark: false,
      sharpness: 240,
      brightness: 150,
      tags: ['Vacation', '2026', 'Favorites'],
    },
    {
      id: 3,
      sha256: '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b102',
      phash: 'f0e1d2c3b4a59687',
      relPath: '@link/demo-photos/2026/Vacation/beach_01_exact_dup.jpg',
      fileName: 'beach_01_exact_dup.jpg',
      ext: 'jpg',
      sizeBytes: 13171,
      takenAt: '2026-07-14T16:42:00Z',
      width: 256,
      height: 192,
      status: 'active',
      flag: 'reject',
      rating: 1,
      colorLabel: 'red',
      autoCategory: 'photo',
      isBlurry: false,
      isDark: false,
      sharpness: 240,
      brightness: 150,
      tags: ['Vacation'],
    },
    {
      id: 4,
      sha256: '1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c04',
      phash: 'f0e1d2c3b4a59686',
      relPath: '@link/demo-photos/2026/Vacation/beach_01_near.jpg',
      fileName: 'beach_01_near.jpg',
      ext: 'jpg',
      sizeBytes: 4912,
      takenAt: '2026-07-14T16:42:05Z',
      width: 256,
      height: 192,
      status: 'active',
      flag: 'unflagged',
      rating: 3,
      colorLabel: 'none',
      autoCategory: 'photo',
      isBlurry: true,
      isDark: false,
      sharpness: 18,
      brightness: 140,
      tags: ['Vacation'],
    },
    {
      id: 5,
      sha256: '7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a05',
      phash: '1234567890abcdef',
      relPath: '@link/demo-photos/2026/Notes/untagged_note.png',
      fileName: 'untagged_note.png',
      ext: 'png',
      sizeBytes: 550,
      takenAt: '2026-02-11T09:15:00Z',
      width: 180,
      height: 180,
      status: 'active',
      flag: 'unflagged',
      rating: 0,
      colorLabel: 'none',
      autoCategory: 'document',
      isBlurry: false,
      isDark: false,
      sharpness: 195,
      brightness: 225,
      tags: [],
    },
    {
      id: 6,
      sha256: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      phash: 'corrupt',
      relPath: '@link/demo-photos/2026/Notes/corrupt_placeholder.jpg',
      fileName: 'corrupt_placeholder.jpg',
      ext: 'jpg',
      sizeBytes: 50,
      takenAt: '2026-01-03T12:00:00Z',
      status: 'active',
      flag: 'reject',
      rating: 0,
      colorLabel: 'red',
      autoCategory: 'photo',
      isBlurry: false,
      isDark: false,
      tags: [],
    },
    {
      id: 7,
      sha256: 'aa223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: '55aa55aa33cc33cc',
      relPath: '@link/demo-photos/2026/03/Trips/mountain_sunset.jpg',
      fileName: 'mountain_sunset.jpg',
      ext: 'jpg',
      sizeBytes: 2483120,
      takenAt: '2026-03-19T18:22:00Z',
      width: 4032,
      height: 3024,
      status: 'active',
      flag: 'pick',
      rating: 5,
      colorLabel: 'blue',
      autoCategory: 'photo',
      isBlurry: false,
      isDark: false,
      sharpness: 310,
      brightness: 120,
      tags: ['Travel', '2026', 'Favorites'],
    },
    {
      id: 8,
      sha256: 'bb223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: '0f0f0f0f3333cccc',
      relPath: '@link/demo-photos/2026/01/Docs/passport_scan_2026.png',
      fileName: 'passport_scan_2026.png',
      ext: 'png',
      sizeBytes: 912440,
      takenAt: '2026-01-22T11:05:00Z',
      width: 1650,
      height: 2200,
      status: 'active',
      flag: 'unflagged',
      rating: 2,
      colorLabel: 'purple',
      autoCategory: 'document',
      isBlurry: false,
      isDark: false,
      sharpness: 210,
      brightness: 218,
      tags: ['Docs', '2026'],
    },
    {
      id: 9,
      sha256: 'cc223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: '9966aa55cc33f00f',
      relPath: '@link/demo-photos/2025/12/Family/family_dinner_2025.jpg',
      fileName: 'family_dinner_2025.jpg',
      ext: 'jpg',
      sizeBytes: 3102912,
      takenAt: '2025-12-25T19:45:00Z',
      width: 4032,
      height: 3024,
      status: 'active',
      flag: 'pick',
      rating: 4,
      colorLabel: 'green',
      autoCategory: 'photo',
      isBlurry: false,
      isDark: false,
      sharpness: 260,
      brightness: 112,
      tags: ['Family', '2025', 'Favorites'],
    },
    {
      id: 10,
      sha256: 'dd223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: 'c0c0a5a55a5a0f0f',
      relPath: '@link/demo-photos/2026/05/Architecture/architecture_04.webp',
      fileName: 'architecture_04.webp',
      ext: 'webp',
      sizeBytes: 1411200,
      takenAt: '2026-05-08T10:12:00Z',
      width: 3000,
      height: 2000,
      status: 'active',
      flag: 'unflagged',
      rating: 4,
      colorLabel: 'blue',
      autoCategory: 'screenshot',
      isBlurry: false,
      isDark: false,
      sharpness: 280,
      brightness: 130,
      tags: ['Architecture', '2026'],
    },
    {
      id: 11,
      sha256: 'ee223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: '0000000000000000',
      relPath: '@link/demo-photos/2026/07/Vacation/summer_drone_4k.mp4',
      fileName: 'summer_drone_4k.mp4',
      ext: 'mp4',
      sizeBytes: 148500000,
      takenAt: '2026-07-14T18:10:00Z',
      width: 3840,
      height: 2160,
      status: 'active',
      flag: 'pick',
      rating: 5,
      colorLabel: 'blue',
      autoCategory: 'video',
      isBlurry: false,
      isDark: false,
      tags: ['Vacation', '2026'],
    },
    {
      id: 12,
      sha256: 'ff223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
      phash: '0000000000000000',
      relPath: '@link/demo-photos/2026/12/Family/birthday_clip_hd.mov',
      fileName: 'birthday_clip_hd.mov',
      ext: 'mov',
      sizeBytes: 64200000,
      takenAt: '2026-12-18T20:05:00Z',
      width: 1920,
      height: 1080,
      status: 'active',
      flag: 'unflagged',
      rating: 0,
      colorLabel: 'none',
      autoCategory: 'video',
      isBlurry: false,
      isDark: false,
      tags: ['Family', '2026'],
    },
  ];
}

function hammingHex(a: string, b: string): number {
  if (a.length !== 16 || b.length !== 16 || a === 'corrupt' || b === 'corrupt') return 99;
  const va = BigInt(`0x${a}`);
  const vb = BigInt(`0x${b}`);
  let x = va ^ vb;
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

class MockVaultStore {
  vaultRoot = 'E:\\ChronoVault Portable';
  portable = true;
  readOnly = false;
  photos: PhotoRecord[] = seedPhotos();
  runs = new Map<string, MockRun>();
  collections: MockCollection[] = [
    { id: 1, name: 'Print Picks', photoIds: new Set([2, 7, 9]) },
    { id: 2, name: 'Tax & Docs 2026', photoIds: new Set([1, 8]) },
  ];
  linkedFolders: LinkedFolder[] = [
    {
      id: 'demo-photos',
      label: 'AllPhotos',
      absPath: 'E:\\AllPhotos',
      relToVault: '../AllPhotos',
      available: true,
    },
  ];
  rulesConfig: RuleConfigFile = MOCK_RULES;
  nextCollectionId = 3;
  extraTags: string[] = [];

  status(): VaultStatus {
    const active = this.photos.filter((p) => p.status === 'active');
    const dups = this.findDuplicates(8);
    const totalBytes = this.photos
      .filter((p) => p.status !== 'missing')
      .reduce((acc, p) => acc + p.sizeBytes, 0);
    const recIds = new Set<number>();
    let reclaimableBytes = 0;
    for (const p of this.photos) {
      if (p.status === 'quarantined' || (p.status === 'active' && p.flag === 'reject')) {
        recIds.add(p.id);
        reclaimableBytes += p.sizeBytes;
      }
    }
    for (const cl of dups.exactClusters) {
      for (const p of cl.photos) {
        if (p.id !== cl.recommendedKeepId && !recIds.has(p.id)) {
          recIds.add(p.id);
          reclaimableBytes += p.sizeBytes;
        }
      }
    }
    return {
      vaultRoot: this.vaultRoot,
      catalogPath: `${this.vaultRoot}/vault/catalog.sqlite`,
      portable: this.portable,
      readOnly: this.readOnly,
      markerFound: true,
      relativeMediaRoot: 'Photos',
      quarantineFolder: '_Duplicates_Quarantine',
      totalPhotos: this.photos.length,
      untaggedCount: active.filter((p) => p.tags.length === 0).length,
      quarantinedCount: this.photos.filter((p) => p.status === 'quarantined').length,
      missingCount: this.photos.filter((p) => p.status === 'missing').length,
      pickedCount: active.filter((p) => p.flag === 'pick').length,
      rejectedCount: active.filter((p) => p.flag === 'reject').length,
      ratedCount: active.filter((p) => p.rating > 0).length,
      totalBytes,
      reclaimableBytes,
      linkedFolders: this.linkedFolders,
      buckets: {
        photos: active.filter((p) => p.autoCategory === 'photo').length,
        videos: active.filter((p) => p.autoCategory === 'video').length,
        screenshots: active.filter((p) => p.autoCategory === 'screenshot').length,
        messaging: active.filter((p) => p.autoCategory === 'messaging').length,
        documents: active.filter((p) => p.autoCategory === 'document').length,
        blurryOrDark: active.filter((p) => p.isBlurry || p.isDark).length,
        exactDuplicates: dups.totalExactExtras,
        nearDuplicates: dups.totalNearPairs,
      },
      walRecovered: false,
    };
  }

  search(query: SearchQuery): Page<PhotoRecord> {
    const tokens = (query.text ?? '').trim().split(/\s+/).filter(Boolean);
    const incTags = new Set(query.includeTags.map((t) => t.toLowerCase()));
    const excTags = new Set(query.excludeTags.map((t) => t.toLowerCase()));
    const incFolders: string[] = [];
    const excFolders: string[] = [];
    const incTypes: AutoCategory[] = [...(query.autoCategories ?? [])];
    let favOnly = Boolean(query.favoriteOnly);
    const free: string[] = [];

    const parseType = (raw: string): AutoCategory | null => {
      if (['photo', 'photos', 'camera', 'img', 'image', 'images'].includes(raw)) return 'photo';
      if (['video', 'videos', 'vid', 'vids', 'movie', 'clip'].includes(raw)) return 'video';
      if (['screenshot', 'screenshots', 'screen', 'screens'].includes(raw)) return 'screenshot';
      if (['chat', 'whatsapp', 'telegram', 'viber', 'messaging', 'message'].includes(raw)) return 'messaging';
      if (['doc', 'docs', 'document', 'documents', 'scan', 'scans'].includes(raw)) return 'document';
      return null;
    };

    for (const tok of tokens) {
      const lower = tok.toLowerCase();
      if (lower.startsWith('-tag:')) excTags.add(lower.slice(5));
      else if (lower.startsWith('tag:')) incTags.add(lower.slice(4));
      else if (lower.startsWith('-folder:')) excFolders.push(lower.slice(8));
      else if (lower.startsWith('folder:')) incFolders.push(lower.slice(7));
      else if (lower.startsWith('type:')) {
        for (const part of lower.slice(5).split(',')) {
          const t = parseType(part.trim());
          if (t && !incTypes.includes(t)) incTypes.push(t);
        }
      } else if (['is:fav', 'is:favorite', 'is:favourite', 'fav:true', 'fav:1'].includes(lower)) {
        favOnly = true;
      } else free.push(lower);
    }

    const mode = query.includeTagsMode ?? 'and';
    const prefix = (query.folderPrefix ?? '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const col = query.collectionId
      ? this.collections.find((c) => c.id === query.collectionId)
      : undefined;

    const matched = this.photos.filter((p) => {
      if (query.status && p.status !== query.status) return false;
      if (query.untaggedOnly && p.tags.length > 0) return false;
      if (query.flag && p.flag !== query.flag) return false;
      if (favOnly && p.rating <= 0) return false;
      if (query.minRating && p.rating < query.minRating) return false;
      if (query.colorLabels && query.colorLabels.length > 0 && !query.colorLabels.includes(p.colorLabel)) return false;
      if (query.year && !(p.takenAt ?? '').startsWith(String(query.year))) return false;
      if (query.dateFrom && (!p.takenAt || p.takenAt.slice(0, 10) < query.dateFrom)) return false;
      if (query.dateTo && (!p.takenAt || p.takenAt.slice(0, 10) > query.dateTo)) return false;
      if (col && !col.photoIds.has(p.id)) return false;
      if (query.autoCategory && p.autoCategory !== query.autoCategory) return false;
      if (incTypes.length > 0 && !incTypes.includes(p.autoCategory)) return false;
      if (query.blurryOrDarkOnly && !(p.isBlurry || p.isDark)) return false;
      if (query.minSizeBytes && p.sizeBytes < query.minSizeBytes) return false;

      const relLower = p.relPath.toLowerCase();
      if (prefix && !relLower.startsWith(prefix)) return false;
      if (incFolders.length && !incFolders.every((f) => relLower.includes(f))) return false;
      if (excFolders.some((f) => relLower.includes(f))) return false;
      if (free.length) {
        const hay = `${p.relPath} ${p.fileName} ${p.tags.join(' ')}`.toLowerCase();
        if (!free.every((term) => hay.includes(term))) return false;
      }
      const pTags = new Set(p.tags.map((t) => t.toLowerCase()));
      if (incTags.size > 0) {
        const arr = Array.from(incTags);
        const ok = mode === 'or' ? arr.some((t) => pTags.has(t)) : arr.every((t) => pTags.has(t));
        if (!ok) return false;
      }
      if (Array.from(excTags).some((t) => pTags.has(t))) return false;
      return true;
    });

    const sortBy = query.sortBy ?? 'date_desc';
    matched.sort((a, b) => {
      if (sortBy === 'date_asc') return (a.takenAt ?? '').localeCompare(b.takenAt ?? '');
      if (sortBy === 'name_asc') return a.fileName.localeCompare(b.fileName);
      if (sortBy === 'name_desc') return b.fileName.localeCompare(a.fileName);
      if (sortBy === 'rating_desc') return b.rating - a.rating || (b.takenAt ?? '').localeCompare(a.takenAt ?? '');
      if (sortBy === 'size_desc') return b.sizeBytes - a.sizeBytes;
      return (b.takenAt ?? '').localeCompare(a.takenAt ?? '');
    });

    const offset = query.offset ?? 0;
    const limit = query.limit ?? 500;
    return {
      items: matched.slice(offset, offset + limit),
      total: matched.length,
      offset,
      limit,
    };
  }

  listTags(): TagInfo[] {
    const counts = new Map<string, number>();
    for (const extra of this.extraTags) {
      counts.set(extra, 0);
    }
    for (const p of this.photos) {
      for (const t of p.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count], idx) => ({
        id: idx + 1,
        name,
        colorHex: TAG_COLORS[idx % TAG_COLORS.length],
        shortcutKey: idx < 9 ? String(idx + 1) : undefined,
        count,
      }));
  }

  listFolders(): FolderNode[] {
    const map = new Map<string, number>();
    for (const p of this.photos) {
      const idx = p.relPath.lastIndexOf('/');
      const dir = idx === -1 ? '.' : p.relPath.slice(0, idx);
      if (dir === '.') {
        map.set('.', (map.get('.') ?? 0) + 1);
      } else {
        let acc = '';
        for (const seg of dir.split('/')) {
          acc = acc ? `${acc}/${seg}` : seg;
          map.set(acc, (map.get(acc) ?? 0) + 1);
        }
      }
    }
    const labels = new Map(this.linkedFolders.map((l) => [l.id, l.label]));
    return Array.from(map.entries())
      .filter(([path]) => path !== '@link')
      .map(([path, count]) => {
        if (path.startsWith('@link/')) {
          const rest = path.slice(6);
          const slash = rest.indexOf('/');
          const id = slash >= 0 ? rest.slice(0, slash) : rest;
          const sub = slash >= 0 ? rest.slice(slash + 1) : '';
          const label = labels.get(id) ?? id;
          const name = sub ? sub.split('/').pop() ?? sub : label;
          return {
            sortKey: (sub ? `${label}/${sub}` : label).toLowerCase(),
            node: {
              path,
              name,
              count,
              modeBadge: this.readOnly ? 'Read-Only' : 'Linked',
            },
          };
        }
        return {
          sortKey: path.toLowerCase(),
          node: {
            path,
            name: path === '.' ? '/ (root)' : path.split('/').pop() ?? path,
            count,
            modeBadge: this.readOnly ? 'Read-Only' : 'Linked',
          },
        };
      })
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map((x) => x.node);
  }

  setTags(photoIds: number[], addTags: string[], removeTags: string[], syncXmp: boolean): TagUpdateResult {
    let addedLinks = 0;
    let removedLinks = 0;
    for (const pid of photoIds) {
      const p = this.photos.find((item) => item.id === pid);
      if (!p) continue;
      const lowerSet = new Set(p.tags.map((t) => t.toLowerCase()));
      for (const t of addTags) {
        const clean = t.trim();
        if (clean && !lowerSet.has(clean.toLowerCase())) {
          p.tags.push(clean);
          lowerSet.add(clean.toLowerCase());
          addedLinks++;
        }
      }
      const remLower = new Set(removeTags.map((t) => t.toLowerCase()));
      const before = p.tags.length;
      p.tags = p.tags.filter((t) => !remLower.has(t.toLowerCase()));
      removedLinks += before - p.tags.length;
    }
    return {
      updatedPhotos: photoIds.length,
      addedLinks,
      removedLinks,
      xmpWritten: syncXmp ? photoIds.length : 0,
      warnings: [],
    };
  }

  setCuration(
    photoIds: number[],
    flag?: PhotoFlag,
    rating?: number,
    colorLabel?: ColorLabel,
  ): CurationUpdateResult {
    for (const pid of photoIds) {
      const p = this.photos.find((item) => item.id === pid);
      if (!p) continue;
      if (flag !== undefined) p.flag = flag;
      if (rating !== undefined) p.rating = rating;
      if (colorLabel !== undefined) p.colorLabel = colorLabel;
    }
    return { updatedPhotos: photoIds.length };
  }

  importMedia(sourcePaths: string[], subfolder?: string): ImportResult {
    const targetFolder = `Photos/${(subfolder ?? '').trim() || 'Imported'}`;
    let copiedCount = 0;
    for (const raw of sourcePaths) {
      const name = raw.split(/[\\/]/).pop() || `import_${Date.now()}.jpg`;
      const id = Math.max(0, ...this.photos.map((p) => p.id)) + 1;
      this.photos.push({
        id,
        sha256: `${id.toString(16).padStart(8, '0')}aabbccddeeff00112233445566778899aabbccddeeff0011223344556677`,
        phash: `aa${id.toString(16).padStart(14, '0')}`,
        relPath: `${targetFolder}/${name}`,
        fileName: name,
        ext: name.split('.').pop()?.toLowerCase() ?? 'jpg',
        sizeBytes: 245000,
        takenAt: new Date().toISOString(),
        width: 1920,
        height: 1280,
        status: 'active',
        flag: 'unflagged',
        rating: 0,
        colorLabel: 'none',
        autoCategory: 'photo',
        isBlurry: false,
        isDark: false,
        tags: [],
      });
      copiedCount++;
    }
    return {
      copiedCount,
      skippedCount: 0,
      collisionRenamed: 0,
      targetFolder,
      warnings: [],
      scan: {
        scannedFiles: this.photos.length,
        added: copiedCount,
        updated: 0,
        skippedUnchanged: this.photos.length - copiedCount,
        markedMissing: 0,
        corruptCount: 0,
        warnings: [],
        durationMs: 28,
      },
    };
  }

  dryRun(mode: SortMode): DryRunReport {
    const runId = `dry-${Date.now().toString(36)}`;
    const occupied = new Set(this.photos.map((p) => p.relPath.toLowerCase()));
    const moves: DryRunReport['moves'] = [];

    for (const p of this.photos) {
      if (p.status !== 'active') continue;
      const isReceipt2026 = /^(IMG_|SCAN_)?receipt/i.test(p.fileName) && (p.takenAt ?? '').startsWith('2026');
      if (!isReceipt2026) continue;
      const addTags = mode === 'move' ? [] : ['Receipts', '2026', 'Tax'].filter((t) => !p.tags.includes(t));
      let toRelPath = p.relPath;
      let collisionResolved = false;
      if (mode === 'move' || mode === 'hybrid') {
        const desired = `Photos/2026/01/Receipts/${p.fileName}`;
        if (desired.toLowerCase() !== p.relPath.toLowerCase()) {
          if (occupied.has(desired.toLowerCase())) {
            const dot = desired.lastIndexOf('.');
            toRelPath = `${desired.slice(0, dot)}_${p.sha256.slice(0, 8)}${desired.slice(dot)}`;
            collisionResolved = true;
          } else {
            toRelPath = desired;
          }
          occupied.add(toRelPath.toLowerCase());
        }
      }
      if (toRelPath !== p.relPath || addTags.length > 0) {
        moves.push({
          photoId: p.id,
          fromRelPath: p.relPath,
          toRelPath,
          addTags,
          collisionResolved,
          ruleId: 'rule-receipts-2026',
        });
      }
    }

    this.runs.set(runId, { runId, dryRun: true, mode, moves, journal: [] });
    return {
      runId,
      dryRun: true,
      mode,
      moves,
      conflicts: [],
      auditJsonPath: `vault/logs/${runId}.json`,
      auditCsvPath: `vault/logs/${runId}.csv`,
    };
  }

  apply(runId: string, confirmMoves: boolean): AuditRunResult {
    const plan = this.runs.get(runId);
    if (!plan) {
      throw { code: 'INVALID_RULE', message: `Run ${runId} not found`, recoverable: true } satisfies IpcError;
    }
    if (plan.moves.some((m) => m.fromRelPath !== m.toRelPath) && !confirmMoves) {
      throw { code: 'INVALID_RULE', message: 'Confirm moves before applying', recoverable: true } satisfies IpcError;
    }
    const journal: MockJournalEntry[] = [];
    let movedCount = 0;
    let taggedCount = 0;
    for (const m of plan.moves) {
      const p = this.photos.find((item) => item.id === m.photoId);
      if (!p) continue;
      const entry: MockJournalEntry = {
        photoId: p.id,
        fromRelPath: p.relPath,
        toRelPath: m.toRelPath,
        addedTags: [],
        prevStatus: p.status,
      };
      if (m.toRelPath !== p.relPath) {
        p.relPath = m.toRelPath;
        p.fileName = m.toRelPath.split('/').pop() ?? p.fileName;
        movedCount++;
      }
      for (const t of m.addTags) {
        if (!p.tags.includes(t)) {
          p.tags.push(t);
          entry.addedTags.push(t);
          taggedCount++;
        }
      }
      journal.push(entry);
    }
    const applyId = `apply-${Date.now().toString(36)}`;
    this.runs.set(applyId, { runId: applyId, dryRun: false, mode: plan.mode, moves: plan.moves, journal });
    return {
      runId: applyId,
      dryRun: false,
      mode: plan.mode,
      movedCount,
      taggedCount,
      revertedCount: 0,
      rolledBack: false,
      conflicts: [],
      auditJsonPath: `vault/logs/${applyId}.json`,
      auditCsvPath: `vault/logs/${applyId}.csv`,
    };
  }

  quarantine(photoIds: number[]): AuditRunResult {
    const journal: MockJournalEntry[] = [];
    const moves: DryRunReport['moves'] = [];
    for (const pid of photoIds) {
      const p = this.photos.find((item) => item.id === pid);
      if (!p || p.status === 'quarantined') continue;
      const target = `_Duplicates_Quarantine/${p.fileName}`;
      journal.push({
        photoId: p.id,
        fromRelPath: p.relPath,
        toRelPath: target,
        addedTags: [],
        prevStatus: p.status,
      });
      moves.push({
        photoId: p.id,
        fromRelPath: p.relPath,
        toRelPath: target,
        addTags: [],
        collisionResolved: false,
        ruleId: 'quarantine',
      });
      p.relPath = target;
      p.status = 'quarantined';
    }
    const runId = `quar-${Date.now().toString(36)}`;
    this.runs.set(runId, { runId, dryRun: false, mode: 'move', moves, journal });
    return {
      runId,
      dryRun: false,
      mode: 'move',
      movedCount: journal.length,
      taggedCount: 0,
      revertedCount: 0,
      rolledBack: false,
      conflicts: [],
      auditJsonPath: `vault/logs/${runId}.json`,
      auditCsvPath: `vault/logs/${runId}.csv`,
    };
  }

  undo(runId: string): AuditRunResult {
    const run = this.runs.get(runId);
    if (!run || run.dryRun) {
      throw { code: 'INVALID_RULE', message: `Run ${runId} cannot be reverted`, recoverable: true } satisfies IpcError;
    }
    let revertedCount = 0;
    for (const entry of [...run.journal].reverse()) {
      const p = this.photos.find((item) => item.id === entry.photoId);
      if (!p) continue;
      p.relPath = entry.fromRelPath;
      p.fileName = entry.fromRelPath.split('/').pop() ?? p.fileName;
      p.status = entry.prevStatus;
      if (entry.addedTags.length) {
        const rem = new Set(entry.addedTags);
        p.tags = p.tags.filter((t) => !rem.has(t));
      }
      revertedCount++;
    }
    return {
      runId: `undo-${Date.now().toString(36)}`,
      dryRun: false,
      mode: run.mode,
      movedCount: 0,
      taggedCount: 0,
      revertedCount,
      rolledBack: false,
      conflicts: [],
    };
  }

  findDuplicates(phashThreshold: number): DuplicateGroupsReport {
    const active = this.photos.filter((p) => p.status === 'active');
    const bySha = new Map<string, PhotoRecord[]>();
    for (const p of active) {
      const list = bySha.get(p.sha256) ?? [];
      list.push(p);
      bySha.set(p.sha256, list);
    }
    const exactClusters: DuplicateCluster[] = [];
    let totalExactExtras = 0;
    for (const [sha, group] of bySha.entries()) {
      if (group.length > 1) {
        totalExactExtras += group.length - 1;
        exactClusters.push({
          clusterId: `exact-${sha.slice(0, 16)}`,
          kind: 'exact',
          matchKey: sha,
          maxHammingDistance: 0,
          recommendedKeepId: group[0].id,
          photos: group,
        });
      }
    }

    const reps = Array.from(bySha.values())
      .map((g) => g[0])
      .filter((p) => p.phash !== 'corrupt' && p.phash.length === 16);
    const nearClusters: DuplicateCluster[] = [];
    let totalNearPairs = 0;
    const used = new Set<number>();
    for (let i = 0; i < reps.length; i++) {
      if (used.has(reps[i].id)) continue;
      const group = [reps[i]];
      let maxD = 0;
      for (let j = i + 1; j < reps.length; j++) {
        if (used.has(reps[j].id)) continue;
        const d = hammingHex(reps[i].phash, reps[j].phash);
        if (d <= phashThreshold) {
          group.push(reps[j]);
          used.add(reps[j].id);
          totalNearPairs++;
          if (d > maxD) maxD = d;
        }
      }
      if (group.length > 1) {
        used.add(reps[i].id);
        const minId = Math.min(...group.map((p) => p.id));
        nearClusters.push({
          clusterId: `near-${minId}`,
          kind: 'near',
          matchKey: reps[i].phash,
          maxHammingDistance: maxD,
          recommendedKeepId: group[0].id,
          photos: group,
        });
      }
    }

    return {
      phashThreshold,
      exactClusters,
      nearClusters,
      totalExactExtras,
      totalNearPairs,
    };
  }
}

const mockStore = new MockVaultStore();

export const cvClient = {
  async mountVault(vaultRoot: string, portable: boolean): Promise<VaultStatus> {
    if (isTauriRuntime()) {
      return invoke<VaultStatus>('mount_vault', { vaultRoot, portable });
    }
    mockStore.vaultRoot = vaultRoot || 'E:\\ChronoVault Portable';
    mockStore.portable = portable;
    return mockStore.status();
  },

  async getVaultStatus(): Promise<VaultStatus> {
    if (isTauriRuntime()) {
      return invoke<VaultStatus>('get_vault_status');
    }
    return mockStore.status();
  },

  async scanVault(vaultRoot: string, incremental: boolean): Promise<ScanSummary> {
    if (isTauriRuntime()) {
      return withAndroidBackgroundService(
        'ChronoVault Indexing',
        'Linking & analyzing photos in background…',
        () => invoke<ScanSummary>('scan_vault', { vaultRoot, incremental }),
      );
    }
    const corrupt = mockStore.photos.filter((p) => p.phash === 'corrupt');
    return {
      scannedFiles: mockStore.photos.length,
      added: 0,
      updated: incremental ? 0 : mockStore.photos.length,
      skippedUnchanged: incremental ? mockStore.photos.length : 0,
      markedMissing: 0,
      corruptCount: corrupt.length,
      warnings: corrupt.map((c) => ({
        relPath: c.relPath,
        reason: 'Unreadable/corrupt image; using placeholder_fallback.png',
      })),
      durationMs: 42,
    };
  },

  async searchPhotos(query: SearchQuery): Promise<Page<PhotoRecord>> {
    if (isTauriRuntime()) {
      return invoke<Page<PhotoRecord>>('search_photos', { query });
    }
    return mockStore.search(query);
  },

  async listTags(): Promise<TagInfo[]> {
    if (isTauriRuntime()) {
      return invoke<TagInfo[]>('list_tags');
    }
    return mockStore.listTags();
  },

  async listFolders(): Promise<FolderNode[]> {
    if (isTauriRuntime()) {
      return invoke<FolderNode[]>('list_folders');
    }
    return mockStore.listFolders();
  },

  async getRules(): Promise<RuleConfigFile> {
    if (isTauriRuntime()) {
      return invoke<RuleConfigFile>('get_rules');
    }
    return mockStore.rulesConfig;
  },

  async saveRules(config: RuleConfigFile): Promise<RuleConfigFile> {
    if (isTauriRuntime()) {
      return invoke<RuleConfigFile>('save_rules', { config });
    }
    mockStore.rulesConfig = config;
    return config;
  },

  async linkFolders(paths: string[]): Promise<LinkedFolder[]> {
    if (isTauriRuntime()) {
      return invoke<LinkedFolder[]>('link_folders', { paths });
    }
    for (const p of paths) {
      const id = `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const label = p.split(/[\\/]/).pop() || p;
      mockStore.linkedFolders.push({ id, label, absPath: p, available: true });
    }
    return mockStore.linkedFolders;
  },

  async unlinkFolder(linkId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('unlink_folder', { linkId });
    }
    mockStore.linkedFolders = mockStore.linkedFolders.filter((l) => l.id !== linkId);
    const prefix = `@link/${linkId}/`;
    mockStore.photos = mockStore.photos.filter((p) => !p.relPath.startsWith(prefix));
  },

  async unlinkSubfolder(folderRelPath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('unlink_subfolder', { folderRelPath });
    }
    const clean = folderRelPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const rest = clean.startsWith('@link/') ? clean.slice(6) : '';
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) {
      if (rest) return this.unlinkFolder(rest);
      return;
    }
    const linkId = rest.slice(0, slashIdx);
    const sub = rest.slice(slashIdx + 1);
    const lf = mockStore.linkedFolders.find((l) => l.id === linkId);
    if (lf) {
      const prev = lf.excludedSubfolders ?? [];
      if (!prev.some((s) => s.toLowerCase() === sub.toLowerCase())) {
        lf.excludedSubfolders = [...prev, sub].sort();
      }
    }
    const prefix = `${clean}/`;
    mockStore.photos = mockStore.photos.filter((p) => !p.relPath.startsWith(prefix));
  },

  async restoreSubfolder(linkId: string, subPath: string): Promise<LinkedFolder[]> {
    if (isTauriRuntime()) {
      return invoke<LinkedFolder[]>('restore_subfolder', { linkId, subPath });
    }
    const lf = mockStore.linkedFolders.find((l) => l.id === linkId);
    if (lf && lf.excludedSubfolders) {
      lf.excludedSubfolders = lf.excludedSubfolders.filter(
        (s) => s.toLowerCase() !== subPath.toLowerCase(),
      );
    }
    return mockStore.linkedFolders;
  },

  async openExternalUrl(url: string): Promise<void> {
    const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
    if (isAndroid) {
      const bridge = getAndroidBgBridge();
      if (bridge && /\.apk(\?.*)?$/i.test(url) && typeof bridge.downloadApk === 'function') {
        const cleanPath = url.split('?')[0];
        const fileName = cleanPath.substring(cleanPath.lastIndexOf('/') + 1) || 'ChronoVault-update.apk';
        bridge.downloadApk(url, fileName);
        return;
      }
      if (bridge && typeof bridge.openUrl === 'function') {
        bridge.openUrl(url);
        return;
      }
    }
    if (isTauriRuntime() && !isAndroid) {
      await invoke<void>('open_external_url', { url });
      return;
    }
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },

  async openInFileExplorer(relPath?: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('open_in_file_explorer', { relPath: relPath ?? null });
    }
    // Browser preview fallback: no-op
    console.info('[Browser Preview] Would open folder in Explorer:', relPath || mockStore.vaultRoot);
  },

  async setPhotoTags(
    photoIds: number[],
    addTags: string[],
    removeTags: string[],
    syncXmp: boolean,
  ): Promise<TagUpdateResult> {
    if (isTauriRuntime()) {
      return invoke<TagUpdateResult>('set_photo_tags', {
        photoIds,
        addTags,
        removeTags,
        syncXmp,
      });
    }
    return mockStore.setTags(photoIds, addTags, removeTags, syncXmp);
  },

  async setPhotoCuration(
    photoIds: number[],
    flag?: PhotoFlag,
    rating?: number,
    colorLabel?: ColorLabel,
  ): Promise<CurationUpdateResult> {
    if (isTauriRuntime()) {
      return invoke<CurationUpdateResult>('set_photo_curation', {
        photoIds,
        flag: flag ?? null,
        rating: rating ?? null,
        colorLabel: colorLabel ?? null,
      });
    }
    return mockStore.setCuration(photoIds, flag, rating, colorLabel);
  },

  async importMedia(
    sourcePaths: string[],
    subfolder?: string,
    mode: ImportMode = 'copy',
    dateLayout?: DateFolderLayout,
    skipExactDuplicates = true,
  ): Promise<ImportResult> {
    if (isTauriRuntime()) {
      return withAndroidBackgroundService(
        'ChronoVault Import',
        'Importing media in background…',
        () =>
          invoke<ImportResult>('import_media', {
            sourcePaths,
            subfolder: subfolder ?? null,
            mode,
            dateLayout: dateLayout ?? null,
            skipExactDuplicates,
          }),
      );
    }
    return mockStore.importMedia(sourcePaths, subfolder);
  },

  async listCollections(): Promise<CollectionInfo[]> {
    if (isTauriRuntime()) {
      return invoke<CollectionInfo[]>('list_collections');
    }
    return mockStore.collections.map((c) => ({
      id: c.id,
      name: c.name,
      count: c.photoIds.size,
    }));
  },

  async createCollection(name: string): Promise<CollectionInfo> {
    if (isTauriRuntime()) {
      return invoke<CollectionInfo>('create_collection', { name });
    }
    const existing = mockStore.collections.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    if (existing) return { id: existing.id, name: existing.name, count: existing.photoIds.size };
    const col: MockCollection = { id: mockStore.nextCollectionId++, name: name.trim(), photoIds: new Set() };
    mockStore.collections.push(col);
    return { id: col.id, name: col.name, count: 0 };
  },

  async deleteCollection(collectionId: number): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_collection', { collectionId });
    }
    mockStore.collections = mockStore.collections.filter((c) => c.id !== collectionId);
  },

  async setCollectionPhotos(collectionId: number, photoIds: number[], add: boolean): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('set_collection_photos', { collectionId, photoIds, add });
    }
    const col = mockStore.collections.find((c) => c.id === collectionId);
    if (!col) return 0;
    for (const id of photoIds) {
      if (add) col.photoIds.add(id);
      else col.photoIds.delete(id);
    }
    return photoIds.length;
  },

  async listYears(): Promise<number[]> {
    if (isTauriRuntime()) {
      return invoke<number[]>('list_years');
    }
    const yrs = new Set<number>();
    for (const p of mockStore.photos) {
      const y = Number((p.takenAt ?? '').slice(0, 4));
      if (y >= 1970 && y <= 2100) yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  },

  async listMonths(): Promise<MonthBucket[]> {
    if (isTauriRuntime()) {
      return invoke<MonthBucket[]>('list_months');
    }
    const map = new Map<string, MonthBucket>();
    for (const p of mockStore.photos) {
      if (p.status !== 'active' || !p.takenAt || p.takenAt.length < 7) continue;
      const ym = p.takenAt.slice(0, 7);
      const cur = map.get(ym) ?? {
        month: ym,
        count: 0,
        totalBytes: 0,
        rejectedCount: 0,
        favoriteCount: 0,
      };
      cur.count += 1;
      cur.totalBytes += p.sizeBytes;
      if (p.flag === 'reject') cur.rejectedCount += 1;
      if (p.rating > 0) cur.favoriteCount += 1;
      map.set(ym, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  },

  async runDryRun(mode: SortMode, ruleIds?: string[]): Promise<DryRunReport> {
    if (isTauriRuntime()) {
      return invoke<DryRunReport>('run_dry_run', { mode, ruleIds: ruleIds ?? null });
    }
    return mockStore.dryRun(mode);
  },

  async openExternalFolder(absPath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('open_external_folder', { path: absPath });
    }
    console.info('[Browser Preview] Would open external folder:', absPath);
  },

  async openFileExternally(relPath: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('open_file_externally', { relPath });
    }
    console.info('[Browser Preview] Would open file in default player:', relPath);
  },

  async createTag(name: string): Promise<TagInfo> {
    if (isTauriRuntime()) {
      return invoke<TagInfo>('create_tag', { name });
    }
    const clean = name.trim();
    const existing = mockStore.listTags().find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    mockStore.extraTags.push(clean);
    const existingTags = mockStore.listTags();
    const used = new Set(existingTags.map((t) => t.colorHex.toLowerCase()));
    const pickedColor =
      TAG_COLORS.find((c) => !used.has(c.toLowerCase())) ??
      TAG_COLORS[existingTags.length % TAG_COLORS.length];
    return existingTags.find((t) => t.name === clean) ?? {
      id: Date.now(),
      name: clean,
      colorHex: pickedColor,
      count: 0,
    };
  },

  async renameTag(tagId: number, newName: string): Promise<TagInfo> {
    if (isTauriRuntime()) {
      return invoke<TagInfo>('rename_tag', { tagId, newName });
    }
    const clean = newName.trim();
    const tags = mockStore.listTags();
    const src = tags.find((t) => t.id === tagId);
    if (!src) throw { code: 'INVALID_RULE', message: 'Tag not found', recoverable: true } satisfies IpcError;
    if (tags.some((t) => t.id !== tagId && t.name.toLowerCase() === clean.toLowerCase())) {
      throw { code: 'INVALID_RULE', message: 'A tag with that name already exists. Use Merge Tags instead.', recoverable: true } satisfies IpcError;
    }
    for (const p of mockStore.photos) {
      p.tags = p.tags.map((t) => (t === src.name ? clean : t));
    }
    mockStore.extraTags = mockStore.extraTags.map((t) => (t === src.name ? clean : t));
    return mockStore.listTags().find((t) => t.name === clean) ?? { ...src, name: clean };
  },

  async mergeTags(sourceTagId: number, targetTagId: number): Promise<TagInfo> {
    if (isTauriRuntime()) {
      return invoke<TagInfo>('merge_tags', { sourceTagId, targetTagId });
    }
    const tags = mockStore.listTags();
    const src = tags.find((t) => t.id === sourceTagId);
    const dst = tags.find((t) => t.id === targetTagId);
    if (!src || !dst || src.id === dst.id) {
      throw { code: 'INVALID_RULE', message: 'Invalid tags selected for merge', recoverable: true } satisfies IpcError;
    }
    for (const p of mockStore.photos) {
      if (p.tags.includes(src.name)) {
        p.tags = p.tags.filter((t) => t !== src.name);
        if (!p.tags.includes(dst.name)) p.tags.push(dst.name);
      }
    }
    mockStore.extraTags = mockStore.extraTags.filter((t) => t !== src.name);
    return mockStore.listTags().find((t) => t.name === dst.name) ?? dst;
  },

  async deleteTag(tagId: number): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_tag', { tagId });
    }
    const src = mockStore.listTags().find((t) => t.id === tagId);
    if (!src) return;
    for (const p of mockStore.photos) {
      p.tags = p.tags.filter((t) => t !== src.name);
    }
    mockStore.extraTags = mockStore.extraTags.filter((t) => t !== src.name);
  },

  async generateThumbnails(maxCacheMb = 128): Promise<ThumbGenResult> {
    if (isTauriRuntime()) {
      return withAndroidBackgroundService(
        'ChronoVault Thumbnails',
        'Generating fast preview thumbnails…',
        () => invoke<ThumbGenResult>('generate_thumbnails', { maxCacheMb }),
      );
    }
    return {
      generated: mockStore.photos.length,
      existing: 0,
      skipped: 0,
      pruned: 0,
      cacheBytes: mockStore.photos.length * 14200,
      durationMs: 36,
    };
  },

  async clearThumbCache(): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('clear_thumb_cache');
    }
    return mockStore.photos.length;
  },

  async getSearchFacets(query: SearchQuery): Promise<SearchFacets> {
    if (isTauriRuntime()) {
      return invoke<SearchFacets>('get_search_facets', { query });
    }
    const page = mockStore.search({ ...query, offset: 0, limit: 100000 });
    const allTags = mockStore.listTags();
    const tagCounts = allTags.map((t) => ({
      id: t.id,
      name: t.name,
      colorHex: t.colorHex,
      count: page.items.filter((p) => p.tags.some((pt) => pt.toLowerCase() === t.name.toLowerCase())).length,
    }));
    tagCounts.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const datePage = mockStore.search({
      ...query,
      dateFrom: undefined,
      dateTo: undefined,
      year: undefined,
      offset: 0,
      limit: 100000,
    });
    const dates = new Set<string>();
    for (const p of datePage.items) {
      if (p.takenAt && p.takenAt.length >= 10) dates.add(p.takenAt.slice(0, 10));
    }
    const categoryCounts: Record<string, number> = {};
    for (const p of page.items) {
      const k = p.autoCategory || 'photo';
      categoryCounts[k] = (categoryCounts[k] ?? 0) + 1;
    }
    return {
      totalMatches: page.total,
      totalBytes: page.items.reduce((acc, p) => acc + p.sizeBytes, 0),
      tagCounts,
      activeDates: Array.from(dates).sort(),
      categoryCounts,
    };
  },

  async exportFilteredPhotos(request: ExportRequest): Promise<ExportResult> {
    if (isTauriRuntime()) {
      return invoke<ExportResult>('export_filtered_photos', { request });
    }
    const matched = request.photoIds
      ? request.photoIds.length
      : request.query
        ? mockStore.search({ ...request.query, offset: 0, limit: 100000 }).total
        : 0;
    return {
      exportedCount: matched,
      skippedCount: 0,
      collisionRenamed: 0,
      destinationDir: request.destinationDir,
      warnings: [],
    };
  },

  async exportPhotos(photoIds: number[], destinationDir: string): Promise<ExportResult> {
    if (isTauriRuntime()) {
      return invoke<ExportResult>('export_photos', { photoIds, destinationDir });
    }
    return {
      exportedCount: photoIds.length,
      skippedCount: 0,
      collisionRenamed: 0,
      destinationDir,
      warnings: [],
    };
  },

  async cancelActiveOperation(): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('cancel_active_operation');
    }
  },

  async flushVault(): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('flush_vault');
    }
  },

  async unmountAndFlushVault(): Promise<SafeEjectResult> {
    if (isTauriRuntime()) {
      return invoke<SafeEjectResult>('unmount_and_flush_vault');
    }
    return { vaultRoot: mockStore.vaultRoot, exeOnVault: false };
  },

  async exitApp(): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('exit_app');
    }
  },

  async listVaultTrash(): Promise<VaultTrashItem[]> {
    if (isTauriRuntime()) {
      return invoke<VaultTrashItem[]>('list_vault_trash');
    }
    return [];
  },

  async restoreVaultTrash(trashRelPaths: string[]): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('restore_vault_trash', { trashRelPaths });
    }
    return 0;
  },

  async purgeRejectedFromDevice(
    photoIds: number[] | null,
    confirmPermanent: boolean,
  ): Promise<EmptyQuarantineResult> {
    if (isTauriRuntime()) {
      return invoke<EmptyQuarantineResult>('purge_rejected_from_device', {
        photoIds,
        confirmPermanent,
      });
    }
    if (!confirmPermanent) {
      throw { code: 'INVALID_RULE', message: 'Confirmation required', recoverable: true } satisfies IpcError;
    }
    const idSet = photoIds ? new Set(photoIds) : null;
    const targets = mockStore.photos.filter(
      (p) => p.status === 'active' && p.flag === 'reject' && (!idSet || idSet.has(p.id)),
    );
    const freedBytes = targets.reduce((acc, p) => acc + p.sizeBytes, 0);
    const delIds = new Set(targets.map((t) => t.id));
    mockStore.photos = mockStore.photos.filter((p) => !delIds.has(p.id));
    return {
      deletedCount: targets.length,
      freedBytes,
      auditJsonPath: 'vault/logs/purge-rejected-preview.json',
      warnings: [],
    };
  },

  async deleteRejectedPermanently(confirmPermanent: boolean): Promise<EmptyQuarantineResult> {
    if (isTauriRuntime()) {
      return invoke<EmptyQuarantineResult>('delete_rejected_permanently', { confirmPermanent });
    }
    if (!confirmPermanent) {
      throw { code: 'INVALID_RULE', message: 'Confirmation required', recoverable: true } satisfies IpcError;
    }
    const rejected = mockStore.photos.filter((p) => p.status === 'active' && p.flag === 'reject');
    const freedBytes = rejected.reduce((acc, p) => acc + p.sizeBytes, 0);
    mockStore.photos = mockStore.photos.filter((p) => !(p.status === 'active' && p.flag === 'reject'));
    return {
      deletedCount: rejected.length,
      freedBytes,
      auditJsonPath: 'vault/logs/delete-rejected-preview.json',
      warnings: [],
    };
  },

  async deleteQuarantinedPhotos(photoIds: number[], confirmPermanent: boolean): Promise<EmptyQuarantineResult> {
    if (isTauriRuntime()) {
      return invoke<EmptyQuarantineResult>('delete_quarantined_photos', { photoIds, confirmPermanent });
    }
    if (!confirmPermanent) {
      throw { code: 'INVALID_RULE', message: 'Confirmation required', recoverable: true } satisfies IpcError;
    }
    const idSet = new Set(photoIds);
    const targets = mockStore.photos.filter((p) => p.status === 'quarantined' && idSet.has(p.id));
    const freedBytes = targets.reduce((acc, p) => acc + p.sizeBytes, 0);
    mockStore.photos = mockStore.photos.filter((p) => !(p.status === 'quarantined' && idSet.has(p.id)));
    return {
      deletedCount: targets.length,
      freedBytes,
      auditJsonPath: 'vault/logs/delete-quar-selection-preview.json',
      warnings: [],
    };
  },

  async emptyQuarantine(confirmPermanent: boolean, category?: AutoCategory): Promise<EmptyQuarantineResult> {
    if (isTauriRuntime()) {
      return invoke<EmptyQuarantineResult>('empty_quarantine', {
        confirmPermanent,
        category: category ?? null,
      });
    }
    if (!confirmPermanent) {
      throw { code: 'INVALID_RULE', message: 'Confirmation required', recoverable: true } satisfies IpcError;
    }
    const matchesTarget = (p: PhotoRecord) =>
      p.status === 'quarantined' && (!category || p.autoCategory === category);
    const quar = mockStore.photos.filter(matchesTarget);
    const freedBytes = quar.reduce((acc, p) => acc + p.sizeBytes, 0);
    mockStore.photos = mockStore.photos.filter((p) => !matchesTarget(p));
    return {
      deletedCount: quar.length,
      freedBytes,
      auditJsonPath: 'vault/logs/empty-quar-preview.json',
      warnings: [],
    };
  },

  async restoreFromQuarantine(photoIds: number[]): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('restore_from_quarantine', { photoIds });
    }
    let movedCount = 0;
    for (const id of photoIds) {
      const p = mockStore.photos.find((item) => item.id === id);
      if (!p || p.status !== 'quarantined') continue;
      p.status = 'active';
      p.flag = 'unflagged';
      p.relPath = `Photos/Restored/${p.fileName}`;
      movedCount++;
    }
    return {
      runId: `restore-${Date.now().toString(36)}`,
      dryRun: false,
      mode: 'move',
      movedCount,
      taggedCount: 0,
      revertedCount: 0,
      rolledBack: false,
      conflicts: [],
    };
  },

  async getQuarantineGroups(phashThreshold: number): Promise<QuarantineGroupsReport> {
    if (isTauriRuntime()) {
      return invoke<QuarantineGroupsReport>('get_quarantine_groups', { phashThreshold });
    }
    const active = mockStore.photos.filter((p) => p.status === 'active');
    const quar = mockStore.photos.filter((p) => p.status === 'quarantined');
    const bySha = new Map<string, PhotoRecord>();
    for (const a of active) {
      if (!bySha.has(a.sha256)) bySha.set(a.sha256, a);
    }
    const grouped = new Map<number, { orig: PhotoRecord; hasExact: boolean; dups: PhotoRecord[] }>();
    const unmatched: PhotoRecord[] = [];
    for (const q of quar) {
      const exact = bySha.get(q.sha256);
      if (exact) {
        const entry = grouped.get(exact.id) ?? { orig: exact, hasExact: false, dups: [] };
        entry.hasExact = true;
        entry.dups.push(q);
        grouped.set(exact.id, entry);
        continue;
      }
      let best: { orig: PhotoRecord; d: number } | null = null;
      if (q.phash !== 'corrupt' && q.phash.length === 16) {
        for (const a of active) {
          if (a.phash === 'corrupt' || a.phash.length !== 16) continue;
          const d = hammingHex(q.phash, a.phash);
          if (d <= phashThreshold && (!best || d < best.d)) {
            best = { orig: a, d };
          }
        }
      }
      if (best) {
        const entry = grouped.get(best.orig.id) ?? { orig: best.orig, hasExact: false, dups: [] };
        entry.dups.push(q);
        grouped.set(best.orig.id, entry);
      } else {
        unmatched.push(q);
      }
    }
    const groups: QuarantineComparisonGroup[] = Array.from(grouped.entries()).map(([origId, v], idx) => ({
      groupId: `qgrp-${idx + 1}-${origId}`,
      kind: v.hasExact ? 'exact' : 'near',
      keptOriginal: v.orig,
      duplicates: v.dups,
    }));
    return { phashThreshold, groups, unmatched };
  },

  async swapQuarantineOriginal(restoreId: number, quarantineId: number): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('swap_quarantine_original', { restoreId, quarantineId });
    }
    const r = mockStore.photos.find((p) => p.id === restoreId && p.status === 'quarantined');
    const q = mockStore.photos.find((p) => p.id === quarantineId && p.status === 'active');
    if (!r || !q) {
      throw { code: 'INVALID_RULE', message: 'Could not swap selected items', recoverable: true } satisfies IpcError;
    }
    const oldOrigRel = q.relPath;
    const oldDupRel = r.relPath;
    q.relPath = `_Duplicates_Quarantine/${q.fileName}`;
    q.status = 'quarantined';
    r.relPath = oldOrigRel.includes('/') ? `${oldOrigRel.slice(0, oldOrigRel.lastIndexOf('/'))}/${r.fileName}` : `Photos/${r.fileName}`;
    r.status = 'active';
    r.flag = 'unflagged';
    const runId = `swap-${Date.now().toString(36)}`;
    mockStore.runs.set(runId, {
      runId,
      dryRun: false,
      mode: 'move',
      moves: [
        { photoId: q.id, fromRelPath: oldOrigRel, toRelPath: q.relPath, addTags: [], collisionResolved: false, ruleId: 'swap_original_out' },
        { photoId: r.id, fromRelPath: oldDupRel, toRelPath: r.relPath, addTags: [], collisionResolved: false, ruleId: 'swap_original_in' },
      ],
      journal: [
        { photoId: q.id, fromRelPath: oldOrigRel, toRelPath: q.relPath, addedTags: [], prevStatus: 'active' },
        { photoId: r.id, fromRelPath: oldDupRel, toRelPath: r.relPath, addedTags: [], prevStatus: 'quarantined' },
      ],
    });
    return {
      runId,
      dryRun: false,
      mode: 'move',
      movedCount: 2,
      taggedCount: 0,
      revertedCount: 0,
      rolledBack: false,
      conflicts: [],
    };
  },

  async getVaultAnalytics(): Promise<VaultAnalytics> {
    if (isTauriRuntime()) {
      return invoke<VaultAnalytics>('get_vault_analytics');
    }
    const active = mockStore.photos.filter((p) => p.status === 'active');
    const quar = mockStore.photos.filter((p) => p.status === 'quarantined');
    const dups = mockStore.findDuplicates(8);
    const totalBytes = mockStore.photos.reduce((a, p) => a + p.sizeBytes, 0);
    const rejected = active.filter((p) => p.flag === 'reject');
    const blurryDark = active.filter((p) => p.isBlurry || p.isDark);
    const yearMap = new Map<string, { count: number; bytes: number }>();
    const extMap = new Map<string, { count: number; bytes: number }>();
    const catMap = new Map<string, { count: number; bytes: number }>();
    const folderMap = new Map<string, { count: number; bytes: number }>();
    let earliest: string | undefined;
    let latest: string | undefined;
    for (const p of mockStore.photos) {
      const yr = (p.takenAt ?? '').slice(0, 4) || 'Undated';
      const y = yearMap.get(yr) ?? { count: 0, bytes: 0 };
      y.count++;
      y.bytes += p.sizeBytes;
      yearMap.set(yr, y);
      const d = (p.takenAt ?? '').slice(0, 10);
      if (d.length === 10) {
        if (!earliest || d < earliest) earliest = d;
        if (!latest || d > latest) latest = d;
      }
      const ext = (p.ext ?? p.fileName.split('.').pop() ?? 'OTHER').toUpperCase();
      const e = extMap.get(ext) ?? { count: 0, bytes: 0 };
      e.count++;
      e.bytes += p.sizeBytes;
      extMap.set(ext, e);
      if (p.status === 'active') {
        const c = catMap.get(p.autoCategory) ?? { count: 0, bytes: 0 };
        c.count++;
        c.bytes += p.sizeBytes;
        catMap.set(p.autoCategory, c);
        const dir = p.relPath.includes('/') ? p.relPath.slice(0, p.relPath.lastIndexOf('/')) : '.';
        const f = folderMap.get(dir) ?? { count: 0, bytes: 0 };
        f.count++;
        f.bytes += p.sizeBytes;
        folderMap.set(dir, f);
      }
    }
    let exactDupBytes = 0;
    const recIds = new Set<number>();
    let reclaimableBytes = 0;
    for (const p of quar) {
      recIds.add(p.id);
      reclaimableBytes += p.sizeBytes;
    }
    for (const p of rejected) {
      recIds.add(p.id);
      reclaimableBytes += p.sizeBytes;
    }
    for (const cl of dups.exactClusters) {
      for (const p of cl.photos) {
        if (p.id !== cl.recommendedKeepId) {
          exactDupBytes += p.sizeBytes;
          if (!recIds.has(p.id)) {
            recIds.add(p.id);
            reclaimableBytes += p.sizeBytes;
          }
        }
      }
    }
    const tags = mockStore.listTags().map((t) => ({
      id: t.id,
      name: t.name,
      colorHex: t.colorHex,
      count: t.count,
      bytes: active.filter((p) => p.tags.includes(t.name)).reduce((a, p) => a + p.sizeBytes, 0),
    }));
    return {
      totalPhotos: active.length + quar.length,
      activePhotos: active.length,
      totalBytes,
      pickedCount: active.filter((p) => p.flag === 'pick').length,
      rejectedCount: rejected.length,
      unflaggedCount: active.filter((p) => p.flag === 'unflagged').length,
      taggedCount: active.filter((p) => p.tags.length > 0).length,
      untaggedCount: active.filter((p) => p.tags.length === 0).length,
      quarantinedCount: quar.length,
      exactDuplicateExtras: dups.totalExactExtras,
      exactDuplicateBytes: exactDupBytes,
      rejectedBytes: rejected.reduce((a, p) => a + p.sizeBytes, 0),
      quarantinedBytes: quar.reduce((a, p) => a + p.sizeBytes, 0),
      blurryDarkCount: blurryDark.length,
      blurryDarkBytes: blurryDark.reduce((a, p) => a + p.sizeBytes, 0),
      reclaimableBytes,
      earliestDate: earliest,
      latestDate: latest,
      byYear: Array.from(yearMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([year, v]) => ({ year, ...v })),
      byExtension: Array.from(extMap.entries())
        .map(([ext, v]) => ({ ext, ...v }))
        .sort((a, b) => b.bytes - a.bytes),
      byCategory: ['photo', 'video', 'screenshot', 'messaging', 'document'].map((category) => ({
        category,
        ...(catMap.get(category) ?? { count: 0, bytes: 0 }),
      })),
      topTags: tags.sort((a, b) => b.count - a.count).slice(0, 15),
      topFolders: Array.from(folderMap.entries())
        .map(([path, v]) => ({ path, ...v }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 10),
    };
  },

  async syncFromCatalog(sourcePath: string, dryRun: boolean): Promise<VaultSyncReport> {
    if (isTauriRuntime()) {
      return invoke<VaultSyncReport>('sync_from_catalog', { sourcePath, dryRun });
    }
    const clean = sourcePath.trim() || 'C:\\Users\\You\\Desktop\\PCVault\\vault\\catalog.sqlite';
    const sample = mockStore.photos.slice(0, 2);
    if (!dryRun) {
      for (const p of sample) {
        if (!p.tags.includes('FromPC')) p.tags.push('FromPC');
      }
    }
    return {
      sourceCatalogPath: clean,
      dryRun,
      sourceTotalPhotos: 120,
      matchedPhotos: sample.length,
      unmatchedSourcePhotos: 120 - sample.length,
      tagsToAdd: sample.length * 2,
      newTagNames: ['FromPC', 'Greece'],
      ratingsUpdated: 1,
      flagsUpdated: 1,
      colorsUpdated: 1,
      collectionsToAdd: 1,
      newCollectionNames: ['PC Picks'],
      sampleMatches: sample.map((p, idx) => ({
        photoId: p.id,
        fileName: p.fileName,
        addedTags: ['FromPC', 'Greece'],
        newRating: idx === 0 ? 5 : undefined,
        newFlag: idx === 0 ? 'pick' : undefined,
        newColor: idx === 0 ? 'green' : undefined,
        addedCollections: idx === 0 ? ['PC Picks'] : [],
      })),
    };
  },

  async planCustomOrganize(req: OrganizeRequest): Promise<DryRunReport> {
    if (isTauriRuntime()) {
      return invoke<DryRunReport>('plan_custom_organize', { req });
    }
    const runId = `org-${Date.now().toString(36)}`;
    const targetIds = new Set(req.photoIds);
    const moves: DryRunReport['moves'] = [];
    for (const p of mockStore.photos) {
      if (p.status !== 'active') continue;
      if (targetIds.size > 0 && !targetIds.has(p.id)) continue;
      const yr = (p.takenAt ?? '').slice(0, 4) || 'Undated';
      const mo = (p.takenAt ?? '').slice(5, 7) || '01';
      const dy = (p.takenAt ?? '').slice(8, 10) || '01';
      const tag =
        (req.preferredTag && p.tags.find((t) => t.toLowerCase() === req.preferredTag?.toLowerCase())) ||
        p.tags[0] ||
        'Untagged';
      const sub =
        req.pattern === 'by_year'
          ? yr
          : req.pattern === 'by_year_month'
            ? `${yr}/${mo}`
            : req.pattern === 'by_year_month_day'
              ? `${yr}/${mo}/${dy}`
              : req.pattern === 'by_tag'
                ? tag
                : req.pattern === 'by_year_tag'
                  ? `${yr}/${tag}`
                  : (req.customFolder ?? 'Organized').trim().replace(/^\/+|\/+$/g, '');
      const dateStr = (p.takenAt ?? '').slice(0, 10);
      const outName =
        req.prefixDate &&
        dateStr.length === 10 &&
        !p.fileName.startsWith(`${dateStr}_`) &&
        !p.fileName.startsWith(`${dateStr}-`)
          ? `${dateStr}_${p.fileName}`
          : p.fileName;
      const toRelPath =
        req.pattern === 'custom_folder' && (req.exactTarget || sub.toLowerCase().startsWith('photos/'))
          ? `${sub}/${outName}`
          : `Photos/${sub}/${outName}`;
      if (toRelPath.toLowerCase() !== p.relPath.toLowerCase()) {
        moves.push({
          photoId: p.id,
          fromRelPath: p.relPath,
          toRelPath,
          addTags: [],
          collisionResolved: false,
          ruleId: 'manual_organize',
        });
      }
    }
    mockStore.runs.set(runId, { runId, dryRun: true, mode: 'move', moves, journal: [] });
    return {
      runId,
      dryRun: true,
      mode: 'move',
      moves,
      conflicts: [],
      auditJsonPath: `vault/logs/${runId}.json`,
      auditCsvPath: `vault/logs/${runId}.csv`,
    };
  },

  async applySortPlan(runId: string, confirmMoves: boolean): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('apply_sort_plan', { runId, confirmMoves });
    }
    return mockStore.apply(runId, confirmMoves);
  },

  async undoLastRun(runId: string): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('undo_last_run', { runId });
    }
    return mockStore.undo(runId);
  },

  async findDuplicates(phashThreshold: number): Promise<DuplicateGroupsReport> {
    if (isTauriRuntime()) {
      return invoke<DuplicateGroupsReport>('find_duplicates', { phashThreshold });
    }
    return mockStore.findDuplicates(phashThreshold);
  },

  async dismissDuplicateGroup(photoIds: number[], kind: 'exact' | 'near'): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('dismiss_duplicate_group', { photoIds, kind });
    }
    return 0;
  },

  async countIgnoredDuplicatePairs(): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('count_ignored_duplicate_pairs');
    }
    return 0;
  },

  async resetIgnoredDuplicatePairs(): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('reset_ignored_duplicate_pairs');
    }
    return 0;
  },

  async quarantinePhotos(photoIds: number[], reason: string): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('quarantine_photos', { photoIds, reason });
    }
    return mockStore.quarantine(photoIds);
  },

  async quarantineRejected(reason: string): Promise<AuditRunResult> {
    if (isTauriRuntime()) {
      return invoke<AuditRunResult>('quarantine_rejected', { reason });
    }
    const rejIds = mockStore.photos
      .filter((p) => p.status === 'active' && p.flag === 'reject')
      .map((p) => p.id);
    return mockStore.quarantine(rejIds);
  },

  async loadActionHistory(): Promise<string> {
    if (isTauriRuntime()) {
      return invoke<string>('load_action_history');
    }
    try {
      return localStorage.getItem('chronovault_action_history_v1') || '[]';
    } catch {
      return '[]';
    }
  },

  async saveActionHistory(json: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('save_action_history', { json });
    }
    try {
      localStorage.setItem('chronovault_action_history_v1', json);
    } catch {
      // ignore storage quota
    }
  },

  async getAndroidStorageRoots(): Promise<
    Array<{ label: string; path: string; exists: boolean; writable: boolean }>
  > {
    if (isTauriRuntime()) {
      try {
        return await invoke<
          Array<{ label: string; path: string; exists: boolean; writable: boolean }>
        >('get_android_storage_roots');
      } catch {
        return [];
      }
    }
    return [];
  },

  async installUpdateFromPath(sourcePath: string): Promise<{
    restarting: boolean;
    targetPath: string;
    message: string;
  }> {
    if (isTauriRuntime()) {
      return invoke<{ restarting: boolean; targetPath: string; message: string }>(
        'install_update_from_path',
        { sourcePath },
      );
    }
    throw new Error('Self-update is only available in the desktop app.');
  },

  downloadAndroidApk(url: string, fileName: string, expectedSha256?: string): boolean {
    const bridge = getAndroidBgBridge();
    if (bridge?.downloadApk) {
      try {
        bridge.downloadApk(url, fileName, expectedSha256 ?? '');
        return true;
      } catch {
        return false;
      }
    }
    return false;
  },

  async downloadAndInstallUpdate(
    url: string,
    fileName?: string,
    expectedSha256?: string,
  ): Promise<{
    restarting: boolean;
    targetPath: string;
    message: string;
  }> {
    if (isTauriRuntime()) {
      return invoke<{ restarting: boolean; targetPath: string; message: string }>(
        'download_and_install_update',
        { url, fileName: fileName ?? null, expectedSha256: expectedSha256 ?? null },
      );
    }
    throw new Error('Automatic update is only available in the desktop app.');
  },
};
