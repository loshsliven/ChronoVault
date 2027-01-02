import type {
  AutoCategory,
  CollectionInfo,
  ColorLabel,
  DryRunReport,
  DuplicateGroupsReport,
  ExportRequest,
  FolderNode,
  MonthBucket,
  PhotoFlag,
  PhotoRecord,
  ProgressPayload,
  RuleConfigFile,
  SearchFacets,
  SearchQuery,
  SmartView,
  SortOrder,
  TagInfo,
  TagMatchMode,
  VaultAnalytics,
  VaultStatus,
} from '@chronovault/contracts';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { AlertTriangle, ArrowLeft, BarChart3, Camera, Columns2, Download, FileText, Film, FolderMinus, FolderOpen, Grid3X3, Heart, LayoutGrid, Link2, LogOut, Maximize, MessageSquare, Monitor, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cvClient, initMediaServerBase, isTauriRuntime, isVideoPhoto, listenProgress, resolvePhotoThumbUrl } from './api/client';
import { ASSETS } from './assets/assetMap';
import { CommandPalette, type PaletteAction } from './components/CommandPalette';
import { CompareView } from './components/CompareView';
import { ContextMenu, type ContextMenuTarget } from './components/ContextMenu';
import { DashboardView, formatBytesCompact } from './components/DashboardView';
import { DeleteRejectedModal } from './components/DeleteRejectedModal';
import { SpaceFreedModal } from './components/SpaceFreedModal';
import {
  HistoryModal,
  type ActionHistoryCategory,
  type ActionHistoryEntry,
  type ActionHistoryItem,
} from './components/HistoryModal';
import { DryRunModal } from './components/DryRunModal';
import type { ExportScope } from './components/ExportModal';
import { Filmstrip } from './components/Filmstrip';
import { FilterBar } from './components/FilterBar';
import { Inspector } from './components/Inspector';
import { LiveProgressDock } from './components/LiveProgressBar';
import { LoupeView } from './components/LoupeView';
import { MobileActionDock, type MobileSheetKind } from './components/MobileActionDock';
import { MobileActionHome } from './components/MobileActionHome';
import { MonthSwipeClean } from './components/MonthSwipeClean';
import { PhotoGrid, type AnimFeedbackItem } from './components/PhotoGrid';
import { SearchStudio } from './components/SearchStudio';
import { Sidebar, type NavFilter } from './components/Sidebar';
import { SurveyView } from './components/SurveyView';
import { TagInput } from './components/TagInput';
import { TagManageModal } from './components/TagManageModal';
import { UpdateModal } from './components/UpdateModal';
import {
  APP_FALLBACK_VERSION,
  checkForAppUpdate,
  detectJustUpdatedFrom,
  detectReleasePlatform,
  getCurrentAppVersion,
  type UpdateCheckResult,
  type UpdateProgressPayload,
} from './utils/updater';
import { ThumbPromptModal } from './components/ThumbPromptModal';
import { TitleBar } from './components/TitleBar';
import { TopBar, type QuickFilterKind } from './components/TopBar';
import { TourBanner } from './components/TourBanner';
import { StudioToast, type StudioToastData, type StudioToastKind, type StudioToastStackPreview } from './components/ui/StudioToast';
import { ShortcutsHudModal } from './components/ShortcutsHudModal';
import type { SettingsTab } from './components/SettingsModal';
import { DEFAULT_HOTKEYS, formatHotkeyLabel, isAndroidPlatform, isMobilePlatform, matchesHotkey } from './utils/hotkeys';
import { useI18n } from './utils/i18n';
import { playUiTick } from './utils/uiSounds';
import {
  classifyUpdateTier,
  disableSpaceCelebrationForever,
  dismissUpdateBanner,
  isUpdateBannerInCooldown,
  markSpaceCelebrationShown,
  recordSpaceFreed,
} from './utils/gratitude';

