import type {
  DuplicateCluster,
  DuplicateGroupsReport,
  LinkedFolder,
  PhotoRecord,
} from '@chronovault/contracts';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  HelpCircle,
  Images,
  Info,
  Layers,
  LayoutGrid,
  List,
  Maximize2,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoThumbUrl,
} from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { hapticSuccess, hapticTap, hapticTick, hapticWarning } from '../utils/haptics';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';
import { GifAsset } from './GifAsset';
import { SharpnessHelpTrigger } from './ui/StudioControls';
import { VideoPoster } from './VideoPoster';

interface DedupeModalProps {
  report: DuplicateGroupsReport;
  threshold: number;
  readOnly: boolean;
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  useFastThumbnails: boolean;
  isMobile?: boolean;
  simpleMode?: boolean;
  onThresholdChange: (next: number) => void;
  onMarkDuplicates: (
    keepIds: number[],
    extraIds: number[],
    label: string,
    kind: 'exact' | 'near',
  ) => void;
  onDismissGroup?: (photoIds: number[], kind: 'exact' | 'near') => void;
  onCompareCluster: (photos: PhotoRecord[]) => void;
  onInspectPhoto?: (photo: PhotoRecord, clusterPhotos: PhotoRecord[]) => void;
  onClose: () => void;
}

type DedupeTab = 'exact' | 'similar';
type BrowseMode = 'guided' | 'compact' | 'cards';
type SortMode = 'size_desc' | 'count_desc' | 'newest' | 'closest';

const HELP_DISMISSED_KEY = 'chronovault.dedupeHelpDismissed.v1';
const PAGE_STEP = 40;

function sensitivityLabel(threshold: number): string {
  if (threshold <= 4) return 'Strict';
  if (threshold <= 9) return 'Burst';
  return 'Loose';
}

function clusterMonthKey(c: DuplicateCluster): string {
  const bestDate = c.photos
    .map((p) => p.takenAt || '')
    .filter(Boolean)
    .sort()
    .reverse()[0];
  if (!bestDate || bestDate.length < 7) return 'Undated';
  return bestDate.slice(0, 7);
}

function clusterNewestStamp(c: DuplicateCluster): string {
  return (
    c.photos
      .map((p) => p.takenAt || '')
      .filter(Boolean)
      .sort()
      .reverse()[0] || ''
  );
}

function clusterReclaimableBytes(c: DuplicateCluster, keepSet: Set<number>): number {
  let bytes = 0;
  for (const p of c.photos) {
    if (!keepSet.has(p.id)) bytes += p.sizeBytes;
  }
  return bytes;
}

