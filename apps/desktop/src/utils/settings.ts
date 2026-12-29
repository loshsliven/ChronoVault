import type { GridGroupMode } from '@chronovault/contracts';
import { DEFAULT_HOTKEYS, normalizeHotkeys, type HotkeyMap } from './hotkeys';

export type ThemeMode = 'light' | 'obsidian' | 'slate' | 'warm';
export type AccentKey = 'blue' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan';

export interface ThemePresetMeta {
  id: ThemeMode;
  label: string;
  desc: string;
  isDark: boolean;
  swatches: { bg: string; rail: string; panel: string; text: string };
}

export const THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: 'light',
    label: 'Gallery Paper',
    desc: 'Warm alabaster light table (Default)',
    isDark: false,
    swatches: { bg: '#f5f4f0', rail: '#ecebe6', panel: '#ffffff', text: '#18181b' },
  },
  {
    id: 'obsidian',
    label: 'Obsidian Darkroom',
    desc: 'True neutral charcoal for color accuracy',
    isDark: true,
    swatches: { bg: '#0c0d10', rail: '#131519', panel: '#181b21', text: '#eceef2' },
  },
  {
    id: 'slate',
    label: 'Midnight Slate',
    desc: 'Classic deep blue-slate studio',
    isDark: true,
    swatches: { bg: '#0b0e14', rail: '#11151d', panel: '#161b25', text: '#ebeff6' },
  },
  {
    id: 'warm',
    label: 'Warm Film',
    desc: 'Subtle espresso darkroom undertones',
    isDark: true,
    swatches: { bg: '#12100e', rail: '#1a1714', panel: '#221e1a', text: '#f2ece4' },
  },
];

export type SidebarSectionKey =
  | 'library'
  | 'buckets'
  | 'linked'
  | 'folders'
  | 'collections'
  | 'tags'
  | 'smart_views';

export type FolderIconKey =
  | 'folder'
  | 'heart'
  | 'sun'
  | 'camera'
  | 'briefcase'
  | 'file_text'
  | 'star'
  | 'mountain'
  | 'home'
  | 'users'
  | 'gift'
  | 'archive';

export type ColorLabelNames = Record<'red' | 'yellow' | 'green' | 'blue' | 'purple', string>;

export const DEFAULT_COLOR_LABEL_NAMES: ColorLabelNames = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
};

export const WORKFLOW_COLOR_LABEL_NAMES: ColorLabelNames = {
  red: 'Delete',
  yellow: 'Review',
  green: 'Print',
  blue: 'Share',
  purple: 'Family',
};

export const SIDEBAR_SECTION_META: Array<{ key: SidebarSectionKey; label: string }> = [
  { key: 'library', label: 'Library' },
  { key: 'buckets', label: 'Auto-Sorted Buckets' },
  { key: 'linked', label: 'Linked Folders' },
  { key: 'collections', label: 'Collections' },
  { key: 'tags', label: 'Tags' },
  { key: 'smart_views', label: 'Smart Views' },
];

export interface AccentPreset {
  key: AccentKey;
  label: string;
  hex: string;
  rgbDark: string;
  rgbLight: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { key: 'blue', label: 'Ocean Blue', hex: '#3b82f6', rgbDark: '79 142 247', rgbLight: '29 78 216' },
  { key: 'emerald', label: 'Emerald', hex: '#10b981', rgbDark: '16 185 129', rgbLight: '4 120 87' },
  { key: 'violet', label: 'Violet', hex: '#8b5cf6', rgbDark: '139 92 246', rgbLight: '109 40 217' },
  { key: 'amber', label: 'Amber', hex: '#d97706', rgbDark: '245 158 11', rgbLight: '180 83 9' },
  { key: 'rose', label: 'Rose', hex: '#e11d48', rgbDark: '244 63 94', rgbLight: '190 18 60' },
  { key: 'cyan', label: 'Cyan', hex: '#0891b2', rgbDark: '6 182 212', rgbLight: '14 116 144' },
];