const AddPhotosModal = lazy(() =>
  import('./components/AddPhotosModal').then((m) => ({ default: m.AddPhotosModal })),
);
const DedupeModal = lazy(() =>
  import('./components/DedupeModal').then((m) => ({ default: m.DedupeModal })),
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const SmartRulesModal = lazy(() =>
  import('./components/SmartRulesModal').then((m) => ({ default: m.SmartRulesModal })),
);
const SyncVaultModal = lazy(() =>
  import('./components/SyncVaultModal').then((m) => ({ default: m.SyncVaultModal })),
);
const OnboardingWalkthroughModal = lazy(() =>
  import('./components/OnboardingWalkthroughModal').then((m) => ({
    default: m.OnboardingWalkthroughModal,
  })),
);
import { COLOR_LABEL_META, formatFolderDisplayPath, getColorLabelName } from './utils/curationMeta';
import {
  applyThemeToDocument,
  loadSettings,
  saveSettings,
  type AppSettings,
  type FolderIconKey,
  type SidebarSectionKey,
} from './utils/settings';

type ViewMode = 'home' | 'dashboard' | 'grid' | 'loupe' | 'compare' | 'survey';

const SMART_VIEWS: SmartView[] = [
  { id: 'sv-fav-videos', name: 'Favorite Videos', query: 'is:fav type:video', description: 'Favorited video clips' },
];

const RECENT_KEY = 'chronovault_recent_vaults_v1';
const EXPORTED_KEY = 'chronovault_has_exported_v1';
const CUSTOM_SMART_VIEWS_KEY = 'chronovault_custom_smart_views_v1';

type UndoEntry =
  | { kind: 'run'; runId: string; label: string; detail?: string; items?: ActionHistoryItem[]; totalAffected?: number }
  | {
      kind: 'curation';
      label: string;
      category?: ActionHistoryCategory;
      detail?: string;
      items?: ActionHistoryItem[];
      totalAffected?: number;
      snapshots: Array<{ id: number; flag: PhotoFlag; rating: number; colorLabel: ColorLabel }>;
    }
  | { kind: 'tag_add'; label: string; detail?: string; tagColorHex?: string; items?: ActionHistoryItem[]; totalAffected?: number; photoIds: number[]; tag: string; syncXmp: boolean }
  | { kind: 'tag_remove'; label: string; detail?: string; tagColorHex?: string; items?: ActionHistoryItem[]; totalAffected?: number; photoIds: number[]; tag: string; syncXmp: boolean }
  | { kind: 'collection_add'; label: string; detail?: string; items?: ActionHistoryItem[]; totalAffected?: number; collectionId: number; collectionName: string; photoIds: number[] }
  | { kind: 'collection_remove'; label: string; detail?: string; items?: ActionHistoryItem[]; totalAffected?: number; collectionId: number; collectionName: string; photoIds: number[] };

function formatDateTimeNow(): string {
  const now = new Date();
  const datePart = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const timePart = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${datePart} · ${timePart}`;
}

function formatShortDateNow(): string {
  return new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function saveRecent(path: string): string[] {
  const clean = path.trim();
  if (!clean) return loadRecents();
  const next = [clean, ...loadRecents().filter((p) => p !== clean)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

export function App() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
    applyThemeToDocument(next);
  }, []);

  useEffect(() => {
    applyThemeToDocument(settings);
  }, [settings]);

  const [hasExportedOnce, setHasExportedOnce] = useState<boolean>(() => {
    try {
      return localStorage.getItem(EXPORTED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [isMobileLayout, setIsMobileLayout] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isMobilePlatform() || window.innerWidth < 900;
  });

  const [mobileUiMode, setMobileUiMode] = useState<'simple' | 'full'>(() => {
    try {
      const saved = localStorage.getItem('chronovault.mobileUiMode.v1');
      if (saved === 'full' || saved === 'simple') return saved;
    } catch {
      // ignore
    }
    return 'simple';
  });

  const toggleMobileUiMode = useCallback(() => {
    setMobileUiMode((prev) => {
      const next = prev === 'simple' ? 'full' : 'simple';
      try {
        localStorage.setItem('chronovault.mobileUiMode.v1', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onResize = () => {
      const mobile = isMobilePlatform() || window.innerWidth < 900;
      setIsMobileLayout(mobile);
      if (!mobile) {
        setViewMode((v) => (v === 'home' ? 'grid' : v));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isMobilePlatform() || window.innerWidth < 900;
  });
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isMobilePlatform() || window.innerWidth < 900;
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== 'undefined' && (isMobilePlatform() || window.innerWidth < 900)) {
      return 'home';
    }
    return 'grid';
  });
  const returnFromLoupeRef = useRef<'compare' | 'survey' | null>(null);

  const [nav, setNav] = useState<NavFilter>({ kind: 'all' });
  const [largestPreset, setLargestPreset] = useState<'all' | 'videos' | 'gt10mb' | 'gt50mb' | 'photos'>('all');
  const [queryText, setQueryText] = useState('');
  const [debouncedQueryText, setDebouncedQueryText] = useState('');
  const [tagMatchMode, setTagMatchMode] = useState<TagMatchMode>('and');
  const [includeTags, setIncludeTags] = useState<string[]>([]);
  const [excludeTags, setExcludeTags] = useState<string[]>([]);
  const [flagFilter, setFlagFilter] = useState<PhotoFlag | null>(null);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [colorFilters, setColorFilters] = useState<ColorLabel[]>([]);
  const [mediaTypeFilters, setMediaTypeFilters] = useState<AutoCategory[]>([]);
  const [folderCategoryCounts, setFolderCategoryCounts] = useState<{
    path: string;
    total: number;
    counts: Record<AutoCategory, number>;
  } | null>(null);
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [searchStudioOpen, setSearchStudioOpen] = useState(false);
  const [searchFacets, setSearchFacets] = useState<SearchFacets | null>(null);
  const [customSmartViews, setCustomSmartViews] = useState<SmartView[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_SMART_VIEWS_KEY);
      return raw ? (JSON.parse(raw) as SmartView[]) : [];
    } catch {
      return [];
    }
  });
  const [activeDateKey, setActiveDateKey] = useState<string | null>(null);
  const [pageLimit, setPageLimit] = useState(500);
  const [gridColCount, setGridColCount] = useState(4);
  const [totalMatches, setTotalMatches] = useState(0);
  const [sortBy, setSortBy] = useState<SortOrder>('date_desc');

  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [analytics, setAnalytics] = useState<VaultAnalytics | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [folders, setFolders] = useState<FolderNode[]>([]);
  const [collections, setCollections] = useState<CollectionInfo[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [months, setMonths] = useState<MonthBucket[]>([]);
  const [monthCleanState, setMonthCleanState] = useState<{ open: boolean; month: string | null }>({
    open: false,
    month: null,
  });
  const [rules, setRules] = useState<RuleConfigFile | null>(null);
  const [recentFolders, setRecentFolders] = useState<string[]>(() => loadRecents());

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const lastSelectedRef = useRef<number | null>(null);

  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [actionHistory, setActionHistory] = useState<ActionHistoryEntry[]>([]);
  const historyLoadedVaultRef = useRef<string>('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [undoingHistoryId, setUndoingHistoryId] = useState<string | null>(null);
  const [deleteRejectedTarget, setDeleteRejectedTarget] = useState<'all' | PhotoRecord[] | null>(null);
  const [deletingRejected, setDeletingRejected] = useState(false);
  const [spaceFreedModal, setSpaceFreedModal] = useState<{
    freedBytes: number;
    deletedCount: number;
    lifetimeBytes: number;
  } | null>(null);
  const [notableUpdateBanner, setNotableUpdateBanner] = useState<UpdateCheckResult | null>(null);
  const [surveyBatchOffset, setSurveyBatchOffset] = useState(0);
  const lastAutoScanRef = useRef<number>(0);
  const autoScanningRef = useRef<boolean>(false);
  const [animFeedback, setAnimFeedback] = useState<Record<number, AnimFeedbackItem>>({});

  const [dryRunReport, setDryRunReport] = useState<DryRunReport | null>(null);
  const [dedupeReport, setDedupeReport] = useState<DuplicateGroupsReport | null>(null);
  const [activeProgress, setActiveProgress] = useState<ProgressPayload | null>(null);
  const [explicitComparePhotos, setExplicitComparePhotos] = useState<PhotoRecord[] | null>(null);
  const [phashThreshold, setPhashThreshold] = useState(settings.defaultPhashThreshold);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [smartRulesOpen, setSmartRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('prefs');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState<boolean>(() => !settings.walkthroughCompleted);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; target: ContextMenuTarget } | null>(null);
  const [droppedPaths, setDroppedPaths] = useState<string[]>([]);
  const [dragHovering, setDragHovering] = useState(false);
  const [draggingPhotoIds, setDraggingPhotoIds] = useState<number[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportInitialTag, setExportInitialTag] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [ejecting, setEjecting] = useState(false);
  const [ejectedVault, setEjectedVault] = useState<{ vaultRoot: string; closingApp: boolean } | null>(null);
  const [loupeDateScope, setLoupeDateScope] = useState<{ key: string; label: string; ids?: number[] } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const catalogReqIdRef = useRef(0);
  const metaLoadedVaultRef = useRef<string>('');
  const [thumbPromptOpen, setThumbPromptOpen] = useState(false);
  const [buildingThumbs, setBuildingThumbs] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [appVersion, setAppVersion] = useState<string>(APP_FALLBACK_VERSION);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressPayload | null>(null);
  const [mobileSheet, setMobileSheet] = useState<MobileSheetKind>(null);
  const [tagModal, setTagModal] = useState<
    { mode: 'rename' | 'merge'; tag: TagInfo } | { mode: 'manage'; tag: null } | null
  >(null);
  const [recentTags, setRecentTags] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('chronovault_recent_tags_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as string[];
      return Array.isArray(parsed) ? parsed.slice(0, 15) : [];
    } catch {
      return [];
    }
  });
  const [toast, setToast] = useState<StudioToastData | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (
      message: string,
      kind: StudioToastKind = 'info',
      icon?: string,
      action?: { label: string; onClick: () => void },
      detail?: string,
      stackPreview?: StudioToastStackPreview,
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      const id = ++toastSeqRef.current;
      const durationMs = kind === 'working' ? undefined : action ? 5600 : 3400;
      if (stackPreview && stackPreview.thumbs.length > 0) {
        playUiTick(stackPreview.accent === 'reject' ? 'reject' : 'stack', settings.enableUiSounds);
      }
      setToast({
        id,
        title: message,
        detail,
        kind,
        icon,
        durationMs,
        actionLabel: action?.label,
        onAction: action?.onClick,
        stackPreview,
      });
      if (durationMs !== undefined) {
        toastTimerRef.current = window.setTimeout(() => {
          setToast((prev) => (prev?.id === id ? null : prev));
          toastTimerRef.current = null;
        }, durationMs);
      }
    },
    [],
  );

  const buildStackThumbs = useCallback(
    (ids: number[]): string[] => {
      const vaultRoot = status?.vaultRoot ?? '';
      if (!vaultRoot || ids.length === 0) return [];
      const linked = status?.linkedFolders ?? [];
      const idSet = new Set(ids);
      const out: string[] = [];
      for (const p of photos) {
        if (!idSet.has(p.id)) continue;
        out.push(resolvePhotoThumbUrl(vaultRoot, p, linked, true, 240));
        if (out.length >= 3) break;
      }
      return out;
    },
    [photos, status?.linkedFolders, status?.vaultRoot],
  );

  const triggerAnim = useCallback(
    (ids: number[], kind: AnimFeedbackItem['kind'], label: string) => {
      if (!settings.enableAnimations || ids.length === 0) return;
      const ts = Date.now();
      setAnimFeedback((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          next[id] = { kind, label, ts };
        }
        return next;
      });
      window.setTimeout(() => {
        setAnimFeedback((prev) => {
          const next = { ...prev };
          for (const id of ids) {
            if (next[id]?.ts === ts) delete next[id];
          }
          return next;
        });
      }, 720);
    },
    [settings.enableAnimations],
  );

  const pushHistory = useCallback((entry: ActionHistoryEntry) => {
    setActionHistory((prev) => [entry, ...prev].slice(0, 200));
  }, []);

  const buildHistoryItems = useCallback(
    (
      ids: number[],
      annotate?: (p: PhotoRecord) => { before?: string; after?: string },
      sourcePhotos?: PhotoRecord[],
    ): ActionHistoryItem[] => {
      const list = sourcePhotos ?? photos;
      const map = new Map(list.map((p) => [p.id, p]));
      const out: ActionHistoryItem[] = [];
      for (const id of ids.slice(0, 50)) {
        const p = map.get(id);
        if (!p) continue;
        const slash = p.relPath.lastIndexOf('/');
        const rawDir = slash >= 0 ? p.relPath.slice(0, slash) : '';
        const folder = rawDir
          ? formatFolderDisplayPath(rawDir, status?.linkedFolders ?? [])
          : undefined;
        const note = annotate ? annotate(p) : undefined;
        out.push({
          id: p.id,
          fileName: p.fileName,
          relPath: p.relPath,
          folder,
          sizeBytes: p.sizeBytes,
          before: note?.before,
          after: note?.after,
        });
      }
      return out;
    },
    [photos, status?.linkedFolders],
  );

  // Load persisted vault history whenever a vault mounts
  useEffect(() => {
    if (!status?.vaultRoot) return;
    if (historyLoadedVaultRef.current === status.vaultRoot) return;
    historyLoadedVaultRef.current = status.vaultRoot;
    let cancelled = false;
    void cvClient
      .loadActionHistory()
      .then((raw) => {
        if (cancelled) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setActionHistory(parsed.slice(0, 200) as ActionHistoryEntry[]);
        }
      })
      .catch(() => {
        // ignore invalid/missing history file
      });
    return () => {
      cancelled = true;
    };
  }, [status?.vaultRoot]);

  // Debounced portable persistence to vault/history.json
  useEffect(() => {
    if (!status?.vaultRoot || status.readOnly) return;
    if (historyLoadedVaultRef.current !== status.vaultRoot) return;
    const timer = window.setTimeout(() => {
      void cvClient.saveActionHistory(JSON.stringify(actionHistory.slice(0, 200))).catch(() => {
        // ignore transient write errors
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [actionHistory, status?.readOnly, status?.vaultRoot]);

  const photosById = useMemo(() => {
    const map = new Map<number, PhotoRecord>();
    for (const p of photos) map.set(p.id, p);
    return map;
  }, [photos]);

  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((prev) => [...prev.slice(-24), entry]);
    const id = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const ts = formatDateTimeNow();
    const isoDate = new Date().toISOString();
    if (entry.kind === 'run') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: 'rule',
        label: entry.label,
        detail: entry.detail,
        items: entry.items,
        totalAffected: entry.totalAffected,
        undone: false,
        reversible: true,
        kind: 'run',
        runId: entry.runId,
      });
    } else if (entry.kind === 'curation') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: entry.category ?? 'rule',
        label: entry.label,
        detail: entry.detail ?? `${entry.snapshots.length} item(s)`,
        items: entry.items,
        totalAffected: entry.totalAffected ?? entry.snapshots.length,
        undone: false,
        reversible: true,
        kind: 'curation',
        snapshots: entry.snapshots,
      });
    } else if (entry.kind === 'tag_add') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: 'tag',
        label: entry.label,
        detail: entry.detail ?? `${entry.photoIds.length} item(s)`,
        tagColorHex: entry.tagColorHex,
        items: entry.items,
        totalAffected: entry.totalAffected ?? entry.photoIds.length,
        undone: false,
        reversible: true,
        kind: 'tag_add',
        photoIds: entry.photoIds,
        tag: entry.tag,
      });
    } else if (entry.kind === 'tag_remove') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: 'tag',
        label: entry.label,
        detail: entry.detail ?? `${entry.photoIds.length} item(s)`,
        tagColorHex: entry.tagColorHex,
        items: entry.items,
        totalAffected: entry.totalAffected ?? entry.photoIds.length,
        undone: false,
        reversible: true,
        kind: 'tag_remove',
        photoIds: entry.photoIds,
        tag: entry.tag,
      });
    } else if (entry.kind === 'collection_add') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: 'collection',
        label: entry.label,
        detail: entry.detail ?? `${entry.photoIds.length} item(s)`,
        items: entry.items,
        totalAffected: entry.totalAffected ?? entry.photoIds.length,
        undone: false,
        reversible: true,
        kind: 'collection_add',
        collectionId: entry.collectionId,
        collectionName: entry.collectionName,
        photoIds: entry.photoIds,
      });
    } else if (entry.kind === 'collection_remove') {
      pushHistory({
        id,
        timestamp: ts,
        isoDate,
        category: 'collection',
        label: entry.label,
        detail: entry.detail ?? `${entry.photoIds.length} item(s)`,
        items: entry.items,
        totalAffected: entry.totalAffected ?? entry.photoIds.length,
        undone: false,
        reversible: true,
        kind: 'collection_remove',
        collectionId: entry.collectionId,
        collectionName: entry.collectionName,
        photoIds: entry.photoIds,
      });
    }
  }, [pushHistory]);

  const refreshCatalog = useCallback(async (includeMeta = true) => {
    const folderPrefix =
      nav.kind === 'folder'
        ? nav.path === '.'
          ? ''
          : nav.path
        : nav.kind === 'inbox'
          ? 'inbox'
          : undefined;
    const statusFilter =
      nav.kind === 'quarantine'
        ? ('quarantined' as const)
        : nav.kind === 'picked' || nav.kind === 'rejected' || nav.kind === 'favorites' || nav.kind === 'largest'
          ? ('active' as const)
          : undefined;
    const untaggedOnly = nav.kind === 'untagged';
    const effectiveFlag =
      nav.kind === 'picked' ? 'pick' : nav.kind === 'rejected' ? 'reject' : flagFilter ?? undefined;
    const effectiveFavOnly =
      nav.kind === 'favorites' || favoriteOnly || (nav.kind === 'smart' && nav.view.id === 'sv-favorites');
    const effectiveText =
      nav.kind === 'smart' && nav.view.query
        ? [nav.view.query, debouncedQueryText].filter(Boolean).join(' ')
        : debouncedQueryText || undefined;

    const searchReq: SearchQuery = {
      text: effectiveText,
      includeTags,
      includeTagsMode: tagMatchMode,
      excludeTags,
      folderPrefix,
      status: statusFilter,
      untaggedOnly,
      flag: effectiveFlag,
      favoriteOnly: effectiveFavOnly,
      colorLabels: colorFilters,
      year: yearFilter ?? undefined,
      dateFrom: dateFrom ?? undefined,
      dateTo: dateTo ?? undefined,
      collectionId: nav.kind === 'collection' ? nav.collection.id : undefined,
      autoCategory:
        nav.kind === 'category'
          ? nav.category
          : nav.kind === 'largest' && largestPreset === 'videos'
            ? 'video'
            : nav.kind === 'largest' && largestPreset === 'photos'
              ? 'photo'
              : undefined,
      autoCategories: mediaTypeFilters.length > 0 ? mediaTypeFilters : undefined,
      blurryOrDarkOnly: nav.kind === 'blurry_dark',
      minSizeBytes:
        nav.kind === 'largest' && largestPreset === 'gt10mb'
          ? 10 * 1024 * 1024
          : nav.kind === 'largest' && largestPreset === 'gt50mb'
            ? 50 * 1024 * 1024
            : undefined,
      sortBy: nav.kind === 'largest' ? 'size_desc' : sortBy,
      limit: pageLimit,
    };

    const reqId = ++catalogReqIdRef.current;
    const [page, nextFacets, nextAnalytics] = await Promise.all([
      cvClient.searchPhotos(searchReq),
      searchStudioOpen ? cvClient.getSearchFacets(searchReq) : Promise.resolve(null),
      viewMode === 'dashboard' ? cvClient.getVaultAnalytics() : Promise.resolve(null),
    ]);
    if (reqId !== catalogReqIdRef.current) return;

    setPhotos(page.items);
    setTotalMatches(page.total);
    if (nextFacets) setSearchFacets(nextFacets);
    if (nextAnalytics) setAnalytics(nextAnalytics);

    // Only re-fetch structural metadata (tags, folders, collections, years, rules) when vault changes or mutated
    if (includeMeta) {
      const [nextTags, nextFolders, nextCols, nextYears, nextMonths, nextRules] = await Promise.all([
        cvClient.listTags(),
        cvClient.listFolders(),
        cvClient.listCollections(),
        cvClient.listYears(),
        cvClient.listMonths(),
        cvClient.getRules(),
      ]);
      if (reqId !== catalogReqIdRef.current) return;
      setTags(nextTags);
      setFolders(nextFolders);
      setCollections(nextCols);
      setAvailableYears(nextYears);
      setMonths(nextMonths);
      setRules(nextRules);
    }
  }, [nav, largestPreset, debouncedQueryText, includeTags, tagMatchMode, excludeTags, flagFilter, favoriteOnly, colorFilters, mediaTypeFilters, yearFilter, dateFrom, dateTo, sortBy, viewMode, pageLimit, searchStudioOpen]);

  // Debounce search text (120ms) so fast typing never hammers SQLite on every keystroke
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQueryText(queryText), 120);
    return () => window.clearTimeout(t);
  }, [queryText]);

  // Listen to live backend progress events (import, scan, thumbnails, export, apply, empty quarantine)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenProgress((payload) => {
      setActiveProgress(payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Read-only status refresh — NEVER re-mounts SQLite (eliminates false WAL warnings!)
  const refreshStatus = useCallback(async () => {
    const st = await cvClient.getVaultStatus();
    setStatus(st);
    return st;
  }, []);

  const mountAndScanFolder = useCallback(
    async (vaultRoot: string, portable: boolean, doScan: boolean) => {
      try {
        setBannerDismissed(false);
        setEjectedVault(null);
        const st = await cvClient.mountVault(vaultRoot, portable);
        setStatus(st);
        setRecentFolders(saveRecent(st.vaultRoot));
        setUndoStack([]);
        if (doScan && !st.readOnly) {
          setScanning(true);
          try {
            const sum = await cvClient.scanVault(st.vaultRoot, true);
            await refreshStatus();
            showToast(
              `Opened folder: ${sum.scannedFiles} photo(s) indexed (${sum.added} new).`,
              'success',
              ASSETS.driveMount,
            );
          } finally {
            setScanning(false);
          }
        }
        await refreshCatalog();
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Could not open folder: ${msg}`, 'error');
      }
    },
    [refreshCatalog, refreshStatus, showToast],
  );

  // Initial portable mount + Range video server + non-blocking background auto-scan on Tauri startup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await initMediaServerBase();
      const initialRoot = isTauriRuntime() ? '.' : 'E:\\ChronoVault Portable';
      try {
        const st = await cvClient.mountVault(initialRoot, true);
        if (cancelled) return;
        // Immediately show the mounted catalog (e.g. 7,000+ indexed files) before any background scan runs!
        setStatus(st);
        if (isTauriRuntime() && !st.readOnly && (st.linkedFolders?.length ?? 0) > 0) {
          void cvClient
            .scanVault(st.vaultRoot, true)
            .then(async (sum) => {
              if (cancelled) return;
              if (sum.added > 0 || sum.updated > 0 || sum.markedMissing > 0) {
                const refreshed = await cvClient.getVaultStatus();
                if (!cancelled) setStatus(refreshed);
              }
            })
            .catch(() => {
              // keep mounted catalog visible cleanly
            });
        }
      } catch (err) {
        if (!cancelled) {
          const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
          showToast(`Could not mount vault: ${msg}`, 'error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On Android, if initial launch fell back to app-private sandbox before "All Files Access" was granted,
  // automatically re-mount /storage/emulated/0/ChronoVault as soon as the user returns from Settings.
  useEffect(() => {
    if (!isTauriRuntime() || !isAndroidPlatform()) return;
    const isPrivateSandbox =
      !status?.vaultRoot ||
      status.vaultRoot.startsWith('/data/data/') ||
      status.vaultRoot.startsWith('/data/user/');
    if (!isPrivateSandbox) return;

    const trySwitchToExternal = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void cvClient
        .mountVault('.', true)
        .then((st) => {
          if (st.vaultRoot && st.vaultRoot !== status?.vaultRoot) {
            setStatus(st);
          }
        })
        .catch(() => {
          // ignore until permission is granted
        });
    };
    window.addEventListener('focus', trySwitchToExternal);
    document.addEventListener('visibilitychange', trySwitchToExternal);
    return () => {
      window.removeEventListener('focus', trySwitchToExternal);
      document.removeEventListener('visibilitychange', trySwitchToExternal);
    };
  }, [status?.vaultRoot]);

  const activeVaultRoot = status?.vaultRoot ?? '';
  useEffect(() => {
    if (!activeVaultRoot) return;
    const needMeta = metaLoadedVaultRef.current !== activeVaultRoot;
    metaLoadedVaultRef.current = activeVaultRoot;
    void refreshCatalog(needMeta);
  }, [activeVaultRoot, refreshCatalog]);

  // Reset pagination when navigating or changing filters so queries stay fast
  useEffect(() => {
    setPageLimit(500);
  }, [
    nav,
    debouncedQueryText,
    includeTags,
    excludeTags,
    flagFilter,
    favoriteOnly,
    colorFilters,
    mediaTypeFilters,
    yearFilter,
    dateFrom,
    dateTo,
    sortBy,
  ]);

  // Native Tauri drag-and-drop listener
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'enter' || event.payload.type === 'over') {
          setDragHovering(true);
        } else if (event.payload.type === 'drop') {
          setDragHovering(false);
          if (event.payload.paths.length > 0) {
            setDroppedPaths(event.payload.paths);
            setAddModalOpen(true);
          }
        } else {
          setDragHovering(false);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  const loupePhotos = useMemo(() => {
    if (!loupeDateScope) return photos;
    let scoped: PhotoRecord[];
    if (loupeDateScope.ids && loupeDateScope.ids.length > 0) {
      const idSet = new Set(loupeDateScope.ids);
      scoped = photos.filter((p) => idSet.has(p.id));
    } else {
      scoped = photos.filter((p) => {
        const k = (p.takenAt ?? '').slice(0, 10) || 'undated';
        return k === loupeDateScope.key;
      });
    }
    // Bulletproof fallback: never strand LoupeView on an empty list
    if (scoped.length === 0) return photos;
    const targetId = lastSelectedRef.current ?? Array.from(selectedIds)[0];
    if (targetId !== undefined && !scoped.some((p) => p.id === targetId)) {
      return photos;
    }
    return scoped;
  }, [photos, loupeDateScope, selectedIds]);

  const activeSequence = useMemo(() => {
    if (viewMode === 'loupe' && explicitComparePhotos && explicitComparePhotos.length > 0) {
      return explicitComparePhotos;
    }
    if (viewMode === 'loupe' && loupeDateScope) return loupePhotos;
    return photos;
  }, [viewMode, explicitComparePhotos, loupeDateScope, loupePhotos, photos]);

  const activePhotoIndex = useMemo(() => {
    if (activeSequence.length === 0) return -1;
    const targetId = lastSelectedRef.current ?? Array.from(selectedIds)[0];
    const idx = activeSequence.findIndex((p) => p.id === targetId);
    return idx >= 0 ? idx : 0;
  }, [activeSequence, selectedIds]);

  const activePhoto = activePhotoIndex >= 0 ? activeSequence[activePhotoIndex] : null;

  const stepPhoto = useCallback(
    (delta: number, extendRange = false) => {
      if (activeSequence.length === 0) return;
      const cur = activePhotoIndex >= 0 ? activePhotoIndex : 0;
      const nextIdx = Math.max(0, Math.min(activeSequence.length - 1, cur + delta));
      const nextId = activeSequence[nextIdx].id;
      lastSelectedRef.current = nextId;
      if (extendRange) {
        const start = Math.min(cur, nextIdx);
        const end = Math.max(cur, nextIdx);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = start; i <= end; i++) {
            next.add(activeSequence[i].id);
          }
          return next;
        });
      } else {
        setSelectedIds(new Set([nextId]));
      }
    },
    [activePhotoIndex, activeSequence],
  );

  const handleCurate = useCallback(
    async (
      photoIds: number[],
      patch: { flag?: PhotoFlag; rating?: number; colorLabel?: ColorLabel },
      allowAdvance = false,
      recordUndo = true,
    ) => {
      if (!status || status.readOnly || photoIds.length === 0) return;
      const idSetRaw = new Set(photoIds);
      const changedPhotos = photos.filter((p) => {
        if (!idSetRaw.has(p.id)) return false;
        const flagDiff = patch.flag !== undefined && patch.flag !== p.flag;
        const ratingDiff = patch.rating !== undefined && patch.rating !== p.rating;
        const colorDiff = patch.colorLabel !== undefined && patch.colorLabel !== p.colorLabel;
        return flagDiff || ratingDiff || colorDiff;
      });
      if (changedPhotos.length === 0) return;
      const changedIds = changedPhotos.map((p) => p.id);
      const idSet = new Set(changedIds);
      const snapshots = changedPhotos.map((p) => ({
        id: p.id,
        flag: p.flag,
        rating: p.rating,
        colorLabel: p.colorLabel,
      }));

      // Optimistic 0ms UI update so weak PCs feel instant
      setPhotos((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          return {
            ...p,
            flag: patch.flag ?? p.flag,
            rating: patch.rating ?? p.rating,
            colorLabel: patch.colorLabel ?? p.colorLabel,
          };
        }),
      );
      if (patch.flag === 'pick') triggerAnim(changedIds, 'pick', '✓ KEEP');
      else if (patch.flag === 'reject') triggerAnim(changedIds, 'reject', '✕ REJECT');
      else if (patch.rating !== undefined) triggerAnim(changedIds, 'rate', patch.rating > 0 ? '❤️ FAVORITE' : 'Unfavorited');
      else if (patch.colorLabel !== undefined) triggerAnim(changedIds, 'color', patch.colorLabel === 'none' ? 'Cleared' : patch.colorLabel.toUpperCase());

      try {
        await cvClient.setPhotoCuration(changedIds, patch.flag, patch.rating, patch.colorLabel);
        if (recordUndo && snapshots.length > 0) {
          let label = `Updated ${snapshots.length} item(s)`;
          let category: ActionHistoryCategory = 'rule';
          let items: ActionHistoryItem[] = [];
          if (patch.flag === 'reject') {
            label = `Marked ${snapshots.length} item${snapshots.length === 1 ? '' : 's'} as Rejected`;
            category = 'reject';
            items = buildHistoryItems(photoIds, () => ({ before: 'Active', after: 'Rejected' }));
          } else if (patch.flag === 'unflagged') {
            label = `Restored ${snapshots.length} item${snapshots.length === 1 ? '' : 's'} from Rejected`;
            category = 'reject';
            items = buildHistoryItems(photoIds, (p) => ({
              before: p.flag === 'reject' ? 'Rejected' : 'Flagged',
              after: 'Active',
            }));
          } else if (patch.rating !== undefined && patch.rating > 0) {
            label = `Favorited ${snapshots.length} item${snapshots.length === 1 ? '' : 's'}`;
            category = 'favorite';
            items = buildHistoryItems(photoIds, () => ({ before: 'Normal', after: 'Favorite' }));
          } else if (patch.rating !== undefined && patch.rating === 0) {
            label = `Removed Favorite from ${snapshots.length} item${snapshots.length === 1 ? '' : 's'}`;
            category = 'favorite';
            items = buildHistoryItems(photoIds, () => ({ before: 'Favorite', after: 'Normal' }));
          } else {
            items = buildHistoryItems(photoIds);
          }
          pushUndo({ kind: 'curation', category, label, items, totalAffected: snapshots.length, snapshots });
        }

        const removedFromCurrentView =
          (nav.kind === 'rejected' && patch.flag !== undefined && patch.flag !== 'reject') ||
          (nav.kind === 'picked' && patch.flag !== undefined && patch.flag !== 'pick') ||
          (flagFilter !== null && patch.flag !== undefined && patch.flag !== flagFilter) ||
          ((favoriteOnly || nav.kind === 'favorites') && patch.rating !== undefined && patch.rating === 0);

        const needsFullRefilter =
          !removedFromCurrentView &&
          ((patch.flag !== undefined && (flagFilter !== null || nav.kind === 'picked' || nav.kind === 'rejected')) ||
            (patch.rating !== undefined && (favoriteOnly || nav.kind === 'favorites' || sortBy === 'rating_desc')) ||
            (patch.colorLabel !== undefined && colorFilters.length > 0));

        if (removedFromCurrentView) {
          // Find the nearest surviving neighbor so scroll position and Loupe stay right where the user was
          const firstRemovedIdx = photos.findIndex((p) => idSet.has(p.id));
          let neighbor: PhotoRecord | null = null;
          if (firstRemovedIdx >= 0) {
            for (let i = firstRemovedIdx + 1; i < photos.length; i++) {
              if (!idSet.has(photos[i].id)) {
                neighbor = photos[i];
                break;
              }
            }
            if (!neighbor) {
              for (let i = firstRemovedIdx - 1; i >= 0; i--) {
                if (!idSet.has(photos[i].id)) {
                  neighbor = photos[i];
                  break;
                }
              }
            }
          }
          lastSelectedRef.current = neighbor ? neighbor.id : null;
          setSelectedIds((prev) => {
            const next = new Set<number>();
            for (const id of prev) {
              if (!idSet.has(id)) next.add(id);
            }
            if (viewMode === 'loupe' && next.size === 0 && neighbor) {
              next.add(neighbor.id);
            }
            return next;
          });
          setPhotos((prev) => prev.filter((p) => !idSet.has(p.id)));
          setTotalMatches((prev) => Math.max(0, prev - changedIds.length));
          if (nav.kind === 'rejected' && patch.flag === 'unflagged') {
            showToast(
              `Restored ${changedIds.length} photo${changedIds.length === 1 ? '' : 's'} to Library`,
              'success',
              undefined,
              { label: 'Undo', onClick: () => void handleUndo() },
            );
          }
        } else if (needsFullRefilter) {
          await refreshCatalog();
        }
        await refreshStatus();
        if (patch.flag === 'reject' && photoIds.length >= 2) {
          showToast(
            `${photoIds.length} photos marked Rejected`,
            'info',
            undefined,
            { label: 'Undo', onClick: () => void handleUndo() },
            undefined,
            {
              thumbs: buildStackThumbs(photoIds),
              count: photoIds.length,
              subtitle: 'Review in Trash (Rejected) before deleting from device',
              accent: 'reject',
            },
          );
        }
        if (!removedFromCurrentView && allowAdvance && settings.autoAdvance && photoIds.length === 1 && photos.length > 1) {
          stepPhoto(1);
        }
      } catch (err) {
        // Revert optimistic update cleanly on error
        const snapMap = new Map(snapshots.map((s) => [s.id, s]));
        setPhotos((prev) =>
          prev.map((p) => {
            const s = snapMap.get(p.id);
            return s ? { ...p, flag: s.flag, rating: s.rating, colorLabel: s.colorLabel } : p;
          }),
        );
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Update failed: ${msg}`, 'error');
      }
    },
    [colorFilters.length, favoriteOnly, flagFilter, nav.kind, photos, pushUndo, refreshCatalog, refreshStatus, settings.autoAdvance, showToast, sortBy, status, stepPhoto, triggerAnim],
  );

  const handleCancelOperation = useCallback(async () => {
    setCancelling(true);
    try {
      await cvClient.cancelActiveOperation();
      showToast('Stopping current action cleanly…', 'info');
    } catch {
      // ignore cancel errors
    } finally {
      window.setTimeout(() => setCancelling(false), 600);
    }
  }, [showToast]);

  const maybePromptFastThumbs = useCallback(
    (totalCount: number) => {
      if (
        !settings.useFastThumbnails &&
        !settings.thumbPromptDecided &&
        totalCount >= settings.thumbPromptThreshold
      ) {
        setThumbPromptOpen(true);
      }
    },
    [settings.thumbPromptDecided, settings.thumbPromptThreshold, settings.useFastThumbnails],
  );

  const handleGenerateThumbnails = useCallback(
    async (enableAfter = true) => {
      if (!status || status.readOnly) return;
      setBuildingThumbs(true);
      try {
        const res = await cvClient.generateThumbnails(settings.thumbCacheMaxMb);
        if (enableAfter) {
          updateSettings({
            ...settings,
            useFastThumbnails: true,
            thumbPromptDecided: true,
          });
        }
        const mb = (res.cacheBytes / (1024 * 1024)).toFixed(1);
        showToast(
          `Fast thumbnails ready: ${res.generated} created, ${res.existing} cached (${mb} MB). Loupe/Compare still show full originals.`,
          'success',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Thumbnail cache failed: ${msg}`, 'error');
      } finally {
        setBuildingThumbs(false);
        setActiveProgress(null);
      }
    },
    [settings, showToast, status, updateSettings],
  );

  const handleClearThumbCache = useCallback(async () => {
    try {
      const removed = await cvClient.clearThumbCache();
      updateSettings({ ...settings, useFastThumbnails: true });
      showToast(`Cleared ${removed} cached thumbnail(s). Previews will regenerate automatically as you browse.`, 'info');
    } catch (err) {
      const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
      showToast(`Could not clear cache: ${msg}`, 'error');
    }
  }, [settings, showToast, updateSettings]);

  const handleLinkFolders = useCallback(
    async (folderPaths: string[]) => {
      if (!status) return;
      setImporting(true);
      try {
        await cvClient.linkFolders(folderPaths);
        setAddModalOpen(false);
        setDroppedPaths([]);
        setScanning(true);
        const sum = await cvClient.scanVault(status.vaultRoot, true);
        await refreshCatalog();
        const st = await refreshStatus();
        maybePromptFastThumbs(st.totalPhotos);
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'folder',
          label: `Linked ${folderPaths.length} folder${folderPaths.length === 1 ? '' : 's'}`,
          detail: `${sum.added} new item(s) indexed in place`,
          items: folderPaths.map((fp) => ({
            fileName: fp.split(/[\\/]/).filter(Boolean).pop() || fp,
            folder: fp,
            after: 'Linked',
          })),
          totalAffected: folderPaths.length,
          undone: false,
          reversible: false,
          kind: 'folder_link',
          folderCount: folderPaths.length,
          addedCount: sum.added,
        });
        showToast(
          `Linked ${folderPaths.length} folder(s) in place (0 files copied · ${sum.added} new indexed).`,
          'success',
          ASSETS.driveMount,
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Link failed: ${msg}`, 'error');
      } finally {
        setImporting(false);
        setScanning(false);
        setActiveProgress(null);
      }
    },
    [maybePromptFastThumbs, pushHistory, refreshCatalog, refreshStatus, showToast, status],
  );

  // Fetch exact unpaginated SQL category counts for the active folder (accurate even with >500 items or active filters)
  useEffect(() => {
    if (nav.kind !== 'folder' || !status?.vaultRoot) {
      setFolderCategoryCounts(null);
      return;
    }
    let cancelled = false;
    const targetPath = nav.path;
    void cvClient
      .getSearchFacets({
        includeTags: [],
        excludeTags: [],
        folderPrefix: targetPath,
        status: 'active',
        offset: 0,
        limit: 1,
      })
      .then((facets) => {
        if (cancelled) return;
        const cc = facets.categoryCounts ?? {};
        setFolderCategoryCounts({
          path: targetPath,
          total: facets.totalMatches,
          counts: {
            photo: cc.photo ?? 0,
            video: cc.video ?? 0,
            screenshot: cc.screenshot ?? 0,
            messaging: cc.messaging ?? 0,
            document: cc.document ?? 0,
          },
        });
      })
      .catch(() => {
        // ignore transient facet lookup failures
      });
    return () => {
      cancelled = true;
    };
  }, [nav, status?.vaultRoot, status?.totalPhotos]);

  const handleCheckForUpdates = useCallback(
    async (manual: boolean) => {
      if (checkingUpdate) return;
      if (manual) setCheckingUpdate(true);
      try {
        const res = await checkForAppUpdate({
          force: manual,
          staleAfterMs: manual ? undefined : 6 * 60 * 60 * 1000,
        });
        if (!res) {
          if (manual) {
            showToast('Could not reach update server (offline or unavailable).', 'info');
          }
          return;
        }
        if (res.hasUpdate) {
          if (manual) {
            setAvailableUpdate(res);
          } else if (res.latestVersion !== settings.skippedUpdateVersion) {
            // Tiered, non-intrusive update notices:
            // - Small patch (v2.10.x): silent — never interrupts with a popup
            // - Notable release (v2.11.0+): slim dismissible banner with 10-day cooldown
            const tier = classifyUpdateTier(res.currentVersion, res.latestVersion);
            if (tier === 'notable' && !isUpdateBannerInCooldown(res.latestVersion)) {
              setNotableUpdateBanner(res);
            }
          }
        } else if (manual) {
          showToast(`You're on the latest version (v${res.currentVersion}).`, 'success');
        }
      } finally {
        if (manual) setCheckingUpdate(false);
      }
    },
    [checkingUpdate, settings.skippedUpdateVersion, showToast],
  );

  // Load running app version & celebrate first launch after an update
  useEffect(() => {
    let cancelled = false;
    void getCurrentAppVersion().then((ver) => {
      if (cancelled) return;
      setAppVersion(ver);
      const prev = detectJustUpdatedFrom(ver);
      if (prev) {
        window.setTimeout(() => {
          showToast(
            `Updated ChronoVault from v${prev} to v${ver} — your library & tags are intact.`,
            'success',
          );
        }, 900);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Listen to backend self-updater download/apply progress (Desktop Tauri + Android DownloadManager)
  useEffect(() => {
    const win = window as unknown as {
      __chronovaultAndroidUpdateProgress?: (payload: UpdateProgressPayload) => void;
    };
    win.__chronovaultAndroidUpdateProgress = (payload: UpdateProgressPayload) => {
      setUpdateProgress(payload);
      if (payload.phase === 'error' || payload.phase === 'permission') {
        setUpdatingApp(false);
        showToast(payload.message, payload.phase === 'error' ? 'error' : 'info');
      } else if (payload.phase === 'installing') {
        setUpdatingApp(false);
        setAvailableUpdate(null);
      }
    };
    if (!isTauriRuntime()) {
      return () => {
        delete win.__chronovaultAndroidUpdateProgress;
      };
    }
    let unlisten: (() => void) | null = null;
    void listen<UpdateProgressPayload>('update-progress', (ev) => {
      setUpdateProgress(ev.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      delete win.__chronovaultAndroidUpdateProgress;
      if (unlisten) unlisten();
    };
  }, [showToast]);

  // Re-check for updates on foreground resume when >6h stale
  useEffect(() => {
    if (!settings.checkForUpdates) return;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void handleCheckForUpdates(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [handleCheckForUpdates, settings.checkForUpdates]);

  const handleAutoInstallUpdate = useCallback(
    async (upd: UpdateCheckResult) => {
      if (updatingApp) return;
      if (upd.platformKey === 'android') {
        await cvClient.flushVault().catch(() => {});
        setUpdatingApp(true);
        setUpdateProgress({
          phase: 'downloading',
          downloadedBytes: 0,
          totalBytes: upd.sizeBytes || 0,
          percent: 5,
          message: 'Starting APK download…',
        });
        const started = cvClient.downloadAndroidApk(upd.downloadUrl, upd.fileName, upd.sha256);
        if (!started) {
          setUpdatingApp(false);
          setUpdateProgress(null);
          void cvClient.openExternalUrl(upd.downloadUrl).catch(() => {
            showToast('Could not open browser for download.', 'error');
          });
          setAvailableUpdate(null);
        }
        return;
      }
      if (!isTauriRuntime()) {
        void cvClient.openExternalUrl(upd.downloadUrl).catch(() => {
          showToast('Could not open browser for download.', 'error');
        });
        setAvailableUpdate(null);
        return;
      }
      setUpdatingApp(true);
      setUpdateProgress({
        phase: 'downloading',
        downloadedBytes: 0,
        totalBytes: upd.sizeBytes || 0,
        percent: 5,
        message: 'Downloading update…',
      });
      try {
        const res = await cvClient.downloadAndInstallUpdate(
          upd.downloadUrl,
          upd.fileName,
          upd.sha256 || undefined,
        );
        showToast(res.message, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Auto-update failed: ${msg}`, 'error');
        setUpdatingApp(false);
        setUpdateProgress(null);
      }
    },
    [updatingApp, showToast],
  );

  const handleInstallUpdateFromLocal = useCallback(
    async (pickFolder = false) => {
      if (updatingApp) return;
      if (!isTauriRuntime()) {
        showToast('Local-file update is only available in the desktop app.', 'info');
        return;
      }
      const plat = detectReleasePlatform().key;
      if (plat === 'android') {
        showToast(
          'On Android, tap the downloaded .apk in Downloads to update in place (do not uninstall first).',
          'info',
        );
        return;
      }
      try {
        const filters =
          plat === 'windows'
            ? [{ name: 'ChronoVault Windows Update', extensions: ['zip', 'exe'] }]
            : plat === 'macos'
              ? [{ name: 'ChronoVault macOS Update', extensions: ['dmg', 'app'] }]
              : [{ name: 'ChronoVault Linux AppImage', extensions: ['AppImage', 'appimage'] }];
        const selected = await openDialog({
          directory: pickFolder,
          multiple: false,
          title: pickFolder
            ? 'Select Extracted ChronoVault Portable Folder'
            : 'Select ChronoVault Update File (.zip, .exe, .AppImage, or .dmg)',
          filters: pickFolder ? undefined : filters,
        });
        if (!selected || typeof selected !== 'string') return;

        setUpdatingApp(true);
        setUpdateProgress({
          phase: 'staging',
          downloadedBytes: 0,
          totalBytes: 100,
          percent: 35,
          message: 'Verifying update file…',
        });
        const res = await cvClient.installUpdateFromPath(selected);
        showToast(res.message, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Update failed: ${msg}`, 'error');
        setUpdatingApp(false);
        setUpdateProgress(null);
      }
    },
    [updatingApp, showToast],
  );

  // Clear mobile tag/collection sheet if selection empties (never auto-close the 'more' menu sheet)
  useEffect(() => {
    if (selectedIds.size === 0 && (mobileSheet === 'tags' || mobileSheet === 'collections')) {
      setMobileSheet(null);
    }
  }, [selectedIds.size, mobileSheet]);

  // Native Android Back Button / Edge-Swipe handler (called from MainActivity.kt)
  useEffect(() => {
    const win = window as unknown as { __chronovaultHandleBack?: () => boolean };
    win.__chronovaultHandleBack = () => {
      if (mobileSheet !== null) {
        setMobileSheet(null);
        return true;
      }
      if (ctxMenu) {
        setCtxMenu(null);
        return true;
      }
      if (paletteOpen) {
        setPaletteOpen(false);
        return true;
      }
      if (shortcutsOpen) {
        setShortcutsOpen(false);
        return true;
      }
      if (availableUpdate && !updatingApp) {
        setAvailableUpdate(null);
        return true;
      }
      if (monthCleanState.open) {
        setMonthCleanState({ open: false, month: null });
        return true;
      }
      if (tagModal) {
        setTagModal(null);
        return true;
      }
      if (deleteRejectedTarget) {
        setDeleteRejectedTarget(null);
        return true;
      }
      if (historyOpen) {
        setHistoryOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (addModalOpen) {
        setAddModalOpen(false);
        return true;
      }
      if (exportOpen) {
        setExportOpen(false);
        return true;
      }
      if (viewMode !== 'grid') {
        if (viewMode === 'loupe' && returnFromLoupeRef.current) {
          const dest = returnFromLoupeRef.current;
          returnFromLoupeRef.current = null;
          setViewMode(dest);
          return true;
        }
        if (viewMode === 'compare' || viewMode === 'survey') {
          setExplicitComparePhotos(null);
        }
        setLoupeDateScope(null);
        setViewMode('grid');
        return true;
      }
      if (dedupeReport) {
        setDedupeReport(null);
        if (nav.kind === 'rejected' && photos.length === 0) {
          setNav({ kind: 'all' });
        }
        return true;
      }
      if (smartRulesOpen) {
        setSmartRulesOpen(false);
        return true;
      }
      if (syncOpen) {
        setSyncOpen(false);
        return true;
      }
      if (walkthroughOpen) {
        setWalkthroughOpen(false);
        return true;
      }
      if (searchStudioOpen) {
        setSearchStudioOpen(false);
        return true;
      }
      if (isMobileLayout && !inspectorCollapsed) {
        setInspectorCollapsed(true);
        return true;
      }
      if (isMobileLayout && !sidebarCollapsed) {
        setSidebarCollapsed(true);
        return true;
      }
      if (selectedIds.size > 0) {
        setSelectedIds(new Set());
        lastSelectedRef.current = null;
        return true;
      }
      if (nav.kind !== 'all') {
        setNav({ kind: 'all' });
        return true;
      }
      return false;
    };
    return () => {
      delete win.__chronovaultHandleBack;
    };
  }, [
    mobileSheet,
    ctxMenu,
    paletteOpen,
    shortcutsOpen,
    availableUpdate,
    updatingApp,
    tagModal,
    deleteRejectedTarget,
    historyOpen,
    settingsOpen,
    addModalOpen,
    exportOpen,
    dedupeReport,
    smartRulesOpen,
    syncOpen,
    walkthroughOpen,
    searchStudioOpen,
    isMobileLayout,
    inspectorCollapsed,
    sidebarCollapsed,
    viewMode,
    selectedIds.size,
    nav.kind,
  ]);

  // Silent 24h privacy-first update check on startup
  useEffect(() => {
    if (!settings.checkForUpdates) return;
    const t = window.setTimeout(() => {
      void handleCheckForUpdates(false);
    }, 3500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.checkForUpdates]);

  const handleUnlinkFolder = useCallback(
    async (linkId: string, label?: string) => {
      if (!status) return;
      try {
        await cvClient.unlinkFolder(linkId);
        const prefix = `@link/${linkId}`;
        if (nav.kind === 'folder' && (nav.path === prefix || nav.path.startsWith(`${prefix}/`))) {
          setNav({ kind: 'all' });
        }
        setSelectedIds(new Set());
        await refreshCatalog();
        await refreshStatus();
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'folder',
          label: `Unlinked folder "${label ?? 'folder'}"`,
          detail: 'Original files remain untouched on disk',
          undone: false,
          reversible: false,
          kind: 'folder_unlink',
          folderName: label ?? 'folder',
        });
        showToast(
          `Unlinked "${label ?? 'folder'}" — original files remain untouched on disk.`,
          'info',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Unlink failed: ${msg}`, 'error');
      }
    },
    [nav, pushHistory, refreshCatalog, refreshStatus, showToast, status],
  );

  const handleUnlinkSubfolder = useCallback(
    async (folderRelPath: string, label?: string) => {
      if (!status) return;
      try {
        await cvClient.unlinkSubfolder(folderRelPath);
        if (
          nav.kind === 'folder' &&
          (nav.path === folderRelPath || nav.path.startsWith(`${folderRelPath}/`))
        ) {
          setNav({ kind: 'all' });
        }
        setSelectedIds(new Set());
        await refreshCatalog();
        await refreshStatus();
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'folder',
          label: `Unlinked subfolder "${label ?? folderRelPath}"`,
          detail: 'Original files remain untouched on disk · Re-link anytime in Link Folders',
          undone: false,
          reversible: false,
          kind: 'folder_unlink',
          folderName: label ?? folderRelPath,
        });
        showToast(
          `Unlinked subfolder "${label ?? folderRelPath}" — original files remain untouched on disk.`,
          'info',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Unlink subfolder failed: ${msg}`, 'error');
      }
    },
    [nav, pushHistory, refreshCatalog, refreshStatus, showToast, status],
  );

  const handleRestoreSubfolder = useCallback(
    async (linkId: string, subPath: string) => {
      if (!status) return;
      setImporting(true);
      setScanning(true);
      try {
        await cvClient.restoreSubfolder(linkId, subPath);
        const sum = await cvClient.scanVault(status.vaultRoot, true);
        await refreshCatalog();
        await refreshStatus();
        showToast(
          `Re-linked subfolder "${subPath}" (${sum.added} item(s) indexed).`,
          'success',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Re-link subfolder failed: ${msg}`, 'error');
      } finally {
        setImporting(false);
        setScanning(false);
        setActiveProgress(null);
      }
    },
    [refreshCatalog, refreshStatus, showToast, status],
  );

  const handleScan = useCallback(async () => {
    if (!status) return;
    setScanning(true);
    try {
      const sum = await cvClient.scanVault(status.vaultRoot, true);
      await refreshCatalog();
      const st = await refreshStatus();
      maybePromptFastThumbs(st.totalPhotos);
      showToast(
        `Scanned ${sum.scannedFiles} files (${sum.added} added, ${sum.corruptCount} fallback)`,
        'success',
        ASSETS.ocrSweep,
      );
    } catch (err) {
      const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
      showToast(`Scan failed: ${msg}`, 'error');
    } finally {
      setScanning(false);
      setActiveProgress(null);
    }
  }, [maybePromptFastThumbs, status, refreshCatalog, refreshStatus, showToast]);

  const handleAddTag = useCallback(
    async (photoIds: number[], tag: string, syncXmp: boolean, recordUndo = true) => {
      const clean = tag.trim();
      if (!clean || photoIds.length === 0) return;
      const lowerClean = clean.toLowerCase();
      // Filter out photos that already have this tag so we never perform redundant writes or push bogus undo entries
      const targetIds = photoIds.filter((id) => {
        const p = photos.find((item) => item.id === id);
        return !p || !p.tags.some((t) => t.toLowerCase() === lowerClean);
      });
      if (targetIds.length === 0) {
        showToast(`Already tagged "${clean}".`, 'info');
        return;
      }
      const idSet = new Set(targetIds);
      const prevTagsById = new Map<number, string[]>();
      for (const p of photos) {
        if (idSet.has(p.id)) prevTagsById.set(p.id, p.tags);
      }
      // Optimistic 0ms UI update
      setPhotos((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          if (p.tags.some((t) => t.toLowerCase() === lowerClean)) return p;
          return { ...p, tags: [...p.tags, clean] };
        }),
      );
      triggerAnim(targetIds, 'tag', `+ ${clean}`);
      setRecentTags((prev) => {
        const next = [clean, ...prev.filter((t) => t.toLowerCase() !== lowerClean)].slice(0, 15);
        try {
          localStorage.setItem('chronovault_recent_tags_v1', JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
      try {
        const res = await cvClient.setPhotoTags(targetIds, [clean], [], syncXmp);
        if (recordUndo && targetIds.length > 0) {
          const tagHex = tags.find((t) => t.name.toLowerCase() === lowerClean)?.colorHex;
          pushUndo({
            kind: 'tag_add',
            label: `Added tag "${clean}" to ${targetIds.length} item${targetIds.length === 1 ? '' : 's'}`,
            tagColorHex: tagHex,
            items: buildHistoryItems(targetIds, () => ({ after: `+ ${clean}` })),
            totalAffected: targetIds.length,
            photoIds: targetIds,
            tag: clean,
            syncXmp,
          });
        }
        const needsRefilter =
          nav.kind === 'untagged' || includeTags.length > 0 || excludeTags.length > 0;
        if (needsRefilter) {
          await refreshCatalog();
        } else {
          const nextTags = await cvClient.listTags();
          setTags(nextTags);
        }
        await refreshStatus();
        showToast(
          clean,
          'success',
          undefined,
          { label: 'Undo', onClick: () => void handleUndo() },
          undefined,
          {
            thumbs: buildStackThumbs(targetIds),
            count: targetIds.length,
            subtitle: `Tag applied to ${targetIds.length} item${targetIds.length === 1 ? '' : 's'}${res.xmpWritten ? ' (+XMP)' : ''}`,
            accent: 'tag',
          },
        );
      } catch (err) {
        // Roll back optimistic tag update on failure
        setPhotos((prev) =>
          prev.map((p) => (prevTagsById.has(p.id) ? { ...p, tags: prevTagsById.get(p.id)! } : p)),
        );
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Tag update failed: ${msg}`, 'error');
      }
    },
    [excludeTags.length, includeTags.length, nav.kind, photos, pushUndo, refreshCatalog, refreshStatus, showToast, triggerAnim],
  );

  const handleRemoveTag = useCallback(
    async (photoIds: number[], tag: string, syncXmp: boolean, recordUndo = true) => {
      if (photoIds.length === 0) return;
      const idSet = new Set(photoIds);
      const tagLower = tag.toLowerCase();
      const prevTagsById = new Map<number, string[]>();
      for (const p of photos) {
        if (idSet.has(p.id)) prevTagsById.set(p.id, p.tags);
      }
      // Optimistic 0ms UI update
      setPhotos((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          return { ...p, tags: p.tags.filter((t) => t.toLowerCase() !== tagLower) };
        }),
      );
      try {
        await cvClient.setPhotoTags(photoIds, [], [tag], syncXmp);
        if (recordUndo && photoIds.length > 0) {
          const tagHex = tags.find((t) => t.name.toLowerCase() === tagLower)?.colorHex;
          pushUndo({
            kind: 'tag_remove',
            label: `Removed tag "${tag}" from ${photoIds.length} item${photoIds.length === 1 ? '' : 's'}`,
            tagColorHex: tagHex,
            items: buildHistoryItems(photoIds, () => ({ before: tag, after: 'Removed' })),
            totalAffected: photoIds.length,
            photoIds,
            tag,
            syncXmp,
          });
        }
        const needsRefilter =
          nav.kind === 'untagged' || includeTags.length > 0 || excludeTags.length > 0;
        if (needsRefilter) {
          await refreshCatalog();
        } else {
          const nextTags = await cvClient.listTags();
          setTags(nextTags);
        }
        await refreshStatus();
      } catch (err) {
        setPhotos((prev) =>
          prev.map((p) => (prevTagsById.has(p.id) ? { ...p, tags: prevTagsById.get(p.id)! } : p)),
        );
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Tag remove failed: ${msg}`, 'error');
      }
    },
    [excludeTags.length, includeTags.length, nav.kind, photos, pushUndo, refreshCatalog, refreshStatus, showToast],
  );

  const handleApplySortPlan = useCallback(
    async (runId: string, confirmMoves: boolean) => {
      setApplying(true);
      try {
        const res = await cvClient.applySortPlan(runId, confirmMoves);
        setDryRunReport(null);
        if (res.rolledBack) {
          showToast('Rule run conflicted — rolled back atomically.', 'error', ASSETS.conflictBanner);
        } else {
          pushUndo({ kind: 'run', runId: res.runId, label: 'auto-tag rules' });
          setSelectedIds(new Set());
          await refreshCatalog();
          await refreshStatus();
          showToast(
            `Done: ${res.taggedCount} tag(s) updated. Press Ctrl+Z to undo.`,
            'success',
            ASSETS.exportDoneGif,
          );
        }
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Apply failed: ${msg}`, 'error');
      } finally {
        setApplying(false);
        setActiveProgress(null);
      }
    },
    [pushUndo, refreshCatalog, refreshStatus, showToast],
  );

  const handleOpenDedupe = useCallback(
    async (threshold = phashThreshold) => {
      try {
        setDedupeReport(await cvClient.findDuplicates(threshold));
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Dedupe failed: ${msg}`, 'error');
      }
    },
    [phashThreshold, showToast],
  );

  const handleDismissDuplicateGroup = useCallback(
    async (photoIds: number[], kind: 'exact' | 'near') => {
      if (!status || status.readOnly || photoIds.length < 2) return;
      try {
        await cvClient.dismissDuplicateGroup(photoIds, kind);
        const idSet = new Set(photoIds);
        setDedupeReport((prev) => {
          if (!prev) return prev;
          const filterClusters = (list: DuplicateGroupsReport['exactClusters']) =>
            list.filter((c) => !c.photos.every((p) => idSet.has(p.id)));
          const exactClusters = kind === 'exact' ? filterClusters(prev.exactClusters) : prev.exactClusters;
          const nearClusters = kind === 'near' ? filterClusters(prev.nearClusters) : prev.nearClusters;
          return {
            ...prev,
            exactClusters,
            nearClusters,
            totalExactExtras: exactClusters.reduce((acc, c) => acc + Math.max(0, c.photos.length - 1), 0),
          };
        });
        showToast(
          `Kept all ${photoIds.length} photos`,
          'success',
          undefined,
          undefined,
          `Removed from Duplicates · won't be flagged again`,
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Could not dismiss group: ${msg}`, 'error');
      }
    },
    [showToast, status],
  );

  const handleMarkDuplicates = useCallback(
    async (keepIds: number[], extraIds: number[], label: string, kind: 'exact' | 'near' = 'near') => {
      if (!status || status.readOnly) return;
      // Hard invariant: never allow any photo marked KEEP to also appear in extraIds
      const keepSet = new Set(keepIds);
      const safeExtraIds = extraIds.filter((id) => !keepSet.has(id));
      const allIds = Array.from(new Set([...keepIds, ...safeExtraIds]));
      if (allIds.length === 0) return;
      const idSet = new Set(allIds);
      const snapshots = photos
        .filter((p) => idSet.has(p.id))
        .map((p) => ({ id: p.id, flag: p.flag, rating: p.rating, colorLabel: p.colorLabel }));
      showToast(
        `Moving ${safeExtraIds.length} photo${safeExtraIds.length === 1 ? '' : 's'} to Trash (Rejected)…`,
        'working',
        undefined,
        undefined,
        `Keeping ${keepIds.length} photo${keepIds.length === 1 ? '' : 's'} untouched`,
      );
      try {
        if (keepIds.length > 0) {
          await cvClient.setPhotoCuration(keepIds, 'unflagged', undefined, undefined);
        }
        if (keepIds.length >= 2) {
          // Permanently record multi-kept photos so they never reappear in Duplicates
          await cvClient.dismissDuplicateGroup(keepIds, kind);
        }
        if (safeExtraIds.length > 0) {
          await cvClient.setPhotoCuration(safeExtraIds, 'reject', undefined, undefined);
        }
        if (snapshots.length > 0) {
          const extraSet = new Set(safeExtraIds);
          pushUndo({
            kind: 'curation',
            category: 'reject',
            label: `Moved ${safeExtraIds.length} duplicate extra${safeExtraIds.length === 1 ? '' : 's'} to Trash`,
            detail: `From ${label} · kept ${keepIds.length} untouched`,
            items: buildHistoryItems(safeExtraIds, (p) => ({
              before: extraSet.has(p.id) ? 'Extra' : 'Active',
              after: 'Rejected',
            })),
            totalAffected: safeExtraIds.length,
            snapshots,
          });
        }
        setSelectedIds(new Set());
        // Update open Duplicates report IN-PLACE so cleared groups vanish without resetting scroll!
        const extraSet = new Set(safeExtraIds);
        setDedupeReport((prev) => {
          if (!prev) return prev;
          const prune = (
            list: DuplicateGroupsReport['exactClusters'],
            sameKind: boolean,
          ) =>
            list
              .map((c) => ({
                ...c,
                photos: c.photos.filter((p) => !extraSet.has(p.id)),
              }))
              .filter((c) => {
                if (c.photos.length < 2) return false;
                if (sameKind && keepIds.length >= 2 && c.photos.every((p) => keepSet.has(p.id))) {
                  return false;
                }
                return true;
              });
          const exactClusters = prune(prev.exactClusters, kind === 'exact');
          const nearClusters = prune(prev.nearClusters, kind === 'near');
          return {
            ...prev,
            exactClusters,
            nearClusters,
            totalExactExtras: exactClusters.reduce((acc, c) => acc + Math.max(0, c.photos.length - 1), 0),
          };
        });
        await refreshCatalog();
        await refreshStatus();
        showToast(
          `Moved ${safeExtraIds.length} photo${safeExtraIds.length === 1 ? '' : 's'} to Trash`,
          'success',
          undefined,
          undefined,
          `Kept ${keepIds.length} untouched · Review anytime in Trash`,
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Move to Trash failed`, 'error', undefined, undefined, msg);
      }
    },
    [photos, pushUndo, refreshCatalog, refreshStatus, showToast, status],
  );

  const handleUndoEntry = useCallback(
    async (entryId: string) => {
      const target = actionHistory.find((e) => e.id === entryId);
      if (!target || target.undone || !target.reversible || undoingHistoryId) return;
      setUndoingHistoryId(entryId);
      setUndoing(true);
      try {
        if (target.kind === 'run') {
          await cvClient.undoLastRun(target.runId);
        } else if (target.kind === 'curation') {
          for (const snap of target.snapshots) {
            await cvClient.setPhotoCuration([snap.id], snap.flag, snap.rating, snap.colorLabel);
          }
        } else if (target.kind === 'tag_add') {
          await cvClient.setPhotoTags(target.photoIds, [], [target.tag], false);
        } else if (target.kind === 'tag_remove') {
          await cvClient.setPhotoTags(target.photoIds, [target.tag], [], false);
        } else if (target.kind === 'collection_add') {
          await cvClient.setCollectionPhotos(target.collectionId, target.photoIds, false);
        } else if (target.kind === 'collection_remove') {
          await cvClient.setCollectionPhotos(target.collectionId, target.photoIds, true);
        }
        const undoneAt = formatDateTimeNow();
        setActionHistory((prev) =>
          prev.map((e) => (e.id === entryId ? { ...e, undone: true, undoneAt } : e)),
        );
        await refreshCatalog();
        await refreshStatus();
        showToast(`Undid: ${target.label}`, 'info');
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Undo failed: ${msg}`, 'error');
      } finally {
        setUndoingHistoryId(null);
        setUndoing(false);
      }
    },
    [actionHistory, refreshCatalog, refreshStatus, showToast, undoingHistoryId],
  );

  const handleUndo = useCallback(async () => {
    const latest = actionHistory.find((e) => !e.undone && e.reversible);
    if (latest) {
      await handleUndoEntry(latest.id);
      return;
    }
    const last = undoStack[undoStack.length - 1];
    if (!last || undoing) return;
    setUndoing(true);
    try {
      setUndoStack((prev) => prev.slice(0, -1));
      if (last.kind === 'run') {
        const res = await cvClient.undoLastRun(last.runId);
        showToast(`Undid ${last.label} (${res.revertedCount} reverted).`, 'success', ASSETS.exportDonePng);
      } else if (last.kind === 'curation') {
        for (const snap of last.snapshots) {
          await cvClient.setPhotoCuration([snap.id], snap.flag, snap.rating, snap.colorLabel);
        }
        showToast(`Undid ${last.label}.`, 'info');
      } else if (last.kind === 'tag_add') {
        await cvClient.setPhotoTags(last.photoIds, [], [last.tag], false);
        showToast(`Undid ${last.label}.`, 'info');
      } else if (last.kind === 'tag_remove') {
        await cvClient.setPhotoTags(last.photoIds, [last.tag], [], false);
        showToast(`Restored ${last.label}.`, 'info');
      } else if (last.kind === 'collection_add') {
        await cvClient.setCollectionPhotos(last.collectionId, last.photoIds, false);
        showToast(`Undid ${last.label}.`, 'info');
      } else if (last.kind === 'collection_remove') {
        await cvClient.setCollectionPhotos(last.collectionId, last.photoIds, true);
        showToast(`Restored ${last.label}.`, 'info');
      }
      await refreshCatalog();
      await refreshStatus();
    } catch (err) {
      const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
      showToast(`Undo failed: ${msg}`, 'error');
    } finally {
      setUndoing(false);
    }
  }, [actionHistory, handleUndoEntry, refreshCatalog, refreshStatus, showToast, undoStack, undoing]);

  const handleConfirmDeleteRejected = useCallback(async () => {
    if (!deleteRejectedTarget || deletingRejected || !status || status.readOnly) return;
    setDeletingRejected(true);
    const isAll = deleteRejectedTarget === 'all';
    const targetPhotosSnapshot = isAll
      ? photos.filter((p) => p.flag === 'reject')
      : deleteRejectedTarget;
    const targetCount = isAll ? (status.rejectedCount ?? targetPhotosSnapshot.length) : deleteRejectedTarget.length;
    const receiptItems: ActionHistoryItem[] = targetPhotosSnapshot.slice(0, 50).map((p) => {
      const slash = p.relPath.lastIndexOf('/');
      const rawDir = slash >= 0 ? p.relPath.slice(0, slash) : '';
      return {
        fileName: p.fileName,
        relPath: p.relPath,
        folder: rawDir ? formatFolderDisplayPath(rawDir, status.linkedFolders ?? []) : undefined,
        sizeBytes: p.sizeBytes,
        before: 'Rejected',
        after: 'Deleted',
      };
    });
    setDeleteRejectedTarget(null);
    showToast(
      `Deleting ${targetCount} rejected file(s) from device…`,
      'working',
      undefined,
      undefined,
      'Removing permanently from disk & updating index',
    );
    try {
      const ids = isAll ? null : deleteRejectedTarget.map((p) => p.id);
      const res = await cvClient.purgeRejectedFromDevice(ids, true);
      pushHistory({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: formatDateTimeNow(),
        isoDate: new Date().toISOString(),
        category: 'delete',
        label: `Permanently deleted ${res.deletedCount} rejected file${res.deletedCount === 1 ? '' : 's'}`,
        detail: `${formatBytesCompact(res.freedBytes)} freed from device`,
        items: receiptItems,
        totalAffected: res.deletedCount,
        undone: false,
        reversible: false,
        kind: 'delete_permanent',
        deletedCount: res.deletedCount,
        freedBytes: res.freedBytes,
      });
      setSelectedIds(new Set());
      await refreshCatalog();
      await refreshStatus();
      showToast(
        `Permanently deleted ${res.deletedCount} file(s)`,
        'success',
        undefined,
        undefined,
        `${formatBytesCompact(res.freedBytes)} freed from device`,
      );
      if (res.freedBytes > 0 || res.deletedCount > 0) {
        const { shouldCelebrate, lifetime } = recordSpaceFreed(res.freedBytes, res.deletedCount);
        if (shouldCelebrate) {
          markSpaceCelebrationShown();
          setSpaceFreedModal({
            freedBytes: res.freedBytes,
            deletedCount: res.deletedCount,
            lifetimeBytes: lifetime.bytes,
          });
        }
      }
    } catch (err) {
      const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
      showToast('Delete failed', 'error', undefined, undefined, msg);
    } finally {
      setDeletingRejected(false);
    }
  }, [deleteRejectedTarget, deletingRejected, photos, pushHistory, refreshCatalog, refreshStatus, showToast, status]);

  const handleAddToCollection = useCallback(
    async (collectionId: number, photoIds: number[]) => {
      if (!photoIds.length || !status || status.readOnly) return;
      const colName = collections.find((c) => c.id === collectionId)?.name ?? 'Collection';
      const activeColId = nav.kind === 'collection' ? nav.collection.id : null;
      const missingIds = photoIds.filter((id) => {
        if (activeColId === collectionId) return false;
        const p = photos.find((item) => item.id === id);
        return !p || !(p.collectionIds ?? []).includes(collectionId);
      });
      if (missingIds.length === 0) {
        showToast(`Already in "${colName}".`, 'info');
        return;
      }
      const idSet = new Set(missingIds);
      // Optimistic collectionIds update so Inspector & ContextMenu update instantly
      setPhotos((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          const existing = p.collectionIds ?? [];
          if (existing.includes(collectionId)) return p;
          return { ...p, collectionIds: [...existing, collectionId] };
        }),
      );
      const items = buildHistoryItems(missingIds, () => ({ after: colName }));
      try {
        await cvClient.setCollectionPhotos(collectionId, missingIds, true);
        pushUndo({
          kind: 'collection_add',
          label: `Added ${missingIds.length} item${missingIds.length === 1 ? '' : 's'} to "${colName}"`,
          items,
          totalAffected: missingIds.length,
          collectionId,
          collectionName: colName,
          photoIds: missingIds,
        });
        showToast(
          colName,
          'success',
          undefined,
          { label: 'Undo', onClick: () => void handleUndo() },
          undefined,
          {
            thumbs: buildStackThumbs(missingIds),
            count: missingIds.length,
            subtitle: `Collection · ${missingIds.length} photo${missingIds.length === 1 ? '' : 's'} added`,
            accent: 'collection',
          },
        );
        await refreshCatalog();
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast('Add to collection failed', 'error', undefined, undefined, msg);
        await refreshCatalog();
      }
    },
    [buildHistoryItems, buildStackThumbs, collections, handleUndo, nav, photos, pushUndo, refreshCatalog, showToast, status],
  );

  const handleRemoveFromCollection = useCallback(
    async (collectionId: number, photoIds: number[]) => {
      if (!photoIds.length || !status || status.readOnly) return;
      const col = collections.find((c) => c.id === collectionId);
      const colName = col?.name ?? 'Collection';
      const items = buildHistoryItems(photoIds, () => ({ before: colName, after: 'Removed' }));
      showToast(
        `Removing ${photoIds.length} item(s) from "${colName}"…`,
        'working',
      );
      try {
        await cvClient.setCollectionPhotos(collectionId, photoIds, false);
        const idSet = new Set(photoIds);
        setPhotos((prev) =>
          prev.map((p) => {
            if (!idSet.has(p.id)) return p;
            return {
              ...p,
              collectionIds: (p.collectionIds ?? []).filter((cid) => cid !== collectionId),
            };
          }),
        );
        pushUndo({
          kind: 'collection_remove',
          label: `Removed ${photoIds.length} item${photoIds.length === 1 ? '' : 's'} from "${colName}"`,
          items,
          totalAffected: photoIds.length,
          collectionId,
          collectionName: colName,
          photoIds,
        });
        if (nav.kind === 'collection' && nav.collection.id === collectionId) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of photoIds) next.delete(id);
            return next;
          });
        }
        await refreshCatalog();
        showToast(
          `Removed ${photoIds.length} item(s) from "${colName}"`,
          'success',
          undefined,
          { label: 'Undo', onClick: () => void handleUndo() },
          'Original files remain untouched',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast('Remove failed', 'error', undefined, undefined, msg);
      }
    },
    [buildHistoryItems, collections, handleUndo, nav, pushUndo, refreshCatalog, showToast, status],
  );

  const handleSelectHistoryPhotos = useCallback(
    (photoIds: number[]) => {
      const valid = photoIds.filter((id) => photosById.has(id));
      if (valid.length === 0) {
        showToast('Those items are not in the current view', 'info', undefined, undefined, 'Switch to All Media to locate them');
        return;
      }
      setHistoryOpen(false);
      if (viewMode !== 'grid') setViewMode('grid');
      setSelectedIds(new Set(valid));
      lastSelectedRef.current = valid[0];
      showToast(`Selected ${valid.length} item${valid.length === 1 ? '' : 's'} from history`, 'info');
    },
    [photosById, showToast, viewMode],
  );

  const handleClearHistory = useCallback(() => {
    setActionHistory([]);
    setUndoStack([]);
    void cvClient.saveActionHistory('[]').catch(() => {});
    showToast('Action history cleared', 'info', undefined, undefined, 'Your photos and tags are untouched');
  }, [showToast]);

  // Silent background incremental auto-scan on window focus & idle interval
  useEffect(() => {
    if (!settings.autoBackgroundScan || !status?.vaultRoot || status.readOnly) return;
    if ((status.linkedFolders?.length ?? 0) === 0) return;

    const runSilent = async () => {
      if (autoScanningRef.current || scanning || importing) return;
      const now = Date.now();
      if (now - lastAutoScanRef.current < 45_000) return;
      lastAutoScanRef.current = now;
      autoScanningRef.current = true;
      try {
        const sum = await cvClient.scanVault(status.vaultRoot, true);
        if (sum.added > 0 || sum.updated > 0 || sum.markedMissing > 0) {
          await refreshCatalog(true);
          await refreshStatus();
          if (sum.added > 0) {
            showToast(`Auto-indexed ${sum.added} new item(s) in background.`, 'info');
          }
        }
      } catch {
        // silent background check — never spam errors
      } finally {
        autoScanningRef.current = false;
      }
    };

    const onFocus = () => { void runSilent(); };
    window.addEventListener('focus', onFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runSilent();
      }
    }, 90_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(intervalId);
    };
  }, [settings.autoBackgroundScan, status?.vaultRoot, status?.readOnly, status?.linkedFolders?.length, scanning, importing, refreshCatalog, refreshStatus, showToast]);

  const handleSelectPhoto = useCallback(
    (id: number, mode: 'single' | 'toggle' | 'range', orderedIds: number[]) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (mode === 'single') {
          lastSelectedRef.current = id;
          return new Set([id]);
        }
        if (mode === 'toggle') {
          if (next.has(id)) next.delete(id);
          else next.add(id);
          lastSelectedRef.current = id;
          return next;
        }
        const anchor = lastSelectedRef.current ?? id;
        const a = orderedIds.indexOf(anchor);
        const b = orderedIds.indexOf(id);
        if (a === -1 || b === -1) return new Set([id]);
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        for (let i = lo; i <= hi; i++) next.add(orderedIds[i]);
        return next;
      });
    },
    [],
  );

  const selectedPhotos = useMemo(
    () => photos.filter((p) => selectedIds.has(p.id)),
    [photos, selectedIds],
  );

  const comparePair = useMemo<[PhotoRecord | null, PhotoRecord | null]>(() => {
    if (explicitComparePhotos && explicitComparePhotos.length >= 2) {
      return [explicitComparePhotos[0], explicitComparePhotos[1]];
    }
    if (selectedPhotos.length >= 2) return [selectedPhotos[0], selectedPhotos[1]];
    if (activePhotoIndex >= 0 && activePhotoIndex + 1 < photos.length) {
      return [photos[activePhotoIndex], photos[activePhotoIndex + 1]];
    }
    return [photos[0] ?? null, photos[1] ?? null];
  }, [activePhotoIndex, explicitComparePhotos, photos, selectedPhotos]);

  const surveyItems = useMemo(() => {
    if (explicitComparePhotos && explicitComparePhotos.length >= 2) {
      return explicitComparePhotos.slice(0, 9);
    }
    if (selectedPhotos.length >= 2) return selectedPhotos.slice(0, 9);
    const start = Math.max(0, activePhotoIndex);
    return photos.slice(start, start + 6);
  }, [activePhotoIndex, explicitComparePhotos, photos, selectedPhotos]);

  const compareCandidates = useMemo(() => {
    if (explicitComparePhotos && explicitComparePhotos.length >= 2) {
      return explicitComparePhotos;
    }
    if (selectedPhotos.length >= 2) return selectedPhotos;
    const start = Math.max(0, activePhotoIndex);
    return photos.slice(start, start + 12);
  }, [activePhotoIndex, explicitComparePhotos, photos, selectedPhotos]);

  // Global keyboard shortcuts (fully customizable via Settings → Hotkeys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.body.dataset.hotkeyRecording === 'true') return;
      const hk = settings.hotkeys ?? DEFAULT_HOTKEYS;
      const tagName = (e.target as HTMLElement | null)?.tagName;
      const inInput = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';

      if (!inInput && matchesHotkey(e, hk.shortcutsHud)) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (matchesHotkey(e, hk.commandPalette)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (matchesHotkey(e, hk.openSettings)) {
        e.preventDefault();
        setSettingsInitialTab('prefs');
        setSettingsOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        const anyOpen =
          Boolean(ctxMenu) ||
          paletteOpen ||
          walkthroughOpen ||
          Boolean(dryRunReport) ||
          Boolean(dedupeReport) ||
          addModalOpen ||
          smartRulesOpen ||
          settingsOpen ||
          shortcutsOpen ||
          exportOpen ||
          syncOpen ||
          Boolean(tagModal);
        if (anyOpen) {
          setCtxMenu(null);
          setPaletteOpen(false);
          if (walkthroughOpen) {
            setWalkthroughOpen(false);
            updateSettings({ ...settings, walkthroughCompleted: true });
          }
          setDryRunReport(null);
          setDedupeReport(null);
          setAddModalOpen(false);
          setSmartRulesOpen(false);
          setSettingsOpen(false);
          setShortcutsOpen(false);
          setExportOpen(false);
          setExportInitialTag(null);
          setSyncOpen(false);
          setTagModal(null);
        } else if (searchStudioOpen) {
          setSearchStudioOpen(false);
        } else if (viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey') {
          setLoupeDateScope(null);
          setExplicitComparePhotos(null);
          setViewMode('grid');
        } else if (viewMode === 'grid' && selectedIds.size > 0) {
          setSelectedIds(new Set());
        }
        return;
      }
      if (inInput) return;

      if (matchesHotkey(e, hk.undo)) {
        e.preventDefault();
        void handleUndo();
        return;
      }
      if (matchesHotkey(e, hk.selectAll)) {
        e.preventDefault();
        if (viewMode === 'grid' && settings.groupMode === 'day' && photos.length > 0) {
          const fallbackPhoto = lastSelectedRef.current
            ? photos.find((p) => p.id === lastSelectedRef.current)
            : selectedIds.size > 0
              ? photos.find((p) => selectedIds.has(p.id))
              : undefined;
          const targetKey = activeDateKey ?? (fallbackPhoto ? ((fallbackPhoto.takenAt ?? '').slice(0, 10) || 'undated') : null);
          if (targetKey) {
            const groupItems = photos.filter((p) => ((p.takenAt ?? '').slice(0, 10) || 'undated') === targetKey);
            const groupIds = groupItems.map((p) => p.id);
            const allGroupSelected =
              groupIds.length > 0 &&
              selectedIds.size === groupIds.length &&
              groupIds.every((id) => selectedIds.has(id));
            if (groupIds.length > 0 && groupIds.length < photos.length && !allGroupSelected) {
              setSelectedIds(new Set(groupIds));
              showToast(`Selected ${groupIds.length} item(s) from ${targetKey === 'undated' ? 'Undated' : targetKey} (${formatHotkeyLabel(hk.selectAll)} again for all ${photos.length}).`, 'info');
              return;
            }
          }
        }
        setSelectedIds(new Set(photos.map((p) => p.id)));
        return;
      }

      if (matchesHotkey(e, hk.actionHistory)) {
        e.preventDefault();
        setHistoryOpen((v) => !v);
        return;
      }

      const anyModalOpen =
        paletteOpen ||
        walkthroughOpen ||
        addModalOpen ||
        smartRulesOpen ||
        settingsOpen ||
        exportOpen ||
        syncOpen ||
        thumbPromptOpen ||
        Boolean(tagModal) ||
        Boolean(dryRunReport) ||
        Boolean(dedupeReport);
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      const inInteractive = activeTag === 'BUTTON' || activeTag === 'A';

      if (matchesHotkey(e, hk.loupePeek) && !anyModalOpen && !inInteractive) {
        if (viewMode === 'grid' && photos.length > 0) {
          e.preventDefault();
          const targetId = lastSelectedRef.current ?? Array.from(selectedIds)[0] ?? photos[0].id;
          lastSelectedRef.current = targetId;
          setSelectedIds(new Set([targetId]));
          setViewMode('loupe');
          return;
        }
        if (viewMode === 'loupe') {
          if (activePhoto && isVideoPhoto(activePhoto)) {
            return; // Let StudioVideoPlayer handle Space for Play / Pause
          }
          e.preventDefault();
          setLoupeDateScope(null);
          setViewMode('grid');
          return;
        }
      }

      if (matchesHotkey(e, hk.toggleSidebar)) {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      } else if (matchesHotkey(e, hk.toggleInspector)) {
        e.preventDefault();
        setInspectorCollapsed((v) => !v);
      } else if (matchesHotkey(e, hk.viewDashboard)) {
        e.preventDefault();
        setViewMode('dashboard');
      } else if (matchesHotkey(e, hk.viewGrid)) {
        e.preventDefault();
        setViewMode('grid');
      } else if (matchesHotkey(e, hk.viewLoupe)) {
        e.preventDefault();
        setViewMode('loupe');
      } else if (matchesHotkey(e, hk.viewCompare)) {
        e.preventDefault();
        setViewMode('compare');
      } else if (matchesHotkey(e, hk.viewSurvey)) {
        e.preventDefault();
        setViewMode('survey');
      } else if (e.key === 'ArrowRight') {
        if (viewMode !== 'compare' && !searchStudioOpen) {
          e.preventDefault();
          stepPhoto(1, e.shiftKey && viewMode === 'grid');
        }
      } else if (e.key === 'ArrowLeft') {
        if (viewMode !== 'compare' && !searchStudioOpen) {
          e.preventDefault();
          stepPhoto(-1, e.shiftKey && viewMode === 'grid');
        }
      } else if (e.key === 'ArrowDown') {
        if (viewMode === 'grid' && !searchStudioOpen && !anyModalOpen) {
          e.preventDefault();
          stepPhoto(gridColCount, e.shiftKey);
        }
      } else if (e.key === 'ArrowUp') {
        if (viewMode === 'grid' && !searchStudioOpen && !anyModalOpen) {
          e.preventDefault();
          stepPhoto(-gridColCount, e.shiftKey);
        }
      } else if (viewMode !== 'survey' && selectedIds.size > 0 && !status?.readOnly) {
        const ids = Array.from(selectedIds);
        if (matchesHotkey(e, hk.markRejected)) {
          e.preventDefault();
          void handleCurate(ids, { flag: 'reject' }, true);
        } else if (matchesHotkey(e, hk.clearRejected)) {
          e.preventDefault();
          void handleCurate(ids, { flag: 'unflagged' }, false);
        } else if (matchesHotkey(e, hk.toggleFavorite)) {
          e.preventDefault();
          const allFav = ids.every((id) => (photos.find((p) => p.id === id)?.rating ?? 0) > 0);
          void handleCurate(ids, { rating: allFav ? 0 : 5 }, false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDateKey,
    addModalOpen,
    ctxMenu,
    dedupeReport,
    dryRunReport,
    exportOpen,
    gridColCount,
    syncOpen,
    handleCurate,
    handleUndo,
    paletteOpen,
    photos,
    searchStudioOpen,
    selectedIds,
    settings.groupMode,
    settingsOpen,
    showToast,
    smartRulesOpen,
    status?.readOnly,
    stepPhoto,
    tagModal,
    thumbPromptOpen,
    viewMode,
    walkthroughOpen,
    settings,
    updateSettings,
  ]);

  const handleKeepSharpestMembers = useCallback(
    async (winnerId: number, members: PhotoRecord[]) => {
      if (!status || status.readOnly || members.length < 2) return;
      const snapshots = members.map((p) => ({
        id: p.id,
        flag: p.flag,
        rating: p.rating,
        colorLabel: p.colorLabel,
      }));
      const loserIds = members.filter((m) => m.id !== winnerId).map((m) => m.id);
      try {
        await cvClient.setPhotoCuration([winnerId], 'pick', undefined, undefined);
        if (loserIds.length > 0) {
          await cvClient.setPhotoCuration(loserIds, 'reject', undefined, undefined);
        }
        pushUndo({ kind: 'curation', label: 'Keep Sharpest stack cull', snapshots });
        triggerAnim([winnerId], 'pick', '✓ SHARPEST');
        triggerAnim(loserIds, 'reject', '✕ REJECT');
        await refreshCatalog();
        await refreshStatus();
        showToast(
          `Kept sharpest shot and rejected ${loserIds.length} duplicate(s) (Ctrl+Z to undo).`,
          'success',
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Stack cull failed: ${msg}`, 'error');
      }
    },
    [pushUndo, refreshCatalog, refreshStatus, showToast, status, triggerAnim],
  );

  const handleComparePhotoList = useCallback((list: PhotoRecord[]) => {
    if (list.length === 0) return;
    // Keep dedupeReport mounted underneath so pressing Back returns right to Duplicates
    setExplicitComparePhotos(list);
    lastSelectedRef.current = list[0].id;
    setSelectedIds(new Set(list.map((p) => p.id)));
    setViewMode(list.length === 2 ? 'compare' : 'survey');
  }, []);

  const handleSwapQuarantineOriginal = useCallback(
    async (restoreId: number, quarantineId: number) => {
      if (!status || status.readOnly) return;
      try {
        const res = await cvClient.swapQuarantineOriginal(restoreId, quarantineId);
        if (res.rolledBack) {
          showToast('Swap conflicted — rolled back atomically.', 'error');
          return;
        }
        pushUndo({ kind: 'run', runId: res.runId, label: 'swap original with duplicate' });
        setSelectedIds(new Set());
        await refreshCatalog();
        await refreshStatus();
        showToast('Swapped Original! Press Ctrl+Z to undo.', 'success');
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Swap failed: ${msg}`, 'error');
      }
    },
    [pushUndo, refreshCatalog, refreshStatus, showToast, status],
  );

  const handleRenameTag = useCallback(
    async (tag: TagInfo, newName: string) => {
      try {
        await cvClient.renameTag(tag.id, newName);
        setIncludeTags((p) => p.map((x) => (x === tag.name ? newName : x)));
        setExcludeTags((p) => p.map((x) => (x === tag.name ? newName : x)));
        setTagModal(null);
        await refreshCatalog();
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'tag',
          label: `Renamed tag "${tag.name}" → "${newName}"`,
          detail: `${tag.count} photo(s) updated`,
          tagColorHex: tag.colorHex,
          undone: false,
          reversible: false,
          kind: 'tag_manage',
          fromTag: tag.name,
          toTag: newName,
        });
        showToast(`Renamed tag "${tag.name}" → "${newName}".`, 'success');
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Rename failed: ${msg}`, 'error');
      }
    },
    [pushHistory, refreshCatalog, showToast],
  );

  const handleMergeTags = useCallback(
    async (sourceTag: TagInfo, targetTagId: number) => {
      const targetTag = tags.find((t) => t.id === targetTagId);
      try {
        await cvClient.mergeTags(sourceTag.id, targetTagId);
        setIncludeTags((p) => p.filter((x) => x !== sourceTag.name));
        setExcludeTags((p) => p.filter((x) => x !== sourceTag.name));
        setTagModal(null);
        await refreshCatalog();
        await refreshStatus();
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'tag',
          label: `Merged tag "${sourceTag.name}" → "${targetTag?.name ?? 'target'}"`,
          detail: `${sourceTag.count} photo(s) merged`,
          tagColorHex: targetTag?.colorHex ?? sourceTag.colorHex,
          undone: false,
          reversible: false,
          kind: 'tag_manage',
          fromTag: sourceTag.name,
          toTag: targetTag?.name ?? 'target',
        });
        showToast(`Merged "${sourceTag.name}" into "${targetTag?.name ?? 'target'}".`, 'success');
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Merge failed: ${msg}`, 'error');
      }
    },
    [pushHistory, refreshCatalog, refreshStatus, showToast, tags],
  );

  const handleDeleteTag = useCallback(
    async (tag: TagInfo) => {
      try {
        await cvClient.deleteTag(tag.id);
        setIncludeTags((p) => p.filter((x) => x !== tag.name));
        setExcludeTags((p) => p.filter((x) => x !== tag.name));
        await refreshCatalog();
        await refreshStatus();
        showToast(`Deleted tag "${tag.name}" (all photos kept).`, 'info');
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Delete tag failed: ${msg}`, 'error');
      }
    },
    [refreshCatalog, refreshStatus, showToast],
  );

  const handleExportFiltered = useCallback(
    async (request: ExportRequest, fallbackScope?: ExportScope) => {
      setExporting(true);
      try {
        let finalReq = request;
        if (fallbackScope === 'selected') {
          const ids = Array.from(selectedIds);
          if (ids.length === 0) {
            showToast('No selected photos to export.', 'info');
            return;
          }
          finalReq = { ...request, photoIds: ids, query: undefined };
        } else if (fallbackScope === 'current_view') {
          const ids = photos.map((p) => p.id);
          if (ids.length === 0) {
            showToast('No photos in the current view to export.', 'info');
            return;
          }
          finalReq = { ...request, photoIds: ids, query: undefined };
        }
        const res = await cvClient.exportFilteredPhotos(finalReq);
        setExportOpen(false);
        setExportInitialTag(null);
        setHasExportedOnce(true);
        try {
          localStorage.setItem(EXPORTED_KEY, '1');
        } catch {
          // ignore
        }
        pushHistory({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatDateTimeNow(),
          isoDate: new Date().toISOString(),
          category: 'export',
          label: `Exported ${res.exportedCount} file${res.exportedCount === 1 ? '' : 's'}`,
          detail: `${res.destinationDir}${res.collisionRenamed ? ` (${res.collisionRenamed} renamed safely)` : ''}`,
          exportDir: res.destinationDir,
          items: fallbackScope === 'selected' ? buildHistoryItems(Array.from(selectedIds)) : undefined,
          totalAffected: res.exportedCount,
          undone: false,
          reversible: false,
          kind: 'export',
          exportedCount: res.exportedCount,
          destinationDir: res.destinationDir,
        });
        showToast(
          `Exported ${res.exportedCount} file${res.exportedCount === 1 ? '' : 's'}`,
          'success',
          ASSETS.exportDoneGif,
          {
            label: 'Open Folder',
            onClick: () => void cvClient.openExternalFolder(res.destinationDir),
          },
          `${res.destinationDir}${res.collisionRenamed ? ` (${res.collisionRenamed} renamed safely)` : ''}`,
          {
            thumbs: buildStackThumbs(fallbackScope === 'selected' ? Array.from(selectedIds) : photos.slice(0, 3).map((p) => p.id)),
            count: res.exportedCount,
            subtitle: `Exported to ${res.destinationDir}`,
            accent: 'export',
          },
        );
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Export failed: ${msg}`, 'error');
      } finally {
        setExporting(false);
        setActiveProgress(null);
      }
    },
    [photos, selectedIds, showToast],
  );

  const handleSaveSmartView = useCallback(
    (name: string) => {
      const tokens: string[] = [];
      if (favoriteOnly) tokens.push('is:fav');
      for (const t of includeTags) tokens.push(`tag:${t}`);
      for (const t of excludeTags) tokens.push(`-tag:${t}`);
      if (mediaTypeFilters.length > 0) tokens.push(`type:${mediaTypeFilters.join(',')}`);
      if (debouncedQueryText.trim()) tokens.push(debouncedQueryText.trim());
      const view: SmartView = {
        id: `custom-${Date.now()}`,
        name,
        query: tokens.join(' '),
        description: `Saved recipe (${tokens.join(' ') || 'filtered view'})`,
      };
      setCustomSmartViews((prev) => {
        const next = [...prev, view];
        try {
          localStorage.setItem(CUSTOM_SMART_VIEWS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
        return next;
      });
      showToast(`Saved Smart View "${name}".`, 'success');
    },
    [debouncedQueryText, excludeTags, favoriteOnly, includeTags, mediaTypeFilters, showToast],
  );

  const handleDeleteSmartView = useCallback(
    (viewId: string) => {
      if (viewId.startsWith('sv-')) {
        updateSettings({
          ...settings,
          dismissedSmartViews: Array.from(new Set([...(settings.dismissedSmartViews ?? []), viewId])),
        });
      } else {
        setCustomSmartViews((prev) => {
          const next = prev.filter((v) => v.id !== viewId);
          try {
            localStorage.setItem(CUSTOM_SMART_VIEWS_KEY, JSON.stringify(next));
          } catch {
            // ignore storage quota
          }
          return next;
        });
      }
      if (nav.kind === 'smart' && nav.view.id === viewId) {
        setNav({ kind: 'all' });
      }
      showToast('Removed Smart View.', 'info');
    },
    [nav, settings, showToast, updateSettings],
  );

  const handleSafeEject = useCallback(async () => {
    if (ejecting) return;
    setEjecting(true);
    let closing = false;
    try {
      await cvClient.cancelActiveOperation().catch(() => {});
      const res = await cvClient.unmountAndFlushVault();
      metaLoadedVaultRef.current = '';
      setStatus(null);
      setPhotos([]);
      setSelectedIds(new Set());
      if (res.exeOnVault) {
        closing = true;
        setEjectedVault({ vaultRoot: res.vaultRoot, closingApp: true });
        window.setTimeout(() => {
          void cvClient.exitApp();
        }, 900);
      } else {
        setEjectedVault({ vaultRoot: res.vaultRoot, closingApp: false });
        showToast('All changes flushed & vault unmounted — safe to unplug your drive.', 'success');
      }
    } catch (err) {
      const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
      showToast(`Safe eject failed: ${msg}`, 'error');
    } finally {
      if (!closing) {
        setEjecting(false);
      }
    }
  }, [ejecting, showToast]);

  const handleCycleTagFilter = useCallback((tag: string) => {
    setIncludeTags((prevInc) => {
      if (prevInc.includes(tag)) {
        setExcludeTags((prevExc) => (prevExc.includes(tag) ? prevExc : [...prevExc, tag]));
        return prevInc.filter((t) => t !== tag);
      }
      if (excludeTags.includes(tag)) {
        setExcludeTags((prevExc) => prevExc.filter((t) => t !== tag));
        return prevInc;
      }
      return [...prevInc, tag];
    });
  }, [excludeTags]);

  const handleSetFolderIcon = useCallback(
    (folderKey: string, icon: FolderIconKey) => {
      updateSettings({
        ...settings,
        folderIcons: { ...settings.folderIcons, [folderKey]: icon },
      });
    },
    [settings, updateSettings],
  );

  const handleToggleSidebarSectionCollapse = useCallback(
    (section: SidebarSectionKey) => {
      const has = settings.collapsedSidebarSections.includes(section);
      const next = has
        ? settings.collapsedSidebarSections.filter((s) => s !== section)
        : [...settings.collapsedSidebarSections, section];
      updateSettings({ ...settings, collapsedSidebarSections: next });
    },
    [settings, updateSettings],
  );

  const handleHideSidebarSection = useCallback(
    (section: SidebarSectionKey) => {
      if (settings.hiddenSidebarSections.includes(section)) return;
      updateSettings({
        ...settings,
        hiddenSidebarSections: [...settings.hiddenSidebarSections, section],
      });
      showToast('Menu hidden. Restore anytime from bottom of sidebar or Settings.', 'info');
    },
    [settings, showToast, updateSettings],
  );

  const handleShowAllSidebarSections = useCallback(() => {
    updateSettings({ ...settings, hiddenSidebarSections: [] });
  }, [settings, updateSettings]);

  const paletteActions = useMemo<PaletteAction[]>(
    () => [
      { id: 'act-add', group: 'Vault', label: 'Link or Unlink Folders...', run: () => setAddModalOpen(true) },
      { id: 'act-eject', group: 'Vault', label: 'Flush & Safe Eject Drive', run: () => void handleSafeEject() },
      { id: 'act-sync', group: 'Vault', label: 'Sync Index Metadata (PC → Drive)...', run: () => setSyncOpen(true) },
      { id: 'act-export', group: 'Action', label: 'Export / Copy Keepers to Folder...', run: () => { setExportInitialTag(null); setExportOpen(true); } },
      { id: 'act-rules', group: 'Action', label: 'Open Smart Auto-Tag Rules...', run: () => setSmartRulesOpen(true) },
      { id: 'act-history', group: 'App', label: 'Action History & Selective Undo (Ctrl+H)', run: () => setHistoryOpen(true) },
      { id: 'act-walkthrough', group: 'App', label: 'Open Welcome Walkthrough', run: () => setWalkthroughOpen(true) },
      { id: 'act-settings', group: 'App', label: 'Settings & Visual Guide (Ctrl+,)', run: () => setSettingsOpen(true) },
      { id: 'v-dash', group: 'View', label: 'Vault Dashboard (D)', run: () => setViewMode('dashboard') },
      { id: 'v-grid', group: 'View', label: 'Grid View (G)', run: () => setViewMode('grid') },
      { id: 'v-loupe', group: 'View', label: 'Loupe Single View (E)', run: () => setViewMode('loupe') },
      { id: 'v-compare', group: 'View', label: 'Side-by-Side Compare (C)', run: () => setViewMode('compare') },
      { id: 'v-survey', group: 'View', label: 'Survey Grid (N)', run: () => setViewMode('survey') },
      { id: 'go-all', group: 'Library', label: 'All Media', run: () => setNav({ kind: 'all' }) },
      { id: 'go-favs', group: 'Library', label: 'Favorites', run: () => setNav({ kind: 'favorites' }) },
      { id: 'go-rejected', group: 'Library', label: 'Rejected Photos', run: () => setNav({ kind: 'rejected' }) },
      { id: 'go-untagged', group: 'Library', label: 'Untagged Triage', run: () => setNav({ kind: 'untagged' }) },
      { id: 'act-scan', group: 'Action', label: 'Scan Linked Folders for New Photos', run: () => void handleScan() },
      { id: 'act-dedupe', group: 'Action', label: 'Review Exact & Similar Duplicates', run: () => void handleOpenDedupe() },
      ...(undoStack.length > 0
        ? [{ id: 'act-undo', group: 'Action', label: 'Undo Last Action (Ctrl+Z)', run: () => void handleUndo() }]
        : []),
    ],
    [handleOpenDedupe, handleSafeEject, handleScan, handleUndo, undoStack.length],
  );

  const resetAllFilters = () => {
    setNav({ kind: 'all' });
    setLargestPreset('all');
    setQueryText('');
    setIncludeTags([]);
    setExcludeTags([]);
    setFlagFilter(null);
    setFavoriteOnly(false);
    setColorFilters([]);
    setMediaTypeFilters([]);
    setYearFilter(null);
    setDateFrom(null);
    setDateTo(null);
    setPageLimit(500);
  };

  const openPhotoContextMenu = (e: React.MouseEvent, photoId: number) => {
    const ids = selectedIds.has(photoId) ? Array.from(selectedIds) : [photoId];
    if (!selectedIds.has(photoId)) {
      lastSelectedRef.current = photoId;
      setSelectedIds(new Set([photoId]));
    }
    const targetPhoto = photos.find((p) => p.id === photoId);
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      target: {
        kind: 'photo',
        photoIds: ids,
        relPath: targetPhoto?.relPath,
        isQuarantined: targetPhoto?.status === 'quarantined',
      },
    });
  };

  const handleOpenInExplorer = useCallback(
    async (relPath?: string) => {
      try {
        await cvClient.openInFileExplorer(relPath);
        if (!isTauriRuntime()) {
          showToast('Opening folders works inside the Windows / Linux desktop app.', 'info');
        }
      } catch (err) {
        const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
        showToast(`Could not open folder: ${msg}`, 'error');
      }
    },
    [showToast],
  );

  const activeFilterCount =
    includeTags.length +
    excludeTags.length +
    (flagFilter ? 1 : 0) +
    (favoriteOnly ? 1 : 0) +
    colorFilters.length +
    mediaTypeFilters.length +
    (yearFilter ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0);

  const vaultDisplayName = status?.vaultRoot
    ? status.vaultRoot.split(/[\\/]/).filter(Boolean).pop() || status.vaultRoot
    : 'ChronoVault Portable';

  return (
    <div
      className="h-screen w-screen flex flex-col bg-cv-bg text-cv-text overflow-hidden relative"
      onContextMenu={(e) => {
        const el = e.target as HTMLElement;
        if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
          e.preventDefault();
        }
      }}
    >
      {/* Cohesive Frameless Dark Title Bar (Desktop only — hidden on Android/Mobile) */}
      {!isMobileLayout && (
        <TitleBar
          vaultName={vaultDisplayName}
          readOnly={Boolean(status?.readOnly)}
          hasVault={Boolean(status) && !ejectedVault}
          ejecting={ejecting}
          theme={settings.theme}
          historyCount={actionHistory.filter((e) => !e.undone && e.reversible).length}
          historyDate={
            actionHistory[0]?.timestamp?.split(' · ')[0] || formatShortDateNow()
          }
          onToggleTheme={() =>
            updateSettings({
              ...settings,
              theme: settings.theme === 'light' ? 'obsidian' : 'light',
            })
          }
          onOpenHistory={() => setHistoryOpen(true)}
          onSafeEject={() => void handleSafeEject()}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {/* Drag-and-drop overlay */}
      {dragHovering && (
        <div className="fixed inset-0 z-50 bg-cv-accent/25 border-4 border-dashed border-cv-accent flex flex-col items-center justify-center pointer-events-none">
          <Link2 className="w-12 h-12 text-white mb-2" />
          <div className="text-lg font-bold text-white">Drop folder(s) to link &amp; index</div>
          <div className="text-xs text-white/80">Indexes all subfolders in place — zero files copied or moved</div>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {isMobileLayout && !sidebarCollapsed && (
          <div
            className="fixed inset-0 z-30 bg-black/50"
            onClick={() => setSidebarCollapsed(true)}
          />
        )}
        <div
          className={
            isMobileLayout
              ? sidebarCollapsed
                ? 'hidden'
                : 'fixed inset-y-0 left-0 z-40 flex h-full shadow-2xl'
              : 'flex h-full shrink-0'
          }
        >
        <Sidebar
          collapsed={isMobileLayout ? false : sidebarCollapsed}
          isMobile={isMobileLayout}
          simpleMode={isMobileLayout && mobileUiMode === 'simple'}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          sidebarWidth={settings.sidebarWidth}
          onSidebarWidthChange={(next) => updateSettings({ ...settings, sidebarWidth: next })}
          nav={nav}
          onSelectNav={(nextNav) => {
            setNav(nextNav);
            setSelectedIds(new Set());
            lastSelectedRef.current = null;
            setLoupeDateScope(null);
            setExplicitComparePhotos(null);
            if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            if (isMobileLayout) setSidebarCollapsed(true);
          }}
          isDashboardActive={viewMode === 'dashboard'}
          onOpenDashboard={() => setViewMode('dashboard')}
          appVersion={appVersion}
          onOpenUpdates={() => {
            setSettingsInitialTab('updates');
            setSettingsOpen(true);
          }}
          status={status}
          folders={folders}
          linkedFolders={status?.linkedFolders ?? []}
          collections={collections}
          tags={tags}
          smartViews={[
            ...SMART_VIEWS.filter((sv) => !(settings.dismissedSmartViews ?? []).includes(sv.id)),
            ...customSmartViews,
          ]}
          includeTags={includeTags}
          excludeTags={excludeTags}
          draggingPhotoIds={draggingPhotoIds}
          folderIcons={settings.folderIcons}
          hiddenSections={settings.hiddenSidebarSections}
          collapsedSections={settings.collapsedSidebarSections}
          onToggleSectionCollapse={handleToggleSidebarSectionCollapse}
          onHideSection={handleHideSidebarSection}
          onShowAllSections={handleShowAllSidebarSections}
          onDropPhotosOnTag={(ids, tagName) => void handleAddTag(ids, tagName, settings.defaultSyncXmp)}
          onDropPhotosOnCollection={(ids, cid) => void handleAddToCollection(cid, ids)}
          onToggleIncludeTag={(tag) => {
            setExcludeTags((prev) => prev.filter((t) => t !== tag));
            setIncludeTags((prev) =>
              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
            );
          }}
          onToggleExcludeTag={(tag) => {
            setIncludeTags((prev) => prev.filter((t) => t !== tag));
            setExcludeTags((prev) =>
              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
            );
          }}
          onCreateCollection={(name) =>
            void cvClient.createCollection(name).then(() => refreshCatalog())
          }
          onDeleteCollection={(id) =>
            void cvClient.deleteCollection(id).then(() => {
              if (nav.kind === 'collection' && nav.collection.id === id) setNav({ kind: 'all' });
              return refreshCatalog();
            })
          }
          onCreateTag={(name) =>
            void cvClient.createTag(name).then(() => {
              showToast(`Created custom tag "${name}".`, 'success');
              return refreshCatalog();
            })
          }
          onOpenTagManager={() => setTagModal({ mode: 'manage', tag: null })}
          onUnlinkFolder={(linkId, label) => void handleUnlinkFolder(linkId, label)}
          onUnlinkSubfolder={(folderRelPath, label) => void handleUnlinkSubfolder(folderRelPath, label)}
          onEmptyRejected={() => setDeleteRejectedTarget('all')}
          onOpenAddPhotos={() => {
            setDroppedPaths([]);
            setAddModalOpen(true);
          }}
          onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
          onSafeEject={() => void handleSafeEject()}
          ejecting={ejecting}
          onDeleteSmartView={handleDeleteSmartView}
          onTagContextMenu={(e, tag) =>
            setCtxMenu({ x: e.clientX, y: e.clientY, target: { kind: 'tag', tag } })
          }
          onFolderContextMenu={(e, folderPath, label) =>
            setCtxMenu({ x: e.clientX, y: e.clientY, target: { kind: 'folder', folderPath, label } })
          }
          onCollectionContextMenu={(e, collection) =>
            setCtxMenu({ x: e.clientX, y: e.clientY, target: { kind: 'collection', collection } })
          }
          onLinkContextMenu={(e, linkId, label) =>
            setCtxMenu({ x: e.clientX, y: e.clientY, target: { kind: 'link', linkId, label } })
          }
        />
        </div>

        <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
          {!(isMobileLayout && (viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey')) && (
          <TopBar
            isMobile={isMobileLayout}
            mobileUiMode={mobileUiMode}
            onToggleMobileUiMode={toggleMobileUiMode}
            inspectorOpen={!inspectorCollapsed}
            onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
            onToggleInspector={() => setInspectorCollapsed((v) => !v)}
            queryText={queryText}
            onQueryChange={setQueryText}
            tagMatchMode={tagMatchMode}
            showTagLogic={includeTags.length >= 2}
            onToggleTagMatchMode={() => setTagMatchMode((m) => (m === 'and' ? 'or' : 'and'))}
            scanning={scanning}
            undoing={undoing}
            canUndo={undoStack.length > 0}
            showFilterBar={settings.showFilterBar}
            searchStudioOpen={searchStudioOpen}
            activeFilterCount={activeFilterCount}
            allTags={tags}
            folders={folders}
            collections={collections}
            availableYears={availableYears}
            includeTags={includeTags}
            onPickTag={(tagName) => {
              setExcludeTags((prev) => prev.filter((t) => t !== tagName));
              setIncludeTags((prev) => (prev.includes(tagName) ? prev : [...prev, tagName]));
              if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            }}
            onPickFolder={(folderPath) => {
              setNav({ kind: 'folder', path: folderPath });
              setLoupeDateScope(null);
              if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            }}
            onPickCollection={(col) => {
              setNav({ kind: 'collection', collection: col });
              setLoupeDateScope(null);
              if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            }}
            onPickYear={(year) => {
              setNav({ kind: 'all' });
              setYearFilter(year);
              if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            }}
            onQuickFilter={(kind: QuickFilterKind) => {
              if (kind === 'favorites') {
                setFavoriteOnly(true);
                setNav({ kind: 'all' });
              } else if (kind === 'videos') {
                setNav({ kind: 'category', category: 'video', label: 'Videos' });
              } else if (kind === 'screenshots') {
                setNav({ kind: 'category', category: 'screenshot', label: 'Screenshots' });
              } else if (kind === 'untagged') {
                setNav({ kind: 'untagged' });
              } else if (kind === 'blurry_dark') {
                setNav({ kind: 'blurry_dark' });
              }
              if (viewMode === 'dashboard' || viewMode === 'home') setViewMode('grid');
            }}
            onToggleFilterBar={() => updateSettings({ ...settings, showFilterBar: !settings.showFilterBar })}
            onToggleSearchStudio={() => setSearchStudioOpen((v) => !v)}
            onOpenAddPhotos={() => {
              setDroppedPaths([]);
              setAddModalOpen(true);
            }}
            onScan={() => void handleScan()}
            onOpenSmartRules={() => setSmartRulesOpen(true)}
            onOpenDedupe={() => void handleOpenDedupe()}
            onOpenExport={() => {
              setExportInitialTag(null);
              setExportOpen(true);
            }}
            onUndo={() => void handleUndo()}
          />
          )}

          {!settings.tourDismissed && (
            <TourBanner
              hasPhotos={(status?.totalPhotos ?? 0) > 0}
              hasCurated={
                (status?.pickedCount ?? 0) + (status?.rejectedCount ?? 0) + (status?.ratedCount ?? 0) > 0 ||
                tags.length > 0
              }
              hasExported={hasExportedOnce}
              onStepAdd={() => {
                setDroppedPaths([]);
                setAddModalOpen(true);
              }}
              onStepRules={() => setSmartRulesOpen(true)}
              onStepExport={() => {
                setExportInitialTag(null);
                setExportOpen(true);
              }}
              onDismiss={() => updateSettings({ ...settings, tourDismissed: true })}
            />
          )}

          <SearchStudio
            open={searchStudioOpen}
            vaultRoot={status?.vaultRoot ?? ''}
            linkedFolders={status?.linkedFolders ?? []}
            previewPhotos={photos.slice(0, 6)}
            allTags={tags}
            facets={searchFacets}
            includeTags={includeTags}
            excludeTags={excludeTags}
            tagMatchMode={tagMatchMode}
            favoriteOnly={favoriteOnly}
            flagFilter={flagFilter}
            colorFilters={colorFilters}
            colorLabelNames={settings.colorLabelNames}
            mediaTypeFilters={mediaTypeFilters}
            dateFrom={dateFrom}
            dateTo={dateTo}
            availableYears={availableYears}
            onCycleTag={handleCycleTagFilter}
            onExcludeTag={(tag) => {
              setIncludeTags((prev) => prev.filter((t) => t !== tag));
              setExcludeTags((prev) =>
                prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
              );
            }}
            onReorderIncludeTags={(nextOrder) => setIncludeTags(nextOrder)}
            onToggleTagMatchMode={() => setTagMatchMode((m) => (m === 'and' ? 'or' : 'and'))}
            onToggleFavoriteOnly={() => setFavoriteOnly((v) => !v)}
            onFlagFilterChange={setFlagFilter}
            onToggleColorFilter={(c) =>
              setColorFilters((prev) =>
                prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
              )
            }
            onToggleMediaTypeFilter={(cat) =>
              setMediaTypeFilters((prev) =>
                prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
              )
            }
            onDateRangeChange={(from, to) => {
              setYearFilter(null);
              setDateFrom(from);
              setDateTo(to);
            }}
            onSaveSmartView={handleSaveSmartView}
            onOpenPreviewPhoto={(id) => {
              lastSelectedRef.current = id;
              setSelectedIds(new Set([id]));
              setViewMode('loupe');
            }}
            onClearAll={resetAllFilters}
            onClose={() => setSearchStudioOpen(false)}
          />

          {settings.showFilterBar &&
            viewMode !== 'home' &&
            !(isMobileLayout && (mobileUiMode === 'simple' || viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey')) && (
            <FilterBar
              flagFilter={flagFilter}
              onFlagFilterChange={setFlagFilter}
              favoriteOnly={favoriteOnly}
              onToggleFavoriteOnly={() => setFavoriteOnly((v) => !v)}
              favoritesCount={status?.ratedCount ?? 0}
              allTags={tags}
              recentTags={recentTags}
              includeTags={includeTags}
              tagMatchMode={tagMatchMode}
              onToggleIncludeTag={(tag) => {
                setExcludeTags((prev) => prev.filter((t) => t !== tag));
                setIncludeTags((prev) =>
                  prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                );
              }}
              onToggleTagMatchMode={() => setTagMatchMode((m) => (m === 'and' ? 'or' : 'and'))}
              colorFilters={colorFilters}
              onToggleColorFilter={(c) =>
                setColorFilters((prev) =>
                  prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
                )
              }
              mediaTypeFilters={mediaTypeFilters}
              onToggleMediaTypeFilter={(cat) =>
                setMediaTypeFilters((prev) =>
                  prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
                )
              }
              yearFilter={yearFilter}
              availableYears={availableYears}
              onYearFilterChange={setYearFilter}
              sortBy={sortBy}
              onSortByChange={setSortBy}
              autoAdvance={settings.autoAdvance}
              onToggleAutoAdvance={() => updateSettings({ ...settings, autoAdvance: !settings.autoAdvance })}
              onResetVisualFilters={() => {
                setFlagFilter(null);
                setFavoriteOnly(false);
                setColorFilters([]);
                setMediaTypeFilters([]);
                setIncludeTags([]);
                setYearFilter(null);
              }}
            />
          )}

          {/* Dismissible Warning Banner */}
          {!bannerDismissed &&
            !(isMobileLayout && (viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey')) &&
            (status?.readOnly || status?.warning) && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-2 text-xs text-amber-200">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="truncate">
                  {status.readOnly
                    ? 'Read-Only Vault active — browsing works, write actions are disabled.'
                    : status.warning}
                </span>
              </div>
              <button
                onClick={() => setBannerDismissed(true)}
                className="p-0.5 rounded hover:bg-amber-500/20 shrink-0"
                title="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Active Tag/Nav/Type Pills */}
          {viewMode !== 'home' &&
            !(isMobileLayout && (viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey')) &&
            (includeTags.length > 0 || excludeTags.length > 0 || mediaTypeFilters.length > 0 || nav.kind !== 'all') && (
            <div className="px-3 py-1 border-b border-cv-border bg-cv-rail/50 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-cv-muted mr-1">{t('trash.viewLabel')}</span>
              {mediaTypeFilters.map((cat) => (
                <span
                  key={`cat-${cat}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/40"
                >
                  type:{cat}
                  <button onClick={() => setMediaTypeFilters((p) => p.filter((x) => x !== cat))}><X className="w-3 h-3" /></button>
                </span>
              ))}
              {nav.kind !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-elevated border border-cv-border">
                  {nav.kind === 'folder'
                    ? `folder:${formatFolderDisplayPath(nav.path, status?.linkedFolders ?? [])}`
                    : nav.kind === 'collection'
                      ? nav.collection.name
                      : nav.kind === 'category'
                        ? nav.label
                        : nav.kind === 'largest'
                          ? t('sidebar.largestFiles')
                          : nav.kind === 'blurry_dark'
                          ? t('sidebar.blurryDark')
                          : nav.kind === 'smart'
                            ? nav.view.name
                            : nav.kind === 'rejected'
                              ? t('nav.trash')
                              : nav.kind === 'favorites'
                                ? t('sidebar.favorites')
                                : nav.kind === 'untagged'
                                  ? t('sidebar.untagged')
                                  : nav.kind}
                  <button onClick={() => setNav({ kind: 'all' })}><X className="w-3 h-3" /></button>
                </span>
              )}
              {includeTags.map((t) => (
                <span
                  key={`inc-${t}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-accent/20 text-cv-accent border border-cv-accent/40"
                >
                  tag:{t}
                  <button onClick={() => setIncludeTags((p) => p.filter((x) => x !== t))}><X className="w-3 h-3" /></button>
                </span>
              ))}
              {excludeTags.map((t) => (
                <span
                  key={`exc-${t}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40"
                >
                  -tag:{t}
                  <button onClick={() => setExcludeTags((p) => p.filter((x) => x !== t))}><X className="w-3 h-3" /></button>
                </span>
              ))}
              <button onClick={resetAllFilters} className="ml-auto text-cv-muted hover:text-cv-text">
                {t('trash.clearAll')}
              </button>
            </div>
          )}

          {/* 1-Click Mark Banner for Auto-Sorted Review Buckets */}
          {viewMode === 'grid' &&
            !status?.readOnly &&
            (nav.kind === 'blurry_dark' || (nav.kind === 'category' && nav.category !== 'photo')) && (() => {
              const candidates = photos.filter((p) => p.status === 'active' && p.flag !== 'reject');
              if (candidates.length === 0) return null;
              const bucketBytes = candidates.reduce((a, p) => a + p.sizeBytes, 0);
              const bucketName = nav.kind === 'blurry_dark' ? 'Blurry / Too Dark' : nav.label;
              return (
                <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-cv-text">
                  <span>
                    <strong>{candidates.length}</strong> unrejected item(s) in <strong>{bucketName}</strong> (~{formatBytesCompact(bucketBytes)}).
                    <span className="text-cv-muted ml-1.5 hidden md:inline">
                      Review below or mark unwanted shots Rejected (permanently delete anytime from the Rejected tab).
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void handleCurate(candidates.map((p) => p.id), { flag: 'reject' }, false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-rose-400 text-cv-text font-medium"
                    >
                      Mark All Rejected ({candidates.length})
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* Active View Stage */}
          {isMobileLayout && viewMode === 'home' && (
            <MobileActionHome
              status={status}
              months={months}
              scanning={scanning}
              onScan={() => void handleScan()}
              onOpenLinkFolders={() => {
                setDroppedPaths([]);
                setAddModalOpen(true);
              }}
              onOpenDedupe={() => void handleOpenDedupe()}
              onOpenLargest={() => {
                setNav({ kind: 'largest' });
                setViewMode('grid');
              }}
              onStartQuickClean={(month) => setMonthCleanState({ open: true, month })}
              onOpenMonthPicker={() => setMonthCleanState({ open: true, month: null })}
              onBrowseGrid={() => {
                setNav({ kind: 'all' });
                setViewMode('grid');
              }}
              onOpenTrash={() => {
                setNav({ kind: 'rejected' });
                setViewMode('grid');
              }}
              onOpenFavorites={() => {
                setNav({ kind: 'favorites' });
                setViewMode('grid');
              }}
              onOpenScreenshots={() => {
                setNav({ kind: 'category', category: 'screenshot', label: t('sidebar.screenshots') });
                setViewMode('grid');
              }}
              onOpenMessaging={() => {
                setNav({ kind: 'category', category: 'messaging', label: t('sidebar.whatsappChat') });
                setViewMode('grid');
              }}
            />
          )}

          {viewMode === 'dashboard' && (
            <DashboardView
              analytics={analytics}
              status={status}
              onBrowseGrid={() => setViewMode('grid')}
              onJumpCategory={(category, label) => {
                setNav({ kind: 'category', category, label });
                setViewMode('grid');
              }}
              onJumpLargest={() => {
                setNav({ kind: 'largest' });
                setViewMode('grid');
              }}
              onJumpBlurryDark={() => {
                setNav({ kind: 'blurry_dark' });
                setViewMode('grid');
              }}
              onJumpPicked={() => {
                setNav({ kind: 'favorites' });
                setViewMode('grid');
              }}
              onJumpFavorites={() => {
                setNav({ kind: 'favorites' });
                setViewMode('grid');
              }}
              onJumpRejected={() => {
                setNav({ kind: 'rejected' });
                setViewMode('grid');
              }}
              onJumpUntagged={() => {
                setNav({ kind: 'untagged' });
                setViewMode('grid');
              }}
              onJumpYear={(year) => {
                setNav({ kind: 'all' });
                setYearFilter(year);
                setViewMode('grid');
              }}
              onJumpTag={(tagName) => {
                setNav({ kind: 'all' });
                setExcludeTags([]);
                setIncludeTags([tagName]);
                setViewMode('grid');
              }}
              onJumpFolder={(folderPath) => {
                setNav({ kind: 'folder', path: folderPath });
                setViewMode('grid');
              }}
              onOpenDedupe={() => void handleOpenDedupe()}
              onOpenLinkFolders={() => {
                setDroppedPaths([]);
                setAddModalOpen(true);
              }}
              onOpenExport={() => {
                setExportInitialTag(null);
                setExportOpen(true);
              }}
              onOpenSync={() => setSyncOpen(true)}
            />
          )}

          {isMobileLayout && viewMode === 'grid' && selectedIds.size > 0 && (
            <div className="shrink-0 px-3 py-2 bg-cv-accent/15 border-b border-cv-accent/35 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(new Set());
                    lastSelectedRef.current = null;
                  }}
                  aria-label="Clear selection"
                  className="p-1 rounded-lg bg-cv-panel border border-cv-border text-cv-text"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <span className="font-semibold text-cv-text truncate">
                  {selectedIds.size} {t('trash.selected')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(photos.map((p) => p.id)))}
                  className="px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border text-[11px] font-medium text-cv-text"
                >
                  {t('trash.selectAll')}
                </button>
              </div>
            </div>
          )}

          {viewMode === 'grid' && (
            <PhotoGrid
              isMobile={isMobileLayout}
              simpleMode={isMobileLayout && mobileUiMode === 'simple'}
              onRefresh={() => void handleScan()}
              refreshing={scanning}
              vaultRoot={status?.vaultRoot ?? ''}
              linkedFolders={status?.linkedFolders ?? []}
              photos={photos}
              allTags={tags}
              totalVaultPhotos={status?.totalPhotos ?? 0}
              totalMatches={totalMatches}
              onLoadMore={() => setPageLimit((l) => l + 500)}
              onStartMonthClean={(monthKey) => setMonthCleanState({ open: true, month: monthKey })}
              thumbSize={settings.thumbSize}
              onThumbSizeChange={(next) => updateSettings({ ...settings, thumbSize: next })}
              selectedIds={selectedIds}
              readOnly={Boolean(status?.readOnly)}
              groupMode={settings.groupMode}
              onGroupModeChange={(mode) =>
                updateSettings({ ...settings, groupMode: mode, groupByEvent: mode === 'day' })
              }
              favoritesSpotlight={settings.favoritesSpotlight}
              onToggleFavoritesSpotlight={() =>
                updateSettings({ ...settings, favoritesSpotlight: !settings.favoritesSpotlight })
              }
              tagOrder={includeTags}
              recentTags={recentTags}
              enableAnimations={settings.enableAnimations}
              animFeedback={animFeedback}
              activePhotoId={activePhoto?.id ?? null}
              showSizeBadge={nav.kind === 'largest' || sortBy === 'size_desc'}
              scrollResetKey={JSON.stringify([
                nav,
                largestPreset,
                favoriteOnly,
                flagFilter,
                mediaTypeFilters,
                includeTags,
                excludeTags,
                yearFilter,
                dateFrom,
                dateTo,
                debouncedQueryText,
              ])}
              onColCountChange={setGridColCount}
              activeFolderPath={nav.kind === 'folder' ? nav.path : null}
              onNavigateFolder={(path) => {
                setNav(path ? { kind: 'folder', path } : { kind: 'all' });
                setSelectedIds(new Set());
                lastSelectedRef.current = null;
                setLoupeDateScope(null);
              }}
              bannerSlot={
                nav.kind === 'rejected' && photos.length > 0 && !status?.readOnly ? (
                  <div className="mb-3 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
                    <div className="flex items-start gap-2 text-cv-text">
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      <span>
                        <strong>{status?.rejectedCount ?? photos.length}</strong> {t('trash.bannerPhotosInTrash')} (~{formatBytesCompact(photos.reduce((a, p) => a + p.sizeBytes, 0))}). {t('trash.bannerHint')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedPhotos.some((p) => p.flag === 'reject') ? (
                        <button
                          type="button"
                          onClick={() => void handleCurate(selectedPhotos.filter((p) => p.flag === 'reject').map((p) => p.id), { flag: 'unflagged' }, false)}
                          className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                        >
                          <RotateCcw className="w-4 h-4" />
                          {t('trash.restoreSelected')} ({selectedPhotos.filter((p) => p.flag === 'reject').length})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleCurate(photos.filter((p) => p.flag === 'reject').map((p) => p.id), { flag: 'unflagged' }, false)}
                          className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cv-panel border border-cv-border hover:border-emerald-400 text-cv-text font-semibold"
                        >
                          <RotateCcw className="w-4 h-4 text-emerald-400" />
                          {t('trash.restoreShown')} ({photos.length})
                        </button>
                      )}
                      {selectedPhotos.some((p) => p.flag === 'reject') && (
                        <button
                          type="button"
                          onClick={() => setDeleteRejectedTarget(selectedPhotos.filter((p) => p.flag === 'reject'))}
                          className="min-h-[42px] px-3 py-1.5 rounded-xl bg-cv-panel border border-rose-500/45 text-rose-400 hover:bg-rose-500/15 font-semibold"
                        >
                          {t('trash.deleteSelected')} ({selectedPhotos.filter((p) => p.flag === 'reject').length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteRejectedTarget('all')}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                      >
                        <Trash2 className="w-4 h-4" /> {t('trash.emptyTrash')} ({status?.rejectedCount ?? photos.length})
                      </button>
                    </div>
                  </div>
                ) : nav.kind === 'largest' ? (
                  <div className="mb-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-cv-text text-sm">{t('largest.title')}</div>
                        <div className="text-[11px] text-cv-muted">{t('largest.subtitle')}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-1 rounded-full bg-cv-panel border border-cv-border text-[11px] font-mono text-cv-text">
                          {photos.length} {t('largest.shownTotal')} · {formatBytesCompact(photos.reduce((a, p) => a + p.sizeBytes, 0))}
                        </span>
                        {selectedIds.size > 0 && !status?.readOnly && (
                          <button
                            type="button"
                            onClick={() => void handleCurate(Array.from(selectedIds), { flag: 'reject' }, false)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {t('largest.moveSelectedToTrash')} ({selectedIds.size})
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: t('largest.filterAll') },
                          { id: 'videos', label: t('largest.filterVideos') },
                          { id: 'gt10mb', label: t('largest.filter10mb') },
                          { id: 'gt50mb', label: t('largest.filter50mb') },
                          { id: 'photos', label: t('largest.filterPhotos') },
                        ] as const
                      ).map((chip) => {
                        const active = largestPreset === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setLargestPreset(chip.id)}
                            className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-semibold transition ${
                              active
                                ? 'bg-cv-accent border-cv-accent text-white shadow-sm'
                                : 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent/60'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                      <span className="text-[10px] text-cv-muted ml-auto hidden sm:inline">
                        {t('largest.safeHint')}
                      </span>
                    </div>
                  </div>
                ) : nav.kind === 'collection' && !status?.readOnly ? (
                  <div className="mb-2.5 px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-cv-text">
                      Collection: <strong>{nav.collection.name}</strong> ({photos.length} item(s))
                    </span>
                    <div className="flex items-center gap-1.5">
                      {selectedIds.size > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveFromCollection(nav.collection.id, Array.from(selectedIds))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 font-semibold"
                        >
                          <FolderMinus className="w-3 h-3" /> Remove Selected ({selectedIds.size})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds(new Set(photos.map((p) => p.id)));
                          setExportInitialTag(null);
                          setExportOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:brightness-110 text-white font-semibold"
                      >
                        <Download className="w-3 h-3" /> Export Collection
                      </button>
                    </div>
                  </div>
                ) : nav.kind === 'folder' ? (
                  (() => {
                    const folderLabel = formatFolderDisplayPath(nav.path, status?.linkedFolders ?? []);
                    const totalLib = status?.totalPhotos ?? photos.length;
                    const folderTotal =
                      folderCategoryCounts?.path === nav.path
                        ? folderCategoryCounts.total
                        : totalMatches || photos.length;
                    const catCounts =
                      folderCategoryCounts?.path === nav.path ? folderCategoryCounts.counts : null;
                    const catItems: Array<{ value: AutoCategory; label: string; icon: typeof Camera }> = [
                      { value: 'photo', label: 'Photos', icon: Camera },
                      { value: 'video', label: 'Videos', icon: Film },
                      { value: 'screenshot', label: 'Screens', icon: Monitor },
                      { value: 'messaging', label: 'Chat', icon: MessageSquare },
                      { value: 'document', label: 'Docs', icon: FileText },
                    ];
                    return (
                      <div className="mb-2.5 px-3 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/35 space-y-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FolderOpen className="w-4 h-4 text-sky-400 shrink-0" />
                            <div className="min-w-0">
                              <span className="text-cv-muted">Viewing single folder: </span>
                              <strong className="text-cv-text break-all">{folderLabel}</strong>
                              <span className="ml-2 text-[10px] font-mono text-sky-300">
                                ({totalMatches || photos.length} shown · {totalLib.toLocaleString()} total in library)
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setNav({ kind: 'all' });
                              setMediaTypeFilters([]);
                              setLoupeDateScope(null);
                            }}
                            title="Exit single-folder view and show your entire photo library"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-panel border border-sky-500/45 hover:border-cv-accent text-cv-text font-semibold shrink-0 transition"
                          >
                            <ArrowLeft className="w-3 h-3 text-sky-400" />
                            All Media ({totalLib.toLocaleString()})
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-sky-500/20">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted mr-1">
                            In this folder:
                          </span>
                          <button
                            type="button"
                            onClick={() => setMediaTypeFilters([])}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium transition ${
                              mediaTypeFilters.length === 0
                                ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                                : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text'
                            }`}
                          >
                            <span>All</span>
                            <span className="font-mono opacity-80">{folderTotal}</span>
                          </button>
                          {catItems.map((ci) => {
                            const Icon = ci.icon;
                            const active = mediaTypeFilters.includes(ci.value);
                            const cnt = catCounts ? catCounts[ci.value] : null;
                            return (
                              <button
                                key={ci.value}
                                type="button"
                                onClick={() =>
                                  setMediaTypeFilters((prev) =>
                                    prev.includes(ci.value)
                                      ? prev.filter((x) => x !== ci.value)
                                      : [...prev, ci.value],
                                  )
                                }
                                title={`Filter ${ci.label} inside "${folderLabel}" (click multiple to combine)`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium transition ${
                                  active
                                    ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                                    : cnt === 0
                                      ? 'bg-cv-panel/50 border-cv-border/60 text-cv-muted/60 hover:text-cv-text'
                                      : 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent'
                                }`}
                              >
                                <Icon className="w-3 h-3" />
                                <span>{ci.label}</span>
                                {cnt !== null && <span className="font-mono opacity-75">{cnt}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()
                ) : null
              }
              onStartPhotoDrag={(ids) => setDraggingPhotoIds(ids)}
              onEndPhotoDrag={() => setDraggingPhotoIds([])}
              onSelect={handleSelectPhoto}
              onSelectBatch={(ids) => setSelectedIds(new Set(ids))}
              onTagBatch={(ids, tag) => void handleAddTag(ids, tag, settings.defaultSyncXmp)}
              onFocusDateGroup={(dk) => setActiveDateKey(dk)}
              onOpenLoupe={(id, dateScope) => {
                lastSelectedRef.current = id;
                setSelectedIds(new Set([id]));
                setLoupeDateScope(dateScope ?? null);
                setViewMode('loupe');
              }}
              onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
              onCurate={(id, patch) => void handleCurate([id], patch, false)}
              onPhotoContextMenu={openPhotoContextMenu}
              onCanvasContextMenu={(e) => setCtxMenu({ x: e.clientX, y: e.clientY, target: { kind: 'canvas' } })}
              onClearFilters={resetAllFilters}
              onOpenAddPhotos={() => setAddModalOpen(true)}
            />
          )}

          {viewMode === 'loupe' && (
            <div
              className="flex-1 flex flex-col min-h-0"
              onContextMenu={(e) => {
                if (activePhoto) {
                  e.preventDefault();
                  openPhotoContextMenu(e, activePhoto.id);
                }
              }}
            >
              <LoupeView
                vaultRoot={status?.vaultRoot ?? ''}
                linkedFolders={status?.linkedFolders ?? []}
                photo={activePhoto}
                prevPhoto={activePhotoIndex > 0 ? activeSequence[activePhotoIndex - 1] : null}
                nextPhoto={
                  activePhotoIndex >= 0 && activePhotoIndex < activeSequence.length - 1
                    ? activeSequence[activePhotoIndex + 1]
                    : null
                }
                index={activePhotoIndex}
                total={activeSequence.length}
                readOnly={Boolean(status?.readOnly)}
                allTags={tags}
                colorLabelNames={settings.colorLabelNames}
                scopeLabel={loupeDateScope?.label}
                onClearScope={() => setLoupeDateScope(null)}
                onBackToGrid={() => {
                  setLoupeDateScope(null);
                  if (returnFromLoupeRef.current) {
                    const dest = returnFromLoupeRef.current;
                    returnFromLoupeRef.current = null;
                    setViewMode(dest);
                    return;
                  }
                  setExplicitComparePhotos(null);
                  setViewMode('grid');
                }}
                onPrev={() => stepPhoto(-1)}
                onNext={() => stepPhoto(1)}
                onOpenExternal={(relPath) => void cvClient.openFileExternally(relPath)}
                onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
                onCompareWithNext={() => {
                  const next = activeSequence[activePhotoIndex + 1] ?? activeSequence[activePhotoIndex - 1];
                  if (activePhoto && next) {
                    setExplicitComparePhotos([activePhoto, next]);
                    setViewMode('compare');
                  } else {
                    setViewMode('compare');
                  }
                }}
                onAddTag={(id, tag) => void handleAddTag([id], tag, settings.defaultSyncXmp)}
                onRemoveTag={(id, tag) => void handleRemoveTag([id], tag, settings.defaultSyncXmp)}
                onCurate={(id, patch) => void handleCurate([id], patch, true)}
              />
            </div>
          )}

          {viewMode === 'compare' && (
            <CompareView
              vaultRoot={status?.vaultRoot ?? ''}
              linkedFolders={status?.linkedFolders ?? []}
              left={comparePair[0]}
              right={comparePair[1]}
              candidates={compareCandidates}
              allTags={tags}
              colorLabelNames={settings.colorLabelNames}
              readOnly={Boolean(status?.readOnly)}
              onBackToGrid={() => {
                setExplicitComparePhotos(null);
                setViewMode('grid');
              }}
              onOpenLoupe={(id) => {
                returnFromLoupeRef.current = 'compare';
                lastSelectedRef.current = id;
                setSelectedIds(new Set([id]));
                setViewMode('loupe');
              }}
              onAddTag={(id, tag) => void handleAddTag([id], tag, settings.defaultSyncXmp)}
              onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
              onCurate={(id, patch) => void handleCurate([id], patch, false)}
            />
          )}

          {viewMode === 'survey' && (
            <SurveyView
              vaultRoot={status?.vaultRoot ?? ''}
              linkedFolders={status?.linkedFolders ?? []}
              photos={
                explicitComparePhotos && explicitComparePhotos.length >= 2
                  ? explicitComparePhotos.slice(0, 9)
                  : selectedPhotos.length >= 2
                    ? selectedPhotos.slice(0, 9)
                    : photos.slice(surveyBatchOffset, surveyBatchOffset + 6)
              }
              allTags={tags}
              readOnly={Boolean(status?.readOnly)}
              batchStart={surveyBatchOffset}
              batchTotal={
                (explicitComparePhotos && explicitComparePhotos.length >= 2) || selectedPhotos.length >= 2
                  ? undefined
                  : photos.length
              }
              onPrevBatch={() => setSurveyBatchOffset((o) => Math.max(0, o - 6))}
              onNextBatch={() =>
                setSurveyBatchOffset((o) => (o + 6 < photos.length ? o + 6 : o))
              }
              onBackToGrid={() => {
                setExplicitComparePhotos(null);
                setViewMode('grid');
              }}
              onCurate={(id, patch) => void handleCurate([id], patch, false)}
              onTagBatch={(ids, tag) => void handleAddTag(ids, tag, false)}
              onKeepOnly={(winnerId, group) => void handleKeepSharpestMembers(winnerId, group)}
              onOpenLoupe={(id) => {
                returnFromLoupeRef.current = 'survey';
                lastSelectedRef.current = id;
                setSelectedIds(new Set([id]));
                setLoupeDateScope(null);
                setViewMode('loupe');
              }}
            />
          )}

          {!isMobileLayout &&
          ((viewMode !== 'grid' && viewMode !== 'dashboard') || (viewMode === 'grid' && settings.showFilmstripInGrid)) ? (
            <Filmstrip
              vaultRoot={status?.vaultRoot ?? ''}
              linkedFolders={status?.linkedFolders ?? []}
              photos={activeSequence}
              activeId={activePhoto?.id ?? null}
              selectedIds={selectedIds}
              useFastThumbnails={settings.useFastThumbnails}
              onSelect={(id, toggle) => {
                lastSelectedRef.current = id;
                setSelectedIds((prev) => {
                  if (!toggle) return new Set([id]);
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                });
              }}
            />
          ) : null}
          {/* Native Android Bottom Navigation / Selection Action Bar on Mobile (hidden during full-screen inspect); Segmented Footer on Desktop */}
          {isMobileLayout ? (
            viewMode === 'loupe' || viewMode === 'compare' || viewMode === 'survey' ? null : (
            <MobileActionDock
              viewMode={viewMode}
              activeNavKind={nav.kind}
              rejectedCount={status?.rejectedCount ?? 0}
              mobileUiMode={mobileUiMode}
              onToggleMobileUiMode={toggleMobileUiMode}
              selectedPhotos={selectedPhotos}
              allTags={tags}
              collections={collections}
              activeCollection={nav.kind === 'collection' ? nav.collection : null}
              readOnly={Boolean(status?.readOnly)}
              activeSheet={mobileSheet}
              onChangeSheet={setMobileSheet}
              onGoHome={() => setViewMode('home')}
              onGoGrid={() => {
                setViewMode('grid');
                if (nav.kind !== 'all') setNav({ kind: 'all' });
              }}
              onOpenDedupe={() => void handleOpenDedupe()}
              onOpenTrash={() => {
                setViewMode('grid');
                setNav({ kind: 'rejected' });
              }}
              onOpenSidebar={() => setSidebarCollapsed((v) => !v)}
              onOpenLinkFolders={() => {
                setDroppedPaths([]);
                setAddModalOpen(true);
              }}
              onOpenDashboard={() => setViewMode('dashboard')}
              onOpenSettings={() => {
                setSettingsInitialTab('prefs');
                setSettingsOpen(true);
              }}
              onCheckUpdates={() => void handleCheckForUpdates(true)}
              onCurate={(ids, patch) => void handleCurate(ids, patch, false)}
              onAddTag={(ids, tag) => void handleAddTag(ids, tag, false)}
              onRemoveTag={(ids, tag) => void handleRemoveTag(ids, tag, false)}
              onAddToCollection={(cid, ids) => void handleAddToCollection(cid, ids)}
              onRemoveFromCollection={(cid, ids) => void handleRemoveFromCollection(cid, ids)}
              onCreateCollection={(name) => {
                void cvClient.createCollection(name).then(async (col) => {
                  await refreshCatalog();
                  if (selectedPhotos.length > 0) {
                    await handleAddToCollection(col.id, selectedPhotos.map((p) => p.id));
                  }
                });
              }}
              onCompareSelected={() => setViewMode('compare')}
              onExportSelected={() => {
                setExportInitialTag(null);
                setExportOpen(true);
              }}
              onOpenInspector={() => setInspectorCollapsed(false)}
              onDeleteRejectedSelected={(items) => setDeleteRejectedTarget(items)}
            />
            )
          ) : (
          <footer className="h-9 shrink-0 px-3 border-t border-cv-border bg-cv-rail flex items-center justify-between text-[11px] text-cv-muted gap-3">
            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-cv-bg border border-cv-border">
                {(
                  [
                    { id: 'dashboard', label: 'Dashboard', key: 'D', icon: BarChart3 },
                    { id: 'grid', label: 'Grid', key: 'G', icon: Grid3X3 },
                    { id: 'loupe', label: 'Loupe', key: 'E', icon: Maximize },
                    { id: 'compare', label: 'Compare', key: 'C', icon: Columns2 },
                    { id: 'survey', label: 'Survey', key: 'N', icon: LayoutGrid },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = viewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setViewMode(item.id)}
                      title={`${item.label} view (${item.key})`}
                      className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition ${
                        active
                          ? 'bg-cv-panel text-cv-accent font-semibold shadow-sm border border-cv-border'
                          : 'border border-transparent hover:bg-cv-elevated hover:text-cv-text'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{item.label}</span>
                      <kbd className="text-[9px] opacity-60 hidden md:inline">{item.key}</kbd>
                    </button>
                  );
                })}
              </div>
              {viewMode === 'grid' && (
                <button
                  onClick={() => updateSettings({ ...settings, showFilmstripInGrid: !settings.showFilmstripInGrid })}
                  className={`p-1.5 rounded-lg border transition ${
                    settings.showFilmstripInGrid
                      ? 'bg-cv-panel border-cv-accent/50 text-cv-accent'
                      : 'border-transparent hover:bg-cv-elevated hover:text-cv-text'
                  }`}
                  title="Toggle bottom filmstrip"
                >
                  <Film className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 text-[10px] font-mono">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    status?.portable ? 'bg-emerald-500' : 'bg-cv-muted'
                  }`}
                />
                {photos.length} shown · {selectedIds.size} selected
              </span>
              {undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  className="text-amber-400 hover:underline hidden sm:inline"
                >
                  Undo ({undoStack.length})
                </button>
              )}
              {!isTauriRuntime() && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400">Browser Preview</span>
              )}
            </div>
          </footer>
          )}
        </main>

        {!inspectorCollapsed && (
          <>
            {isMobileLayout && (
              <div
                className="fixed inset-0 z-30 bg-black/50"
                onClick={() => setInspectorCollapsed(true)}
              />
            )}
            <div
              className={
                isMobileLayout
                  ? 'fixed inset-y-0 right-0 z-40 flex h-full max-w-[92vw] shadow-2xl'
                  : 'flex h-full shrink-0'
              }
            >
          <Inspector
            selectedPhotos={selectedPhotos}
            linkedFolders={status?.linkedFolders ?? []}
            allTags={tags}
            recentTags={recentTags}
            collections={collections}
            activeCollection={nav.kind === 'collection' ? nav.collection : null}
            rules={rules}
            readOnly={Boolean(status?.readOnly)}
            width={settings.inspectorWidth}
            onWidthChange={(next) => updateSettings({ ...settings, inspectorWidth: next })}
            onCurate={(ids, patch) => void handleCurate(ids, patch, false)}
            onAddTag={(ids, tag) => void handleAddTag(ids, tag, false)}
            onRemoveTag={(ids, tag) => void handleRemoveTag(ids, tag, false)}
            onAddToCollection={(cid, ids) => void handleAddToCollection(cid, ids)}
            onRemoveFromCollection={(cid, ids) => void handleRemoveFromCollection(cid, ids)}
            onCompareSelected={() => setViewMode('compare')}
            onSurveySelected={() => setViewMode('survey')}
            onExportSelected={() => {
              setExportInitialTag(null);
              setExportOpen(true);
            }}
            onDeleteRejectedSelected={(items) => setDeleteRejectedTarget(items)}
            onClearSelection={() => setSelectedIds(new Set())}
            onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
            isMobile={isMobileLayout}
            onCloseMobile={() => setInspectorCollapsed(true)}
          />
            </div>
          </>
        )}
      </div>

      {/* Context Menu */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          target={ctxMenu.target}
          selectedPhotos={selectedPhotos}
          allTags={tags}
          collections={collections}
          activeCollection={nav.kind === 'collection' ? nav.collection : null}
          readOnly={Boolean(status?.readOnly)}
          colorLabelNames={settings.colorLabelNames}
          folderIcons={settings.folderIcons}
          onClose={() => setCtxMenu(null)}
          onCurate={(ids, patch) => void handleCurate(ids, patch, false)}
          onAddTag={(ids, tag) => void handleAddTag(ids, tag, false)}
          onAddToCollection={(cid, ids) => void handleAddToCollection(cid, ids)}
          onRemoveFromCollection={(cid, ids) => void handleRemoveFromCollection(cid, ids)}
          onDeleteRejectedSelected={(ids) => {
            const targets = photos.filter((p) => ids.includes(p.id) && p.flag === 'reject');
            if (targets.length > 0) setDeleteRejectedTarget(targets);
            else showToast('Mark items as Rejected (X) first before deleting from device.', 'info');
          }}
          onExportSelected={(ids) => {
            if (ids.length > 0) setSelectedIds(new Set(ids));
            setExportInitialTag(null);
            setExportOpen(true);
          }}
          onSetView={(v) => setViewMode(v)}
          onSelectAll={() => setSelectedIds(new Set(photos.map((p) => p.id)))}
          onClearSelection={() => setSelectedIds(new Set())}
          onOpenAddPhotos={() => setAddModalOpen(true)}
          onToggleGroup={() =>
            updateSettings({
              ...settings,
              groupMode: settings.groupMode === 'day' ? 'flat' : 'day',
              groupByEvent: settings.groupMode !== 'day',
            })
          }
          onOpenSettings={() => setSettingsOpen(true)}
          onFilterTag={(tag, exclude) => {
            if (exclude) {
              setIncludeTags((p) => p.filter((x) => x !== tag));
              setExcludeTags((p) => (p.includes(tag) ? p : [...p, tag]));
            } else {
              setExcludeTags((p) => p.filter((x) => x !== tag));
              setIncludeTags((p) => (p.includes(tag) ? p : [...p, tag]));
            }
          }}
          onExportTag={(tag) => {
            setExportInitialTag(tag);
            setExportOpen(true);
          }}
          onRenameTag={(tag) => setTagModal({ mode: 'rename', tag })}
          onMergeTag={(tag) => setTagModal({ mode: 'merge', tag })}
          onDeleteTag={(tag) => void handleDeleteTag(tag)}
          onSetFolderIcon={handleSetFolderIcon}
          onOpenCollection={(collection) => setNav({ kind: 'collection', collection })}
          onDeleteCollection={(id) =>
            void cvClient.deleteCollection(id).then(() => {
              if (nav.kind === 'collection' && nav.collection.id === id) setNav({ kind: 'all' });
              return refreshCatalog();
            })
          }
          onUnlinkFolder={(linkId, label) => void handleUnlinkFolder(linkId, label)}
          onUnlinkSubfolder={(folderRelPath, label) => void handleUnlinkSubfolder(folderRelPath, label)}
          onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
          onSelectFolder={(path) => setNav({ kind: 'folder', path })}
        />
      )}

      {/* Lazy-loaded Modals (zero startup parse/RAM overhead) */}
      <Suspense fallback={null}>
        {addModalOpen && <AddPhotosModal
        open={addModalOpen}
        currentVaultRoot={status?.vaultRoot ?? ''}
        initialDroppedPaths={droppedPaths}
        recentFolders={recentFolders}
        linkedFolders={status?.linkedFolders ?? []}
        folders={folders}
        importing={importing}
        cancelling={cancelling}
        progress={activeProgress}
        onCancelOperation={() => void handleCancelOperation()}
        onLinkFolders={(paths) => void handleLinkFolders(paths)}
        onUnlinkFolder={(linkId, label) => void handleUnlinkFolder(linkId, label)}
        onRestoreSubfolder={(linkId, subPath) => void handleRestoreSubfolder(linkId, subPath)}
        onOpenInExplorer={(relPath) => void handleOpenInExplorer(relPath)}
        onOpenVault={(folder) => {
          setAddModalOpen(false);
          setDroppedPaths([]);
          void mountAndScanFolder(folder, false, true);
        }}
        onClose={() => {
          setAddModalOpen(false);
          setDroppedPaths([]);
        }}
      />}

      {smartRulesOpen && <SmartRulesModal
        open={smartRulesOpen}
        rulesConfig={rules}
        onSave={async (cfg) => {
          const saved = await cvClient.saveRules(cfg);
          setRules(saved);
          showToast('Smart Rules saved.', 'success');
        }}
        onSaveAndPreview={async (cfg) => {
          const saved = await cvClient.saveRules(cfg);
          setRules(saved);
          setSmartRulesOpen(false);
          setDryRunReport(await cvClient.runDryRun('tag_only'));
        }}
        onClose={() => setSmartRulesOpen(false)}
      />}

      {settingsOpen && <SettingsModal
        open={settingsOpen}
        settings={settings}
        status={status}
        buildingThumbs={buildingThumbs}
        initialTab={settingsInitialTab}
        onChange={(next) => {
          updateSettings(next);
          setPhashThreshold(next.defaultPhashThreshold);
        }}
        onRebuildThumbs={() => void handleGenerateThumbnails(true)}
        onClearThumbs={() => void handleClearThumbCache()}
        onOpenSync={() => setSyncOpen(true)}
        onCheckForUpdates={() => void handleCheckForUpdates(true)}
        checkingUpdate={checkingUpdate}
        appVersion={appVersion}
        updatingApp={updatingApp}
        updateProgress={updateProgress}
        onInstallUpdateFromFile={() => void handleInstallUpdateFromLocal(false)}
        onInstallUpdateFromFolder={() => void handleInstallUpdateFromLocal(true)}
        onOpenDownloadPage={() => {
          void cvClient.openExternalUrl('https://chronovault.loshkotel.workers.dev/#download').catch(() => {
            showToast('Could not open download page in browser.', 'error');
          });
        }}
        onReplayWalkthrough={() => {
          setSettingsOpen(false);
          setWalkthroughOpen(true);
        }}
        onClose={() => setSettingsOpen(false)}
      />}

      <DeleteRejectedModal
        open={deleteRejectedTarget !== null}
        items={
          deleteRejectedTarget === 'all'
            ? photos.filter((p) => p.flag === 'reject')
            : deleteRejectedTarget ?? []
        }
        totalRejectedCount={status?.rejectedCount ?? 0}
        isAll={deleteRejectedTarget === 'all'}
        deleting={deletingRejected}
        linkedFolders={status?.linkedFolders ?? []}
        onConfirm={() => void handleConfirmDeleteRejected()}
        onClose={() => setDeleteRejectedTarget(null)}
      />

      <HistoryModal
        open={historyOpen}
        entries={actionHistory}
        undoingId={undoingHistoryId}
        vaultRoot={status?.vaultRoot ?? ''}
        linkedFolders={status?.linkedFolders ?? []}
        photosById={photosById}
        onUndoEntry={(id) => void handleUndoEntry(id)}
        onSelectPhotos={handleSelectHistoryPhotos}
        onOpenExportFolder={(dir) => void cvClient.openExternalFolder(dir)}
        onClearHistory={handleClearHistory}
        onClose={() => setHistoryOpen(false)}
      />

      {exportOpen && <ExportModal
        open={exportOpen}
        selectedCount={selectedIds.size}
        favoritesCount={status?.ratedCount ?? 0}
        currentViewCount={photos.length}
        allTags={tags}
        availableYears={availableYears}
        initialIncludeTags={exportInitialTag ? [exportInitialTag] : includeTags}
        initialFavoriteOnly={exportInitialTag ? false : favoriteOnly}
        initialDateFrom={exportInitialTag ? null : dateFrom}
        initialDateTo={exportInitialTag ? null : dateTo}
        exporting={exporting}
        onExportFiltered={(req, fallbackScope) => void handleExportFiltered(req, fallbackScope)}
        onClose={() => {
          setExportOpen(false);
          setExportInitialTag(null);
        }}
      />}

      {syncOpen && <SyncVaultModal
        open={syncOpen}
        localVaultRoot={status?.vaultRoot ?? ''}
        readOnly={Boolean(status?.readOnly)}
        onPreview={async (src) => {
          try {
            return await cvClient.syncFromCatalog(src, true);
          } catch (err) {
            const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
            showToast(`Sync preview failed: ${msg}`, 'error');
            return null;
          }
        }}
        onApply={async (src) => {
          try {
            const res = await cvClient.syncFromCatalog(src, false);
            await refreshCatalog();
            await refreshStatus();
            showToast(
              `Synced ${res.matchedPhotos} photo(s): +${res.tagsToAdd} tag(s), +${res.collectionsToAdd} collection(s). Image files untouched.`,
              'success',
            );
            return res;
          } catch (err) {
            const msg = typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
            showToast(`Sync failed: ${msg}`, 'error');
            return null;
          }
        }}
        onClose={() => setSyncOpen(false)}
      />}

      {/* Floating Animated Progress Dock for background operations */}
      <LiveProgressDock
        visible={!addModalOpen && (scanning || importing || buildingThumbs || exporting || applying)}
        progress={activeProgress}
        cancelling={cancelling}
        onCancel={
          scanning || importing || buildingThumbs || exporting
            ? () => void handleCancelOperation()
            : undefined
        }
        label={
          importing
            ? 'Linking & indexing folder(s)...'
            : scanning
              ? 'Scanning linked folders...'
              : buildingThumbs
                ? 'Building fast 400px thumbnails...'
                : exporting
                  ? 'Copying keepers to destination...'
                  : 'Applying tags & marks...'
        }
      />

      <ThumbPromptModal
        open={thumbPromptOpen}
        photoCount={status?.totalPhotos ?? 0}
        maxCacheMb={settings.thumbCacheMaxMb}
        onUseFastThumbs={() => {
          setThumbPromptOpen(false);
          void handleGenerateThumbnails(true);
        }}
        onKeepFull={() => {
          setThumbPromptOpen(false);
          updateSettings({ ...settings, useFastThumbnails: true, thumbPromptDecided: true });
        }}
      />

      {notableUpdateBanner && !availableUpdate && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[55] max-w-md w-[calc(100vw-2rem)] px-3.5 py-2.5 rounded-xl bg-cv-panel/95 border border-cv-accent/45 shadow-xl backdrop-blur flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0 truncate text-cv-text">
            <span className="font-semibold text-cv-accent">v{notableUpdateBanner.latestVersion}</span>
            <span className="text-cv-muted"> · {notableUpdateBanner.notes[0] || 'New features & improvements ready'}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAvailableUpdate(notableUpdateBanner);
                setNotableUpdateBanner(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-cv-accent text-white font-semibold hover:brightness-110 transition"
            >
              Update
            </button>
            <button
              type="button"
              onClick={() => {
                dismissUpdateBanner(notableUpdateBanner.latestVersion);
                setNotableUpdateBanner(null);
              }}
              aria-label="Dismiss update notice"
              className="px-1.5 py-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {spaceFreedModal && (
        <SpaceFreedModal
          open={true}
          freedBytes={spaceFreedModal.freedBytes}
          deletedCount={spaceFreedModal.deletedCount}
          lifetimeBytes={spaceFreedModal.lifetimeBytes}
          onOpenExternal={(url) => {
            void cvClient.openExternalUrl(url).catch(() => {});
          }}
          onDontShowAgain={() => disableSpaceCelebrationForever()}
          onClose={() => setSpaceFreedModal(null)}
        />
      )}

      {availableUpdate && (
        <UpdateModal
          update={availableUpdate}
          updating={updatingApp}
          progress={updateProgress}
          onAutoInstall={(upd) => void handleAutoInstallUpdate(upd)}
          onInstallFromFile={() => void handleInstallUpdateFromLocal(false)}
          onDownload={(url) => {
            void cvClient.openExternalUrl(url).catch(() => {
              showToast('Could not open browser for download.', 'error');
            });
            setAvailableUpdate(null);
          }}
          onSkipVersion={(ver) => {
            updateSettings({ ...settings, skippedUpdateVersion: ver });
            setAvailableUpdate(null);
            showToast(`Skipped update notification for v${ver}.`, 'info');
          }}
          onClose={() => setAvailableUpdate(null)}
        />
      )}

      {tagModal && (
        <TagManageModal
          mode={tagModal.mode}
          sourceTag={tagModal.tag}
          allTags={tags}
          onRename={(tag, newName) => void handleRenameTag(tag, newName)}
          onMerge={(src, targetId) => void handleMergeTags(src, targetId)}
          onDelete={(tag) => void handleDeleteTag(tag)}
          onSwitchMode={(mode, tag) => setTagModal({ mode, tag })}
          onClose={() => setTagModal(null)}
        />
      )}

      {dryRunReport && (
        <DryRunModal
          report={dryRunReport}
          applying={applying}
          readOnly={Boolean(status?.readOnly)}
          onApply={(runId, confirm) => void handleApplySortPlan(runId, confirm)}
          onClose={() => setDryRunReport(null)}
        />
      )}

      {dedupeReport && (
        <div className={viewMode === 'grid' || viewMode === 'home' ? '' : 'hidden'}>
          <DedupeModal
            report={dedupeReport}
            threshold={phashThreshold}
            readOnly={Boolean(status?.readOnly)}
            vaultRoot={status?.vaultRoot ?? ''}
            linkedFolders={status?.linkedFolders ?? []}
            useFastThumbnails={settings.useFastThumbnails}
            isMobile={isMobileLayout}
            simpleMode={isMobileLayout && mobileUiMode === 'simple'}
            onThresholdChange={(next) => {
              setPhashThreshold(next);
              void handleOpenDedupe(next);
            }}
            onMarkDuplicates={(keepIds, extraIds, label, kind) =>
              void handleMarkDuplicates(keepIds, extraIds, label, kind)
            }
            onDismissGroup={(photoIds, kind) => void handleDismissDuplicateGroup(photoIds, kind)}
            onCompareCluster={handleComparePhotoList}
            onInspectPhoto={(photo, clusterPhotos) => {
              setExplicitComparePhotos(clusterPhotos);
              lastSelectedRef.current = photo.id;
              setSelectedIds(new Set([photo.id]));
              setLoupeDateScope(null);
              setViewMode('loupe');
            }}
            onClose={() => {
              setDedupeReport(null);
              if (nav.kind === 'rejected' && photos.length === 0) {
                setNav({ kind: 'all' });
              }
            }}
          />
        </div>
      )}

      {walkthroughOpen && (
        <OnboardingWalkthroughModal
          open={walkthroughOpen}
          onClose={() => {
            setWalkthroughOpen(false);
            updateSettings({ ...settings, walkthroughCompleted: true });
          }}
          onLinkFirstFolder={() => {
            setWalkthroughOpen(false);
            updateSettings({ ...settings, walkthroughCompleted: true });
            setDroppedPaths([]);
            setAddModalOpen(true);
          }}
        />
      )}
      </Suspense>

      <MonthSwipeClean
        open={monthCleanState.open}
        initialMonth={monthCleanState.month}
        months={months}
        vaultRoot={status?.vaultRoot ?? ''}
        linkedFolders={status?.linkedFolders ?? []}
        readOnly={Boolean(status?.readOnly)}
        onCurate={async (ids, patch) => {
          await handleCurate(ids, patch, false);
        }}
        onOpenTrash={() => {
          setNav({ kind: 'rejected' });
          setViewMode('grid');
        }}
        onClose={() => setMonthCleanState({ open: false, month: null })}
      />

      <CommandPalette
        open={paletteOpen}
        actions={paletteActions}
        onClose={() => setPaletteOpen(false)}
      />

      {ejectedVault && (
        <div className="fixed inset-0 top-8 z-30 bg-cv-bg flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-emerald-500/40 bg-cv-panel p-6 shadow-2xl text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-7 h-7" />
            </div>
            {ejectedVault.closingApp ? (
              <>
                <h2 className="text-lg font-bold text-cv-text">
                  All Changes Saved — Closing ChronoVault…
                </h2>
                <p className="text-xs text-cv-muted leading-relaxed">
                  Flushed all database journals and closed open handles. Once this window closes,
                  your portable drive is safe to unplug.
                </p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-bold text-cv-text">Vault Safely Ejected</h2>
                {ejectedVault.vaultRoot && (
                  <div className="text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-1.5 break-all">
                    {ejectedVault.vaultRoot}
                  </div>
                )}
                <p className="text-xs text-cv-muted leading-relaxed">
                  All database journals are flushed and file handles are closed. You can now safely
                  eject your portable drive in Windows.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {ejectedVault.vaultRoot && (
                    <button
                      onClick={() => {
                        const target = ejectedVault.vaultRoot;
                        setEjectedVault(null);
                        setEjecting(false);
                        void mountAndScanFolder(target, true, false);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-cv-accent text-white text-xs font-semibold hover:brightness-110 transition"
                    >
                      Re-mount This Vault
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setEjectedVault(null);
                      setEjecting(false);
                      setAddModalOpen(true);
                    }}
                    className="px-3.5 py-2 rounded-lg border border-cv-border bg-cv-elevated text-cv-text text-xs font-semibold hover:border-cv-accent transition"
                  >
                    Open Another Vault
                  </button>
                  <button
                    onClick={() => void cvClient.exitApp()}
                    className="px-3.5 py-2 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 text-xs font-semibold hover:bg-rose-500/25 transition inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Close App
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <ShortcutsHudModal
        open={shortcutsOpen}
        hotkeys={settings.hotkeys}
        onCustomize={() => {
          setSettingsInitialTab('hotkeys');
          setSettingsOpen(true);
        }}
        onClose={() => setShortcutsOpen(false)}
      />
      <StudioToast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
export default App;