export function DedupeModal({
  report,
  threshold,
  readOnly,
  vaultRoot,
  linkedFolders,
  useFastThumbnails,
  isMobile = false,
  simpleMode = false,
  onThresholdChange,
  onMarkDuplicates,
  onDismissGroup,
  onCompareCluster,
  onInspectPhoto,
  onClose,
}: DedupeModalProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<DedupeTab>(() =>
    report.exactClusters.length > 0
      ? 'exact'
      : report.nearClusters.length > 0
        ? 'similar'
        : 'exact',
  );

  const [browseMode, setBrowseMode] = useState<BrowseMode>(() =>
    isMobile || simpleMode ? 'guided' : 'cards',
  );
  const [sortMode, setSortMode] = useState<SortMode>('count_desc');
  const [guidedIndex, setGuidedIndex] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [expandedClusterIds, setExpandedClusterIds] = useState<Set<string>>(() => new Set());
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(() => new Set());
  const [skippedClusterIds, setSkippedClusterIds] = useState<Set<string>>(() => new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  // Collapsible controls tray: collapsed by default on mobile so ~85% of screen shows photos!
  const [controlsOpen, setControlsOpen] = useState<boolean>(() => !isMobile);

  const guidedSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const fastRailRef = useRef<HTMLDivElement>(null);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [scrollTopPx, setScrollTopPx] = useState(0);
  const [canFastScroll, setCanFastScroll] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const [showHelp, setShowHelp] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HELP_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const dismissHelp = () => {
    setShowHelp(false);
    try {
      localStorage.setItem(HELP_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (activeTab === 'exact' && report.exactClusters.length === 0 && report.nearClusters.length > 0) {
      setActiveTab('similar');
    } else if (activeTab === 'similar' && report.nearClusters.length === 0 && report.exactClusters.length > 0) {
      setActiveTab('exact');
    }
  }, [activeTab, report.exactClusters.length, report.nearClusters.length]);

  const [photoKeepOverrides, setPhotoKeepOverrides] = useState<Record<number, boolean>>({});

  const getKeepSet = (c: DuplicateCluster): Set<number> => {
    const ks = new Set<number>();
    for (const p of c.photos) {
      const override = photoKeepOverrides[p.id];
      if (override === true) {
        ks.add(p.id);
      } else if (override === undefined && p.id === c.recommendedKeepId) {
        ks.add(p.id);
      }
    }
    if (ks.size === 0 && c.photos.length > 0) {
      const fallback = c.photos.find((p) => p.id === c.recommendedKeepId) ?? c.photos[0];
      ks.add(fallback.id);
    }
    return ks;
  };

  const toggleKeepPhoto = (c: DuplicateCluster, photoId: number) => {
    hapticTap();
    const current = getKeepSet(c);
    setPhotoKeepOverrides((prev) => {
      const next = { ...prev };
      if (current.has(photoId)) {
        if (current.size > 1) {
          next[photoId] = false;
        } else if (c.photos.length === 2) {
          const other = c.photos.find((p) => p.id !== photoId);
          if (other) {
            next[photoId] = false;
            next[other.id] = true;
          }
        }
      } else {
        for (const p of c.photos) {
          if (next[p.id] === undefined) {
            next[p.id] = current.has(p.id);
          }
        }
        next[photoId] = true;
      }
      return next;
    });
  };

  const handleKeepAllCluster = (c: DuplicateCluster, isExact: boolean) => {
    hapticSuccess();
    const ids = c.photos.map((p) => p.id);
    if (onDismissGroup && !readOnly) {
      // Permanently records all pairs in SQLite ignored_duplicate_pairs and removes group in-place
      onDismissGroup(ids, isExact ? 'exact' : 'near');
    } else {
      setPhotoKeepOverrides((prev) => {
        const next = { ...prev };
        for (const p of c.photos) next[p.id] = true;
        return next;
      });
      setSkippedClusterIds((prev) => {
        const next = new Set(prev);
        next.add(c.clusterId);
        return next;
      });
    }
  };

  const rawActiveClusters = activeTab === 'exact' ? report.exactClusters : report.nearClusters;

  const sortedClusters = useMemo(() => {
    const list = [...rawActiveClusters];
    list.sort((a, b) => {
      if (sortMode === 'count_desc') {
        return b.photos.length - a.photos.length || b.maxHammingDistance - a.maxHammingDistance;
      }
      if (sortMode === 'size_desc') {
        const aBytes = clusterReclaimableBytes(a, getKeepSet(a));
        const bBytes = clusterReclaimableBytes(b, getKeepSet(b));
        return bBytes - aBytes || b.photos.length - a.photos.length;
      }
      if (sortMode === 'closest') {
        return a.maxHammingDistance - b.maxHammingDistance || b.photos.length - a.photos.length;
      }
      return clusterNewestStamp(b).localeCompare(clusterNewestStamp(a));
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawActiveClusters, sortMode, photoKeepOverrides]);

  const guidedClusters = useMemo(() => {
    const remaining = sortedClusters.filter((c) => !skippedClusterIds.has(c.clusterId));
    return remaining.length > 0 ? remaining : sortedClusters;
  }, [sortedClusters, skippedClusterIds]);

  useEffect(() => {
    if (guidedIndex >= guidedClusters.length) {
      setGuidedIndex(Math.max(0, guidedClusters.length - 1));
    }
  }, [guidedClusters.length, guidedIndex]);

  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
    setBulkConfirmOpen(false);
  }, [activeTab, sortMode]);

  // Sync fast-scroll thumb & auto-collapse controls tray when scrolling down on mobile
  useEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;
    let lastTop = el.scrollTop;
    const onScroll = () => {
      const st = el.scrollTop;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      setScrollTopPx(st);
      setCanFastScroll(browseMode !== 'guided' && maxScroll > 260);
      setScrollRatio(maxScroll > 0 ? Math.max(0, Math.min(1, st / maxScroll)) : 0);
      if (isMobile && st > lastTop + 28 && st > 80 && controlsOpen) {
        setControlsOpen(false);
      }
      lastTop = st;
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [browseMode, isMobile, controlsOpen, sortedClusters.length, visibleLimit]);

  const scrubToClientY = (clientY: number) => {
    const rail = fastRailRef.current;
    const scroller = listScrollRef.current;
    if (!rail || !scroller) return;
    const rect = rail.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = ratio * maxScroll;
    scroller.scrollTop = nextTop;
    setScrollRatio(ratio);
    setScrollTopPx(nextTop);
  };

  const { activeTabKeeps, activeTabExtras, activeTabBytes } = useMemo(() => {
    const keeps = new Set<number>();
    const extras = new Set<number>();
    let bytes = 0;
    for (const c of sortedClusters) {
      const ks = getKeepSet(c);
      for (const p of c.photos) {
        if (ks.has(p.id)) keeps.add(p.id);
        else extras.add(p.id);
      }
    }
    for (const id of keeps) extras.delete(id);
    for (const c of sortedClusters) {
      for (const p of c.photos) {
        if (extras.has(p.id)) bytes += p.sizeBytes;
      }
    }
    return {
      activeTabKeeps: Array.from(keeps),
      activeTabExtras: Array.from(extras),
      activeTabBytes: bytes,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedClusters, photoKeepOverrides]);

  const monthSections = useMemo(() => {
    const visible = sortedClusters.slice(0, visibleLimit);
    const map = new Map<string, DuplicateCluster[]>();
    for (const c of visible) {
      const key = clusterMonthKey(c);
      const arr = map.get(key) ?? [];
      arr.push(c);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [sortedClusters, visibleLimit]);

  const currentScrubLabel = useMemo(() => {
    const count = Math.min(visibleLimit, sortedClusters.length);
    if (count === 0) return '';
    const idx = Math.min(count - 1, Math.floor(scrollRatio * count));
    const c = sortedClusters[idx];
    const mo = c ? clusterMonthKey(c) : '';
    return `Group ${idx + 1}/${sortedClusters.length}${mo && mo !== 'Undated' ? ` · ${mo}` : ''}`;
  }, [scrollRatio, sortedClusters, visibleLimit]);

  const renderPhotoTile = (c: DuplicateCluster, p: PhotoRecord, ks: Set<number>, large = false) => {
    const isKeep = ks.has(p.id);
    const isVideo = isVideoPhoto(p);
    return (
      <div
        key={p.id}
        onClick={() => toggleKeepPhoto(c, p.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleKeepPhoto(c, p.id);
          }
        }}
        className={`cv-press group text-left rounded-xl overflow-hidden border-2 transition bg-cv-panel flex flex-col w-full min-w-0 cursor-pointer ${
          isKeep
            ? 'border-emerald-500 ring-2 ring-emerald-500/25'
            : 'border-rose-500/45 hover:border-amber-400/80 opacity-85 hover:opacity-100'
        }`}
      >
        <div className={`relative ${large ? 'aspect-square' : 'aspect-[4/3]'} bg-black/40 overflow-hidden w-full`}>
          {isVideo ? (
            <VideoPoster photo={p} compact />
          ) : (
            <img
              src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, useFastThumbnails, large ? 320 : 200)}
              alt={p.fileName}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.dataset.fallbackStage !== 'full') {
                  img.dataset.fallbackStage = 'full';
                  img.src = resolvePhotoFullUrl(vaultRoot, p, linkedFolders);
                  return;
                }
                if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
              }}
              loading="lazy"
              className="w-full h-full object-cover"
            />
          )}
          <span
            className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold shadow ${
              isMobile ? 'text-[10px]' : 'text-[10px]'
            } ${isKeep ? 'bg-emerald-600 text-white' : 'bg-rose-600/95 text-white'}`}
          >
            {isKeep ? <Check className="w-3 h-3" /> : <Trash2 className="w-3 h-3" />}
            {isKeep ? t('dedupe.keep') : t('dedupe.toTrash')}
          </span>
          {onInspectPhoto && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hapticTick();
                onInspectPhoto(p, c.photos);
              }}
              title="Inspect full-screen & zoom"
              aria-label="Inspect full-screen"
              className="absolute top-1.5 right-1.5 w-8 h-8 rounded-lg bg-black/70 active:bg-black border border-white/20 text-white inline-flex items-center justify-center shadow"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          {p.isBlurry && (
            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-600/95 text-white text-[9px] font-bold">
              BLUR
            </span>
          )}
        </div>
        <div className="p-2 space-y-0.5 min-w-0">
          <div className={`${isMobile ? 'text-[11px]' : 'text-[11px]'} font-medium text-cv-text truncate`} title={p.relPath}>
            {p.fileName}
          </div>
          <div className="flex items-center justify-between text-[10px] text-cv-muted font-mono gap-1">
            <span className="truncate">
              {p.width && p.height ? `${p.width}×${p.height}` : formatBytesCompact(p.sizeBytes)}
            </span>
            <span className="shrink-0">{formatBytesCompact(p.sizeBytes)}</span>
          </div>
          {!simpleMode && p.sharpness !== undefined && (
            <div className="text-[10px] text-cv-muted">
              Sharpness: <strong className="text-cv-text">{Math.round(p.sharpness)}</strong>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderClusterCard = (c: DuplicateCluster, isExact: boolean, isGuided = false) => {
    const ks = getKeepSet(c);
    const keepIds = c.photos.filter((p) => ks.has(p.id)).map((p) => p.id);
    const extras = c.photos.filter((p) => !ks.has(p.id)).map((p) => p.id);
    const reclaimBytes = clusterReclaimableBytes(c, ks);
    const kind: 'exact' | 'near' = isExact ? 'exact' : 'near';

    return (
      <div
        key={c.clusterId}
        className="p-3 rounded-2xl bg-cv-bg border border-cv-border space-y-2.5 overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                isExact
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                  : 'bg-sky-500/15 border border-sky-500/40 text-sky-400'
              }`}
            >
              {isExact ? 'EXACT' : `SIMILAR · ${sensitivityLabel(c.maxHammingDistance)}`}
            </span>
            <span className="text-xs text-cv-muted">
              <strong className="text-cv-text">{c.photos.length}</strong> ·{' '}
              <strong className="text-emerald-400">{keepIds.length} keep</strong> ·{' '}
              <strong className="text-rose-400">{extras.length} trash</strong>
              {reclaimBytes > 0 && ` (${formatBytesCompact(reclaimBytes)})`}
            </span>
          </div>
          {!isMobile && !simpleMode && (
            <button
              type="button"
              onClick={() => onCompareCluster(c.photos)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-sky-400 text-cv-text text-xs font-medium transition shrink-0"
            >
              <Columns2 className="w-3.5 h-3.5 text-sky-400" />
              Compare
            </button>
          )}
        </div>

        <div
          className={`grid gap-2 ${
            isGuided && c.photos.length === 2
              ? 'grid-cols-2'
              : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
          }`}
        >
          {c.photos.map((p) => renderPhotoTile(c, p, ks, isGuided && isMobile))}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => handleKeepAllCluster(c, isExact)}
            title="Keep every photo in this group and never show them as duplicates again"
            className="cv-press min-h-[44px] px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/20 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('dedupe.keepAll')} ({c.photos.length})</span>
          </button>

          <button
            type="button"
            disabled={readOnly || extras.length === 0}
            onClick={() => {
              hapticWarning();
              onMarkDuplicates(
                keepIds,
                extras,
                isExact ? 'exact duplicate group' : 'similar photo group',
                kind,
              );
            }}
            className="cv-press min-h-[44px] px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/50 text-rose-300 hover:bg-rose-500/25 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {extras.length === 0 ? t('dedupe.allKept') : `${t('act.trash')} ${extras.length}`}
            </span>
          </button>
        </div>

        {isMobile && !simpleMode && (
          <button
            type="button"
            onClick={() => onCompareCluster(c.photos)}
            className="cv-press w-full min-h-[42px] px-3 py-2 rounded-xl bg-cv-panel border border-cv-border text-cv-text text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <Columns2 className="w-4 h-4 text-sky-400" />
            {t('dedupe.compare')}
          </button>
        )}
      </div>
    );
  };

  const renderCompactRow = (c: DuplicateCluster, isExact: boolean) => {
    const ks = getKeepSet(c);
    const keepIds = c.photos.filter((p) => ks.has(p.id)).map((p) => p.id);
    const extras = c.photos.filter((p) => !ks.has(p.id)).map((p) => p.id);
    const expanded = expandedClusterIds.has(c.clusterId);
    const reclaimBytes = clusterReclaimableBytes(c, ks);
    const kind: 'exact' | 'near' = isExact ? 'exact' : 'near';

    if (expanded) {
      return (
        <div key={c.clusterId} className="space-y-1.5">
          <button
            type="button"
            onClick={() =>
              setExpandedClusterIds((prev) => {
                const next = new Set(prev);
                next.delete(c.clusterId);
                return next;
              })
            }
            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-cv-elevated text-xs text-cv-muted flex items-center justify-between"
          >
            <span>Collapse group ({c.photos.length} photos)</span>
            <ChevronDown className="w-4 h-4 rotate-180" />
          </button>
          {renderClusterCard(c, isExact, false)}
        </div>
      );
    }

    return (
      <div
        key={c.clusterId}
        className="p-2.5 rounded-xl bg-cv-bg border border-cv-border flex items-center gap-2.5 min-w-0"
      >
        <button
          type="button"
          onClick={() =>
            setExpandedClusterIds((prev) => {
              const next = new Set(prev);
              next.add(c.clusterId);
              return next;
            })
          }
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[48px]"
        >
          <div className="flex items-center -space-x-2.5 shrink-0">
            {c.photos.slice(0, 3).map((p) => (
              <img
                key={p.id}
                src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, useFastThumbnails, 96)}
                alt=""
                loading="lazy"
                onError={(e) => {
                  if (e.currentTarget.src !== ASSETS.placeholderFallback) handleImgFallback(e);
                }}
                className={`w-11 h-11 rounded-lg object-cover border-2 bg-black/40 ${
                  ks.has(p.id) ? 'border-emerald-500 z-10' : 'border-cv-bg'
                }`}
              />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-cv-text truncate">
              {c.photos.length} {isExact ? 'exact copies' : 'similar shots'}
            </div>
            <div className="text-[11px] text-cv-muted truncate">
              <span className="text-emerald-400 font-medium">{keepIds.length} keep</span> ·{' '}
              <span className="text-rose-400 font-medium">{extras.length} trash</span>
              {reclaimBytes > 0 ? ` · ${formatBytesCompact(reclaimBytes)}` : ''}
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-cv-muted shrink-0" />
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={() => handleKeepAllCluster(c, isExact)}
          title="Keep all & remove from Duplicates permanently"
          className="cv-press min-h-[42px] px-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/40 text-emerald-300 text-xs font-semibold shrink-0 disabled:opacity-40"
        >
          Keep
        </button>
        <button
          type="button"
          disabled={readOnly || extras.length === 0}
          onClick={() => {
            hapticWarning();
            onMarkDuplicates(
              keepIds,
              extras,
              isExact ? 'exact duplicate group' : 'similar photo group',
              kind,
            );
          }}
          className="cv-press min-h-[42px] px-2.5 rounded-xl bg-rose-500/15 border border-rose-500/45 text-rose-300 text-xs font-semibold shrink-0 disabled:opacity-40"
        >
          Trash {extras.length}
        </button>
      </div>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/65 cv-backdrop-fade flex items-center justify-center ${
        isMobile ? 'p-0' : 'p-4'
      }`}
      onClick={onClose}
    >
      <div
        className={`w-full bg-cv-panel border-cv-border overflow-hidden cv-surface-sheen flex flex-col relative ${
          isMobile
            ? 'h-full max-h-full rounded-none border-0'
            : 'max-w-4xl border rounded-2xl max-h-[92vh] cv-float-studio-in'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim 1-Row Top Bar (reclaims ~85% of phone screen for actual photos!) */}
        <div className={`${isMobile ? 'cv-pt-safe px-2.5 py-2' : 'px-4 py-3'} border-b border-cv-border flex items-center justify-between gap-2 bg-cv-rail shrink-0`}>
          {isMobile ? (
            <>
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="cv-press min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl bg-cv-bg border border-cv-border text-cv-text shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              {/* Compact Exact | Similar pill tabs right in the top bar */}
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-cv-bg border border-cv-border">
                <button
                  type="button"
                  onClick={() => {
                    hapticTick();
                    setActiveTab('exact');
                  }}
                  className={`min-h-[34px] px-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition ${
                    activeTab === 'exact'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-cv-muted'
                  }`}
                >
                  <span className="truncate">{t('dedupe.exact')}</span>
                  <span className="font-mono text-[10px] opacity-85">{report.exactClusters.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTick();
                    setActiveTab('similar');
                  }}
                  className={`min-h-[34px] px-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition ${
                    activeTab === 'similar'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-cv-muted'
                  }`}
                >
                  <span className="truncate">{t('dedupe.similar')}</span>
                  <span className="font-mono text-[10px] opacity-85">{report.nearClusters.length}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  hapticTick();
                  setControlsOpen((v) => !v);
                }}
                aria-label="View and sort options"
                className={`cv-press min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border transition shrink-0 ${
                  controlsOpen
                    ? 'bg-cv-accent border-cv-accent text-white'
                    : 'bg-cv-bg border-cv-border text-cv-text'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowHelp((v) => !v)}
                aria-label="How this works"
                className={`cv-press min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border transition shrink-0 ${
                  showHelp
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-cv-bg border-cv-border text-cv-muted'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <GifAsset
                  src={ASSETS.dedupeSweep}
                  alt="Deduplication sweep"
                  className="w-10 h-10 rounded-lg object-cover border border-cv-border shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-cv-text flex items-center gap-1.5 truncate">
                    <span>Duplicates &amp; Similar</span>
                    {!simpleMode && <SharpnessHelpTrigger align="left" />}
                  </h2>
                  <p className="text-[11px] text-cv-muted truncate">
                    Tap photos to toggle <strong className="text-emerald-400">KEEP</strong> vs.{' '}
                    <strong className="text-rose-400">TO TRASH</strong>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHelp((v) => !v)}
                  title="How Duplicates & Similar works"
                  className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border transition ${
                    showHelp
                      ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                      : 'bg-cv-elevated border-cv-border text-cv-muted hover:text-cv-text'
                  }`}
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  title="Close Duplicates & Similar"
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-cv-elevated border border-cv-border text-cv-text hover:bg-cv-bg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Collapsible Plain-English Flow Explanation */}
        {showHelp && (
          <div className="px-4 py-2.5 border-b border-cv-border bg-sky-500/10 text-xs text-cv-text space-y-1.5 shrink-0">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-sky-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                {t('dedupe.helpTitle')}
              </div>
              <button
                type="button"
                onClick={dismissHelp}
                className="px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border text-[11px] font-semibold text-cv-text shrink-0"
              >
                {t('act.gotIt')}
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] text-cv-muted leading-relaxed">
              <li>{t('dedupe.helpStep1')}</li>
              <li>{t('dedupe.helpStep2')}</li>
              <li>{t('dedupe.helpStep3')}</li>
            </ol>
          </div>
        )}

        {/* Collapsible Controls Tray (Always open on Desktop; toggled via ⚙ on Mobile so photos get full screen!) */}
        {(!isMobile || controlsOpen) && (
          <div className="px-3.5 py-2.5 border-b border-cv-border bg-cv-bg/70 space-y-2 shrink-0">
            {/* Desktop Exact/Similar Tabs */}
            {!isMobile && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-cv-panel border border-cv-border">
                <button
                  type="button"
                  onClick={() => setActiveTab('exact')}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    activeTab === 'exact'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
                  }`}
                >
                  <Copy className="w-4 h-4 shrink-0" />
                  <span>Exact Duplicates</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
                    {report.exactClusters.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('similar')}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    activeTab === 'similar'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
                  }`}
                >
                  <Images className="w-4 h-4 shrink-0" />
                  <span>Similar Shots</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
                    {report.nearClusters.length}
                  </span>
                </button>
              </div>
            )}

            {/* View Mode + Sort */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-cv-panel border border-cv-border">
                {(
                  [
                    { id: 'guided', label: t('dedupe.guided'), icon: Layers },
                    { id: 'compact', label: t('dedupe.compact'), icon: List },
                    { id: 'cards', label: t('dedupe.cards'), icon: LayoutGrid },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = browseMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        hapticTick();
                        setBrowseMode(m.id);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition ${
                        active ? 'bg-cv-accent text-white shadow-sm' : 'text-cv-muted hover:text-cv-text'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <select
                aria-label="Sort groups"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="min-h-[36px] px-2.5 rounded-xl bg-cv-panel border border-cv-border text-xs text-cv-text font-medium"
              >
                <option value="count_desc">{t('dedupe.sortLargest')}</option>
                <option value="size_desc">{t('dedupe.sortSpace')}</option>
                <option value="newest">{t('dedupe.sortNewest')}</option>
                <option value="closest">{t('dedupe.sortClosest')}</option>
              </select>
            </div>

            {/* Sensitivity presets on Similar tab */}
            {activeTab === 'similar' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-cv-muted shrink-0">Match:</span>
                <div className="grid grid-cols-3 gap-1.5 flex-1 min-w-[180px]">
                  {(
                    [
                      { label: 'Strict', val: 4 },
                      { label: 'Burst', val: 8 },
                      { label: 'Loose', val: 12 },
                    ] as const
                  ).map((preset) => {
                    const active = sensitivityLabel(threshold) === preset.label;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          hapticTick();
                          onThresholdChange(preset.val);
                        }}
                        className={`min-h-[34px] px-2 rounded-lg border text-xs font-semibold transition ${
                          active
                            ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                            : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bulk Clean bar inside Controls Tray */}
            {activeTabExtras.length > 0 && (
              <div className="pt-1 border-t border-cv-border/60 space-y-2">
                {activeTab === 'exact' ? (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onMarkDuplicates(activeTabKeeps, activeTabExtras, 'exact duplicates', 'exact')
                    }
                    className="cv-press w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                    Move {activeTabExtras.length} Exact Copies ({formatBytesCompact(activeTabBytes)}) to Trash
                  </button>
                ) : !bulkConfirmOpen ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-cv-muted truncate">
                      <strong className="text-cv-text">{sortedClusters.length}</strong> groups ·{' '}
                      <strong className="text-rose-400">{activeTabExtras.length}</strong> extra ({formatBytesCompact(activeTabBytes)})
                    </span>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setBulkConfirmOpen(true)}
                      className="min-h-[36px] px-3 rounded-xl bg-amber-500/15 border border-amber-500/45 text-amber-300 text-xs font-semibold shrink-0 disabled:opacity-40"
                    >
                      Bulk Move All…
                    </button>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2 text-xs">
                    <p className="text-cv-text">
                      Move all <strong>{activeTabExtras.length}</strong> unselected similar shots to <strong>Trash</strong>? Your{' '}
                      <strong>{activeTabKeeps.length}</strong> green KEEP photos stay untouched.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkConfirmOpen(false)}
                        className="min-h-[40px] rounded-xl bg-cv-panel border border-cv-border text-cv-text font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => {
                          setBulkConfirmOpen(false);
                          onMarkDuplicates(activeTabKeeps, activeTabExtras, 'similar shots', 'near');
                        }}
                        className="min-h-[40px] rounded-xl bg-amber-500 text-black font-bold"
                      >
                        Confirm ({activeTabExtras.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Content Area */}
        <div
          ref={listScrollRef}
          className={`overflow-y-auto space-y-3 text-xs flex-1 min-h-0 cv-pb-safe ${
            isMobile ? 'p-3 pr-7 cv-no-scrollbar' : 'p-4'
          }`}
        >
          {/* Floating Back-to-Top pill inside Cards/Compact on mobile */}
          {isMobile && browseMode !== 'guided' && scrollTopPx > 320 && (
            <div className="sticky top-1 z-20 flex justify-end pointer-events-none">
              <button
                type="button"
                onClick={() => {
                  if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
                }}
                className="pointer-events-auto min-h-[36px] px-3 py-1 rounded-full bg-cv-panel/95 backdrop-blur-md border border-cv-border shadow-md text-xs font-semibold text-cv-accent inline-flex items-center gap-1"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                Top
              </button>
            </div>
          )}

          {sortedClusters.length === 0 ? (
            <div className="p-8 text-center text-cv-muted space-y-2">
              <Sparkles className="w-8 h-8 mx-auto text-emerald-400" />
              <div className="text-sm font-semibold text-cv-text">
                {activeTab === 'exact' ? 'No exact duplicates found!' : 'No similar shots found!'}
              </div>
              <p className="text-xs max-w-md mx-auto">
                {activeTab === 'exact'
                  ? report.nearClusters.length > 0
                    ? `All active photos are unique files. Switch to Similar (${report.nearClusters.length} groups) above.`
                    : 'Every active photo in your library is unique.'
                  : `No visually similar photos found at ${sensitivityLabel(threshold)} sensitivity.`}
              </p>
            </div>
          ) : browseMode === 'guided' ? (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-cv-text">
                    Group {guidedIndex + 1} of {guidedClusters.length}
                  </span>
                  {skippedClusterIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSkippedClusterIds(new Set())}
                      className="text-[11px] text-sky-400 font-medium"
                    >
                      Reset {skippedClusterIds.size} skipped
                    </button>
                  )}
                </div>
                <div className="w-full h-1.5 rounded-full bg-cv-elevated overflow-hidden">
                  <div
                    className="h-full bg-cv-accent transition-all"
                    style={{
                      width: `${Math.round(((guidedIndex + 1) / Math.max(1, guidedClusters.length)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {guidedClusters[guidedIndex] && (
                <div
                  key={guidedClusters[guidedIndex].clusterId}
                  className="cv-guided-in"
                  onTouchStart={(e) => {
                    if (e.touches.length === 1) {
                      guidedSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                    }
                  }}
                  onTouchEnd={(e) => {
                    const start = guidedSwipeRef.current;
                    guidedSwipeRef.current = null;
                    if (!start || e.changedTouches.length !== 1) return;
                    const dx = e.changedTouches[0].clientX - start.x;
                    const dy = e.changedTouches[0].clientY - start.y;
                    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                      if (dx < 0 && guidedIndex < guidedClusters.length - 1) {
                        hapticTick();
                        setGuidedIndex((i) => Math.min(guidedClusters.length - 1, i + 1));
                      } else if (dx > 0 && guidedIndex > 0) {
                        hapticTick();
                        setGuidedIndex((i) => Math.max(0, i - 1));
                      }
                    }
                  }}
                >
                  {renderClusterCard(guidedClusters[guidedIndex], activeTab === 'exact', true)}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={guidedIndex === 0}
                  onClick={() => {
                    hapticTick();
                    setGuidedIndex((i) => Math.max(0, i - 1));
                  }}
                  className="cv-press min-h-[46px] rounded-xl bg-cv-elevated border border-cv-border text-cv-text font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-35"
                >
                  <ChevronLeft className="w-4 h-4" />
                  {t('dedupe.prev')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTick();
                    const cur = guidedClusters[guidedIndex];
                    if (cur) {
                      setSkippedClusterIds((prev) => {
                        const next = new Set(prev);
                        next.add(cur.clusterId);
                        return next;
                      });
                    }
                  }}
                  className="cv-press min-h-[46px] rounded-xl bg-cv-elevated border border-cv-border text-cv-muted font-semibold inline-flex items-center justify-center gap-1"
                >
                  <SkipForward className="w-4 h-4" />
                  {t('dedupe.skip')}
                </button>
                <button
                  type="button"
                  disabled={guidedIndex >= guidedClusters.length - 1}
                  onClick={() => {
                    hapticTick();
                    setGuidedIndex((i) => Math.min(guidedClusters.length - 1, i + 1));
                  }}
                  className="cv-press min-h-[46px] rounded-xl bg-cv-elevated border border-cv-border text-cv-text font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-35"
                >
                  {t('dedupe.next')}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : browseMode === 'compact' ? (
            <div className="space-y-3">
              {monthSections.map(([month, clusters]) => {
                const isCollapsed = collapsedMonths.has(month);
                return (
                  <div key={month} className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedMonths((prev) => {
                          const next = new Set(prev);
                          if (next.has(month)) next.delete(month);
                          else next.add(month);
                          return next;
                        })
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-cv-rail border border-cv-border flex items-center justify-between text-xs font-bold text-cv-text"
                    >
                      <span>
                        {month} · {clusters.length} group{clusters.length === 1 ? '' : 's'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-cv-muted transition-transform ${
                          isCollapsed ? '-rotate-90' : ''
                        }`}
                      />
                    </button>
                    {!isCollapsed && (
                      <div className="space-y-2">
                        {clusters.map((c) => renderCompactRow(c, activeTab === 'exact'))}
                      </div>
                    )}
                  </div>
                );
              })}
              {sortedClusters.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
                  className="w-full min-h-[46px] rounded-xl bg-cv-elevated border border-cv-border text-cv-text font-semibold text-xs"
                >
                  Load {Math.min(PAGE_STEP, sortedClusters.length - visibleLimit)} more groups (
                  {sortedClusters.length - visibleLimit} remaining)
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {sortedClusters
                .slice(0, visibleLimit)
                .map((c) => renderClusterCard(c, activeTab === 'exact', false))}
              {sortedClusters.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
                  className="w-full min-h-[46px] rounded-xl bg-cv-elevated border border-cv-border text-cv-text font-semibold text-xs"
                >
                  Load {Math.min(PAGE_STEP, sortedClusters.length - visibleLimit)} more groups (
                  {sortedClusters.length - visibleLimit} remaining)
                </button>
              )}
            </div>
          )}
        </div>

        {/* Android Draggable Fast-Scroll Handle inside Duplicates Cards & Compact views */}
        {isMobile && canFastScroll && browseMode !== 'guided' && (
          <div
            ref={fastRailRef}
            className="absolute right-0 top-16 bottom-6 w-10 z-30 pointer-events-none"
          >
            <div
              style={{ top: `calc(${scrollRatio * 100}% - 22px)` }}
              onTouchStart={(e) => {
                e.stopPropagation();
                setIsScrubbing(true);
                if (e.touches[0]) scrubToClientY(e.touches[0].clientY);
              }}
              onTouchMove={(e) => {
                e.stopPropagation();
                if (e.touches[0]) scrubToClientY(e.touches[0].clientY);
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                setIsScrubbing(false);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setIsScrubbing(true);
                scrubToClientY(e.clientY);
              }}
              onPointerMove={(e) => {
                if (!isScrubbing) return;
                e.stopPropagation();
                scrubToClientY(e.clientY);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                setIsScrubbing(false);
              }}
              aria-label="Fast scroll duplicate groups"
              className={`pointer-events-auto touch-none absolute right-0 w-9 h-11 rounded-l-2xl border shadow-lg flex items-center justify-center transition-colors ${
                isScrubbing
                  ? 'bg-cv-accent border-cv-accent text-white scale-105'
                  : 'bg-cv-panel/95 border-cv-border text-cv-accent'
              }`}
            >
              <ArrowUpDown className="w-4 h-4" />
              {isScrubbing && currentScrubLabel && (
                <div className="absolute right-11 top-1/2 -translate-y-1/2 px-3.5 py-2 rounded-2xl bg-cv-accent text-white text-xs font-bold shadow-xl whitespace-nowrap pointer-events-none">
                  {currentScrubLabel}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