export interface AppSettings {
  theme: ThemeMode;
  accentColor: AccentKey;
  enableGifAnimations: boolean;
  enableAnimations: boolean;
  enableUiSounds: boolean;
  autoAdvance: boolean;
  groupByEvent: boolean;
  groupMode: GridGroupMode;
  favoritesSpotlight: boolean;
  showFilterBar: boolean;
  tourDismissed: boolean;
  walkthroughCompleted: boolean;
  thumbSize: number;
  sidebarWidth: number;
  inspectorWidth: number;
  showFilmstripInGrid: boolean;
  defaultSyncXmp: boolean;
  autoBackgroundScan: boolean;
  checkForUpdates: boolean;
  skippedUpdateVersion: string;
  dismissedSmartViews: string[];
  defaultPhashThreshold: number;
  useFastThumbnails: boolean;
  thumbPromptThreshold: number;
  thumbCacheMaxMb: number;
  thumbPromptDecided: boolean;
  v17PerfMigrated?: boolean;
  v24ThemeMigrated?: boolean;
  colorLabelNames: ColorLabelNames;
  folderIcons: Record<string, FolderIconKey>;
  hiddenSidebarSections: SidebarSectionKey[];
  collapsedSidebarSections: SidebarSectionKey[];
  hotkeys: HotkeyMap;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  accentColor: 'blue',
  enableGifAnimations: false,
  enableAnimations: true,
  enableUiSounds: false,
  autoAdvance: true,
  groupByEvent: true,
  groupMode: 'day',
  favoritesSpotlight: false,
  showFilterBar: true,
  tourDismissed: false,
  walkthroughCompleted: false,
  thumbSize: 185,
  sidebarWidth: 264,
  inspectorWidth: 288,
  showFilmstripInGrid: false,
  defaultSyncXmp: false,
  autoBackgroundScan: true,
  checkForUpdates: true,
  skippedUpdateVersion: '',
  dismissedSmartViews: [],
  defaultPhashThreshold: 8,
  useFastThumbnails: true,
  thumbPromptThreshold: 100,
  thumbCacheMaxMb: 192,
  thumbPromptDecided: true,
  v17PerfMigrated: true,
  v24ThemeMigrated: true,
  colorLabelNames: { ...DEFAULT_COLOR_LABEL_NAMES },
  folderIcons: {},
  hiddenSidebarSections: [],
  collapsedSidebarSections: ['smart_views'],
  hotkeys: { ...DEFAULT_HOTKEYS },
};

const STORAGE_KEY = 'chronovault_settings_v1';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const migrated: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      colorLabelNames: {
        ...DEFAULT_COLOR_LABEL_NAMES,
        ...(parsed.colorLabelNames ?? {}),
      },
      folderIcons: { ...(parsed.folderIcons ?? {}) },
      sidebarWidth:
        typeof parsed.sidebarWidth === 'number' && Number.isFinite(parsed.sidebarWidth)
          ? Math.max(220, Math.min(400, Math.round(parsed.sidebarWidth)))
          : DEFAULT_SETTINGS.sidebarWidth,
      inspectorWidth:
        typeof parsed.inspectorWidth === 'number' && Number.isFinite(parsed.inspectorWidth)
          ? Math.max(240, Math.min(420, Math.round(parsed.inspectorWidth)))
          : DEFAULT_SETTINGS.inspectorWidth,
      thumbSize:
        typeof parsed.thumbSize === 'number' && Number.isFinite(parsed.thumbSize)
          ? Math.max(64, Math.min(320, Math.round(parsed.thumbSize)))
          : DEFAULT_SETTINGS.thumbSize,
      useFastThumbnails: true,
      hiddenSidebarSections: Array.isArray(parsed.hiddenSidebarSections)
        ? parsed.hiddenSidebarSections.filter((s) => s !== 'folders')
        : [],
      collapsedSidebarSections: Array.isArray(parsed.collapsedSidebarSections)
        ? parsed.collapsedSidebarSections.filter((s) => s !== 'folders')
        : ['smart_views'],
      dismissedSmartViews: Array.isArray(parsed.dismissedSmartViews)
        ? parsed.dismissedSmartViews
        : [],
      autoBackgroundScan:
        typeof parsed.autoBackgroundScan === 'boolean'
          ? parsed.autoBackgroundScan
          : true,
      hotkeys: normalizeHotkeys(parsed.hotkeys),
    };
    const rawTheme = parsed.theme as string | undefined;
    if (rawTheme === 'dark') {
      migrated.theme = 'obsidian';
    }
    // One-time v1.7 upgrade: enable fast 400px packed thumbnails for existing installs to drop RAM 1.5GB -> ~200MB
    if (!parsed.v17PerfMigrated) {
      migrated.useFastThumbnails = true;
      migrated.thumbPromptDecided = true;
      migrated.v17PerfMigrated = true;
      saveSettings(migrated);
    }
    // One-time v2.4 upgrade: default to Gallery Paper (Light) while preserving all dark themes in Settings
    if (!parsed.v24ThemeMigrated) {
      migrated.theme = 'light';
      migrated.v24ThemeMigrated = true;
      saveSettings(migrated);
    }
    return migrated;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(next: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function applyThemeToDocument(settings: AppSettings): void {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.gifAnimations = settings.enableGifAnimations ? 'on' : 'off';
  root.dataset.animations = settings.enableAnimations ? 'on' : 'off';
  const preset = ACCENT_PRESETS.find((p) => p.key === settings.accentColor) ?? ACCENT_PRESETS[0];
  root.style.setProperty('--cv-accent', settings.theme === 'light' ? preset.rgbLight : preset.rgbDark);
  window.dispatchEvent(new CustomEvent('cv-settings-changed'));
}
