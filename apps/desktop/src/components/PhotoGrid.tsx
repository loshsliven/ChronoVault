import type { GridGroupMode, LinkedFolder, PhotoFlag, PhotoRecord, TagInfo } from '@chronovault/contracts';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Flag,
  FolderOpen,
  GripVertical,
  Heart,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { isVideoPhoto, resolvePhotoFullUrl, resolvePhotoThumbUrl } from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { GifAsset } from './GifAsset';
import { TagInput } from './TagInput';
import { VideoPoster } from './VideoPoster';
import { CvSelect } from './ui/StudioControls';
import {
  flagDisplay,
  formatFolderDisplayPath,
  getColorBorderClass,
  getColorHex,
} from '../utils/curationMeta';
import { formatBytesCompact } from './DashboardView';
import { hapticSuccess, hapticTap, hapticTick } from '../utils/haptics';
import { useI18n } from '../utils/i18n';

export interface AnimFeedbackItem {
  kind: 'pick' | 'reject' | 'tag' | 'rate' | 'color';
  label: string;
  ts: number;
}

interface PhotoGridProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photos: PhotoRecord[];
  allTags: TagInfo[];
  totalVaultPhotos: number;
  totalMatches?: number;
  onLoadMore?: () => void;
  thumbSize: number;
  onThumbSizeChange: (next: number) => void;
  selectedIds: Set<number>;
  readOnly: boolean;
  groupMode: GridGroupMode;
  onGroupModeChange: (mode: GridGroupMode) => void;
  favoritesSpotlight: boolean;
  onToggleFavoritesSpotlight: () => void;
  tagOrder: string[];
  recentTags?: string[];
  enableAnimations: boolean;
  animFeedback: Record<number, AnimFeedbackItem>;
  activePhotoId?: number | null;
  scrollResetKey?: string;
  isMobile?: boolean;
  simpleMode?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  onColCountChange?: (cols: number) => void;
  activeFolderPath?: string | null;
  onNavigateFolder?: (path: string | null) => void;
  bannerSlot?: React.ReactNode;
  onStartPhotoDrag: (photoIds: number[]) => void;
  onEndPhotoDrag: () => void;
  onSelect: (id: number, mode: 'single' | 'toggle' | 'range', orderedIds: number[]) => void;
  onSelectBatch: (ids: number[]) => void;
  onTagBatch: (ids: number[], tag: string) => void;
  onFocusDateGroup?: (dateKey: string) => void;
  onOpenLoupe: (id: number, dateScope?: { key: string; label: string; ids: number[] }) => void;
  onOpenInExplorer: (relPath: string) => void;
  onCurate: (id: number, patch: { flag?: PhotoFlag; rating?: number }) => void;
  onPhotoContextMenu: (e: React.MouseEvent, photoId: number) => void;
  onCanvasContextMenu: (e: React.MouseEvent) => void;
  onClearFilters: () => void;
  onOpenAddPhotos: () => void;
  showSizeBadge?: boolean;
  onStartMonthClean?: (monthKey: string) => void;
}

interface EventGroup {
  key: string;
  label: string;
  items: PhotoRecord[];
}

interface MarqueeState {
  startContentX: number;
  startContentY: number;
  curClientX: number;
  curClientY: number;
  additive: boolean;
  startedOnCard: boolean;
  baseSelected: Set<number>;
}

function formatEventDate(raw?: string): { key: string; label: string } {
  if (!raw || raw.length < 10) return { key: 'undated', label: 'Undated Media' };
  const key = raw.slice(0, 10);
  const dt = new Date(`${key}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return { key, label: key };
  const label = dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return { key, label };
}

function formatMonthGroup(raw?: string): { key: string; label: string } {
  if (!raw || raw.length < 7) return { key: 'undated', label: 'Undated Media' };
  const key = raw.slice(0, 7);
  const dt = new Date(`${key}-15T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return { key, label: key };
  return {
    key,
    label: dt.toLocaleDateString(undefined, { year: 'numeric', month: 'long', timeZone: 'UTC' }),
  };
}

function formatYearGroup(raw?: string): { key: string; label: string } {
  if (!raw || raw.length < 4) return { key: 'undated', label: 'Undated Media' };
  const key = raw.slice(0, 4);
  return { key, label: key };
}

function mediaTypeLabel(cat: PhotoRecord['autoCategory']): string {
  switch (cat) {
    case 'photo': return 'Camera Photos';
    case 'video': return 'Videos';
    case 'screenshot': return 'Screenshots';
    case 'messaging': return 'Messaging / Chat';
    case 'document': return 'Documents & Scans';
    default: return 'Media';
  }
}

function folderLabelOf(relPath: string, linkedFolders: LinkedFolder[]): string {
  const display = formatFolderDisplayPath(relPath, linkedFolders);
  const idx = display.lastIndexOf('/');
  return idx > 0 ? display.slice(0, idx) : display || '/ (root)';
}

function colorGroupLabel(c: PhotoRecord['colorLabel']): string {
  if (c === 'none') return 'No Color Label';
  return c.charAt(0).toUpperCase() + c.slice(1);
}

type VirtualEntry =
  | { kind: 'header'; groupKey: string; label: string; count: number; ids: number[]; isFavSpotlight?: boolean }
  | { kind: 'row'; groupKey: string; groupLabel: string; items: PhotoRecord[]; startSeq: number };

function categoryChip(cat: PhotoRecord['autoCategory']): { label: string; cls: string } | null {
  if (cat === 'video') return { label: '▶ VIDEO', cls: 'bg-cyan-600/90 text-white' };
  if (cat === 'screenshot') return { label: 'SCREEN', cls: 'bg-indigo-500/85 text-white' };
  if (cat === 'messaging') return { label: 'CHAT', cls: 'bg-purple-500/85 text-white' };
  if (cat === 'document') return { label: 'DOC', cls: 'bg-amber-500/90 text-black' };
  return null;
}

const MemoCardSlot = memo(function MemoCardSlot({
  children,
}: {
  sig: string;
  children: React.ReactNode;
}) {
  return <>{children}</>;
}, (prev, next) => prev.sig === next.sig);

// Persist grid scroll offset across Loupe/Compare mounts (so Android Back never jumps to top)
const savedGridScrollByKey = new Map<string, number>();

export function PhotoGrid({
  vaultRoot,
  linkedFolders,
  photos,
  allTags,
  totalVaultPhotos,
  totalMatches,
  onLoadMore,
  thumbSize,
  onThumbSizeChange,
  selectedIds,
  readOnly,
  groupMode,
  onGroupModeChange,
  favoritesSpotlight,
  onToggleFavoritesSpotlight,
  tagOrder,
  recentTags = [],
  enableAnimations,
  animFeedback,
  activePhotoId,
  scrollResetKey,
  isMobile = false,
  simpleMode = false,
  onRefresh,
  refreshing = false,
  onColCountChange,
  activeFolderPath,
  onNavigateFolder,
  bannerSlot,
  onStartPhotoDrag,
  onEndPhotoDrag,
  onSelect,
  onSelectBatch,
  onTagBatch,
  onFocusDateGroup,
  onOpenLoupe,
  onOpenInExplorer,
  onCurate,
  onPhotoContextMenu,
  onCanvasContextMenu,
  onClearFilters,
  onOpenAddPhotos,
  showSizeBadge = false,
  onStartMonthClean,
}: PhotoGridProps) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridWrapRef = useRef<HTMLDivElement>(null);
  const marqueeBoxRef = useRef<HTMLDivElement>(null);
  const marqueeCountRef = useRef<HTMLSpanElement>(null);
  const marqueeRef = useRef<MarqueeState | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastHitKeyRef = useRef<string>('');
  const [containerWidth, setContainerWidth] = useState(800);
  const [liveScale, setLiveScale] = useState(thumbSize);
  const scaleCommitTimerRef = useRef<number | null>(null);
  const [taggingGroupKey, setTaggingGroupKey] = useState<string | null>(null);
  const [groupTagFilter, setGroupTagFilter] = useState('');
  const [jumpSheetOpen, setJumpSheetOpen] = useState(false);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [scrollTopPx, setScrollTopPx] = useState(0);
  const [canFastScroll, setCanFastScroll] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [currentScrollLabel, setCurrentScrollLabel] = useState('');
  const fastScrollRailRef = useRef<HTMLDivElement>(null);
  const lastScrubLabelRef = useRef('');
  const [mobileCols, setMobileCols] = useState<2 | 3 | 4>(() => {
    try {
      const saved = Number(localStorage.getItem('chronovault.mobileCols.v1'));
      if (saved === 2 || saved === 3 || saved === 4) return saved;
    } catch {
      // ignore
    }
    return 3;
  });
  const gridPinchRef = useRef<{ dist: number } | null>(null);
  const dragSelectActiveRef = useRef(false);
  const dragSelectSeenRef = useRef<Set<number>>(new Set());
  const pullStartYRef = useRef<number | null>(null);
  const [pullDist, setPullDist] = useState(0);
  const pullTriggeredRef = useRef(false);
  const jumpSheetDragYRef = useRef<number | null>(null);
  const jumpSheetRef = useRef<HTMLDivElement>(null);
  const dragMovedRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const onSelectBatchRef = useRef(onSelectBatch);
  onSelectBatchRef.current = onSelectBatch;

  useEffect(() => {
    setLiveScale(thumbSize);
  }, [thumbSize]);

  const scheduleScaleCommit = (next: number) => {
    const clamped = Math.max(64, Math.min(320, Math.round(next)));
    setLiveScale(clamped);
    if (scaleCommitTimerRef.current !== null) {
      window.clearTimeout(scaleCommitTimerRef.current);
    }
    scaleCommitTimerRef.current = window.setTimeout(() => {
      scaleCommitTimerRef.current = null;
      onThumbSizeChange(clamped);
    }, 140);
  };

  const commitScaleImmediate = (next: number) => {
    const clamped = Math.max(64, Math.min(320, Math.round(next)));
    if (scaleCommitTimerRef.current !== null) {
      window.clearTimeout(scaleCommitTimerRef.current);
      scaleCommitTimerRef.current = null;
    }
    setLiveScale(clamped);
    onThumbSizeChange(clamped);
  };

  useEffect(() => {
    return () => {
      if (scaleCommitTimerRef.current !== null) {
        window.clearTimeout(scaleCommitTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.max(240, entry.contentRect.width - 40));
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const isAndroidSimple = isMobile && simpleMode;
  const isWall = groupMode === 'wall' || isAndroidSimple;
  const isMicro = !isWall && liveScale < 100;
  const isCompact = !isWall && !isMicro && liveScale < 145;
  const gap = isAndroidSimple ? 4 : isWall || isMicro ? 6 : isCompact ? 8 : 12;
  const colCount = isAndroidSimple
    ? mobileCols
    : Math.max(1, Math.floor((containerWidth + gap) / (liveScale + gap)));
  const cardWidth = Math.floor((containerWidth - gap * (colCount - 1)) / colCount);
  const footerHeight = isWall || isMicro ? 0 : isCompact ? 42 : 66;
  const imgHeight = isAndroidSimple
    ? cardWidth
    : isWall
      ? Math.round(cardWidth * 0.78)
      : isMicro
        ? Math.round(cardWidth * 0.86)
        : Math.round(cardWidth * 0.72);
  const cardHeight = imgHeight + footerHeight;
  const orderedIds = useMemo(() => photos.map((p) => p.id), [photos]);

  useEffect(() => {
    onColCountChange?.(colCount);
  }, [colCount, onColCountChange]);

  const displayItems = photos;

  const sortedGroupTags = useMemo(() => {
    const recentRank = new Map<string, number>();
    recentTags.forEach((name, idx) => recentRank.set(name.toLowerCase(), idx));
    const q = groupTagFilter.trim().toLowerCase();
    return [...allTags]
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const ra = recentRank.get(a.name.toLowerCase()) ?? 9999;
        const rb = recentRank.get(b.name.toLowerCase()) ?? 9999;
        if (ra !== rb) return ra - rb;
        return b.count - a.count || a.name.localeCompare(b.name);
      });
  }, [allTags, recentTags, groupTagFilter]);

  const groups = useMemo<EventGroup[]>(() => {
    if (groupMode === 'flat' || groupMode === 'wall') return [];
    const prefLower = tagOrder.map((t) => t.toLowerCase());
    const map = new Map<string, EventGroup>();
    const pushTo = (key: string, label: string, photo: PhotoRecord) => {
      const existing = map.get(key);
      if (existing) existing.items.push(photo);
      else map.set(key, { key, label, items: [photo] });
    };

    for (const p of displayItems) {
      if (groupMode === 'day') {
        const { key, label } = formatEventDate(p.takenAt);
        pushTo(key, label, p);
      } else if (groupMode === 'month') {
        const { key, label } = formatMonthGroup(p.takenAt);
        pushTo(key, label, p);
      } else if (groupMode === 'year') {
        const { key, label } = formatYearGroup(p.takenAt);
        pushTo(key, label, p);
      } else if (groupMode === 'tag') {
        const matchedPref = prefLower.find((pref) =>
          p.tags.some((t) => t.toLowerCase() === pref),
        );
        if (matchedPref) {
          const origName = p.tags.find((t) => t.toLowerCase() === matchedPref) ?? matchedPref;
          pushTo(`tag:${matchedPref}`, origName, p);
        } else if (p.tags.length > 0) {
          const first = p.tags[0];
          pushTo(`tag:${first.toLowerCase()}`, first, p);
        } else {
          pushTo('tag:__untagged', 'Untagged', p);
        }
      } else if (groupMode === 'type') {
        pushTo(`type:${p.autoCategory}`, mediaTypeLabel(p.autoCategory), p);
      } else if (groupMode === 'folder') {
        const f = folderLabelOf(p.relPath, linkedFolders);
        pushTo(`folder:${f}`, f, p);
      } else if (groupMode === 'color') {
        pushTo(`color:${p.colorLabel}`, colorGroupLabel(p.colorLabel), p);
      }
    }

    const list = Array.from(map.values());
    if (groupMode === 'tag' && prefLower.length > 0) {
      list.sort((a, b) => {
        const ia = prefLower.indexOf(a.key.slice(4));
        const ib = prefLower.indexOf(b.key.slice(4));
        if (ia >= 0 && ib >= 0) return ia - ib;
        if (ia >= 0) return -1;
        if (ib >= 0) return 1;
        if (a.key === 'tag:__untagged') return 1;
        if (b.key === 'tag:__untagged') return -1;
        return b.items.length - a.items.length || a.label.localeCompare(b.label);
      });
    }
    return list;
  }, [displayItems, groupMode, tagOrder, linkedFolders]);

  // Unified virtualized rows across ALL modes (flat, wall, day, month, year, tag, type, folder, color + Favorites Spotlight)
  const { virtualEntries, groupIdsByKey, entryTops, photoRowIndexMap } = useMemo<{
    virtualEntries: VirtualEntry[];
    groupIdsByKey: Map<string, number[]>;
    entryTops: number[];
    photoRowIndexMap: Map<number, number>;
  }>(() => {
    const out: VirtualEntry[] = [];
    const idMap = new Map<string, number[]>();
    const tops: number[] = [];
    const rowMap = new Map<number, number>();
    let seq = 1;
    let y = 0;

    const pushHeader = (entry: Extract<VirtualEntry, { kind: 'header' }>) => {
      tops.push(y);
      out.push(entry);
      y += 46;
    };

    const pushItemRows = (items: PhotoRecord[], groupKey: string, groupLabel: string) => {
      for (let i = 0; i < items.length; i += colCount) {
        const slice = items.slice(i, i + colCount);
        const rowIdx = out.length;
        tops.push(y);
        for (const p of slice) {
          rowMap.set(p.id, rowIdx);
        }
        out.push({
          kind: 'row',
          groupKey,
          groupLabel,
          items: slice,
          startSeq: seq,
        });
        seq += slice.length;
        y += cardHeight + gap;
      }
    };

    const favs = favoritesSpotlight ? displayItems.filter((p) => p.rating > 0) : [];
    const rest = favoritesSpotlight ? displayItems.filter((p) => p.rating === 0) : displayItems;

    if (favoritesSpotlight && favs.length > 0) {
      const fids = favs.map((p) => p.id);
      idMap.set('__fav_spotlight', fids);
      pushHeader({
        kind: 'header',
        groupKey: '__fav_spotlight',
        label: 'Favorites Spotlight',
        count: favs.length,
        ids: fids,
        isFavSpotlight: true,
      });
      pushItemRows(favs, '__fav_spotlight', 'Favorites');
    }

    if (groupMode === 'flat' || groupMode === 'wall') {
      pushItemRows(rest, '', '');
      return { virtualEntries: out, groupIdsByKey: idMap, entryTops: tops, photoRowIndexMap: rowMap };
    }

    const favSet = favoritesSpotlight ? new Set(favs.map((p) => p.id)) : null;
    for (const grp of groups) {
      const grpItems = favSet ? grp.items.filter((p) => !favSet.has(p.id)) : grp.items;
      if (grpItems.length === 0) continue;
      const gids = grpItems.map((p) => p.id);
      idMap.set(grp.key, gids);
      pushHeader({
        kind: 'header',
        groupKey: grp.key,
        label: grp.label,
        count: grpItems.length,
        ids: gids,
      });
      pushItemRows(grpItems, grp.key, grp.label);
    }
    return { virtualEntries: out, groupIdsByKey: idMap, entryTops: tops, photoRowIndexMap: rowMap };
  }, [displayItems, groupMode, groups, favoritesSpotlight, colCount, cardHeight, gap]);

  const rowVirtualizer = useVirtualizer({
    count: virtualEntries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (idx) => (virtualEntries[idx]?.kind === 'header' ? 46 : cardHeight + gap),
    overscan: isMobile ? 3 : 1,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [cardHeight, colCount, groupMode, favoritesSpotlight, rowVirtualizer]);

  // Header list for mobile Jump-to-Date sheet & floating fast-scroll bubble
  const headerSections = useMemo(() => {
    const out: Array<{ label: string; count: number; top: number; groupKey: string }> = [];
    for (let i = 0; i < virtualEntries.length; i++) {
      const e = virtualEntries[i];
      if (e.kind === 'header') {
        out.push({ label: e.label, count: e.count, top: entryTops[i] ?? 0, groupKey: e.groupKey });
      }
    }
    return out;
  }, [virtualEntries, entryTops]);

  const computeLabelAtScroll = (st: number): string => {
    if (headerSections.length === 0) return '';
    let best = headerSections[0].label;
    for (let i = 0; i < headerSections.length; i++) {
      if (headerSections[i].top <= st + 140) best = headerSections[i].label;
      else break;
    }
    return best;
  };

  // Preserve scroll across Loupe Back button; only reset to top when scrollResetKey actually CHANGES
  const prevActivePhotoIdRef = useRef<number | null | undefined>(activePhotoId);
  const prevScrollResetKeyRef = useRef<string | undefined>(scrollResetKey);

  // Restore saved scroll offset (or active photo position) on mount (e.g. returning from Loupe via Android Back)
  useEffect(() => {
    const key = scrollResetKey ?? '__default';
    const saved = savedGridScrollByKey.get(key) ?? 0;
    const rowIdx = activePhotoId ? photoRowIndexMap.get(activePhotoId) : undefined;
    const applyRestore = () => {
      if (saved > 0) {
        rowVirtualizer.scrollToOffset(saved);
        if (scrollRef.current) scrollRef.current.scrollTop = saved;
        if (rowIdx !== undefined) {
          // Only adjust if active photo is far outside restored viewport (e.g., user swiped in Loupe)
          const rowTop = entryTops[rowIdx] ?? 0;
          const vh = scrollRef.current?.clientHeight ?? 600;
          if (rowTop < saved - vh * 0.25 || rowTop > saved + vh * 1.1) {
            rowVirtualizer.scrollToIndex(rowIdx, { align: 'center' });
          }
        }
      } else if (rowIdx !== undefined && rowIdx > 2) {
        rowVirtualizer.scrollToIndex(rowIdx, { align: 'center' });
      }
    };
    applyRestore();
    const raf = window.requestAnimationFrame(applyRestore);
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset scroll to top ONLY when scrollResetKey changes (switching sidebar views, folders, or filters)
  useEffect(() => {
    if (scrollResetKey === undefined) return;
    if (prevScrollResetKeyRef.current === scrollResetKey) return;
    prevScrollResetKeyRef.current = scrollResetKey;
    savedGridScrollByKey.delete(scrollResetKey);
    prevActivePhotoIdRef.current = activePhotoId;
    rowVirtualizer.scrollToOffset(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    const raf = window.requestAnimationFrame(() => {
      rowVirtualizer.scrollToOffset(0);
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollResetKey]);

  // Track scroll position for persistence + Android fast-scroll thumb
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncScroll = () => {
      const st = el.scrollTop;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      savedGridScrollByKey.set(scrollResetKey ?? '__default', st);
      setScrollTopPx(st);
      setCanFastScroll(maxScroll > 260);
      setScrollRatio(maxScroll > 0 ? Math.max(0, Math.min(1, st / maxScroll)) : 0);
      setCurrentScrollLabel(computeLabelAtScroll(st));
    };
    syncScroll();
    el.addEventListener('scroll', syncScroll, { passive: true });
    return () => el.removeEventListener('scroll', syncScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollResetKey, headerSections, virtualEntries.length]);

  const scrubToClientY = (clientY: number) => {
    const rail = fastScrollRailRef.current;
    const scroller = scrollRef.current;
    if (!rail || !scroller) return;
    const rect = rail.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = ratio * maxScroll;
    scroller.scrollTop = nextTop;
    rowVirtualizer.scrollToOffset(nextTop);
    setScrollRatio(ratio);
    setScrollTopPx(nextTop);
    const nextLabel = computeLabelAtScroll(nextTop);
    if (nextLabel && nextLabel !== lastScrubLabelRef.current) {
      lastScrubLabelRef.current = nextLabel;
      hapticTick();
    }
    setCurrentScrollLabel(nextLabel);
  };

  // Keep active keyboard-selected photo scrolled into view (e.g. ↑/↓/←/→) — only when activePhotoId itself changes
  useEffect(() => {
    if (activePhotoId === prevActivePhotoIdRef.current) return;
    prevActivePhotoIdRef.current = activePhotoId;
    if (!activePhotoId || marqueeRef.current) return;
    const rowIdx = photoRowIndexMap.get(activePhotoId);
    if (rowIdx === undefined) return;
    rowVirtualizer.scrollToIndex(rowIdx, { align: 'auto' });
  }, [activePhotoId, photoRowIndexMap, rowVirtualizer]);

  // Keep geometry refs fresh for 60 FPS ref-driven marquee hit testing
  const geometryRef = useRef({
    virtualEntries,
    entryTops,
    colCount,
    cardWidth,
    cardHeight,
    gap,
  });
  geometryRef.current = {
    virtualEntries,
    entryTops,
    colCount,
    cardWidth,
    cardHeight,
    gap,
  };

  // Start 60 FPS ref-driven marquee session (zero React re-renders during drag + edge auto-scroll)
  const startMarqueeSession = (e: React.MouseEvent, startedOnCard: boolean) => {
    const scrollEl = scrollRef.current;
    const wrapEl = gridWrapRef.current;
    if (!scrollEl || !wrapEl) return;

    const wrapRect = wrapEl.getBoundingClientRect();
    const state: MarqueeState = {
      startContentX: e.clientX - wrapRect.left,
      startContentY: e.clientY - wrapRect.top,
      curClientX: e.clientX,
      curClientY: e.clientY,
      additive: e.ctrlKey || e.metaKey || e.shiftKey,
      startedOnCard,
      baseSelected: new Set(selectedIdsRef.current),
    };
    marqueeRef.current = state;
    dragMovedRef.current = false;
    lastHitKeyRef.current = '';

    const hideBox = () => {
      if (marqueeBoxRef.current) {
        marqueeBoxRef.current.style.display = 'none';
      }
    };

    const tick = () => {
      const m = marqueeRef.current;
      if (!m) return;
      const scroller = scrollRef.current;
      const wrap = gridWrapRef.current;
      if (!scroller || !wrap) return;

      const sRect = scroller.getBoundingClientRect();
      // Smooth edge auto-scroll when cursor is near top or bottom of the grid viewport
      const edgeZone = 48;
      let scrollDelta = 0;
      if (m.curClientY < sRect.top + edgeZone) {
        const ratio = Math.min(1, (sRect.top + edgeZone - m.curClientY) / edgeZone);
        scrollDelta = -Math.ceil(ratio * 16);
      } else if (m.curClientY > sRect.bottom - edgeZone) {
        const ratio = Math.min(1, (m.curClientY - (sRect.bottom - edgeZone)) / edgeZone);
        scrollDelta = Math.ceil(ratio * 16);
      }
      if (scrollDelta !== 0 && dragMovedRef.current) {
        scroller.scrollTop += scrollDelta;
      }

      const wRect = wrap.getBoundingClientRect();
      const curContentX = m.curClientX - wRect.left;
      const curContentY = m.curClientY - wRect.top;

      if (!dragMovedRef.current) {
        const dx = Math.abs(curContentX - m.startContentX);
        const dy = Math.abs(curContentY - m.startContentY);
        if (dx > 6 || dy > 6) {
          dragMovedRef.current = true;
        }
      }

      if (dragMovedRef.current) {
        const minX = Math.min(m.startContentX, curContentX);
        const maxX = Math.max(m.startContentX, curContentX);
        const minY = Math.min(m.startContentY, curContentY);
        const maxY = Math.max(m.startContentY, curContentY);

        // Clamp visual rubber-band box strictly inside scroll viewport using direct DOM writes
        const visLeft = Math.max(sRect.left, wRect.left + minX);
        const visRight = Math.min(sRect.right, wRect.left + maxX);
        const visTop = Math.max(sRect.top, wRect.top + minY);
        const visBottom = Math.min(sRect.bottom, wRect.top + maxY);
        const boxEl = marqueeBoxRef.current;
        if (boxEl) {
          boxEl.style.display = 'block';
          boxEl.style.transform = `translate3d(${visLeft}px, ${visTop}px, 0)`;
          boxEl.style.width = `${Math.max(0, visRight - visLeft)}px`;
          boxEl.style.height = `${Math.max(0, visBottom - visTop)}px`;
        }

        // Pure math intersection against virtualized row offsets (works even for scrolled off-screen rows!)
        const geo = geometryRef.current;
        const hitIds = new Set<number>(m.additive ? m.baseSelected : []);
        const strideX = geo.cardWidth + geo.gap;
        for (let i = 0; i < geo.virtualEntries.length; i++) {
          const entry = geo.virtualEntries[i];
          if (entry.kind !== 'row') continue;
          const rowTop = geo.entryTops[i];
          const rowBottom = rowTop + geo.cardHeight;
          if (rowBottom < minY) continue;
          if (rowTop > maxY) break;
          for (let c = 0; c < entry.items.length; c++) {
            const colLeft = c * strideX;
            const colRight = colLeft + geo.cardWidth;
            if (colRight >= minX && colLeft <= maxX) {
              hitIds.add(entry.items[c].id);
            }
          }
        }

        const hitArr = Array.from(hitIds);
        const hitKey = `${hitArr.length}:${hitArr[0] ?? 0}:${hitArr[hitArr.length - 1] ?? 0}:${hitArr.reduce((a, b) => a + b, 0)}`;
        if (marqueeCountRef.current) {
          marqueeCountRef.current.textContent = `${hitArr.length} selected`;
        }
        if (hitKey !== lastHitKeyRef.current) {
          lastHitKeyRef.current = hitKey;
          onSelectBatchRef.current(hitArr);
        }
      }

      if (marqueeRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handleMove = (ev: MouseEvent) => {
      if (!marqueeRef.current) return;
      marqueeRef.current.curClientX = ev.clientX;
      marqueeRef.current.curClientY = ev.clientY;
    };

    const handleUp = () => {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      hideBox();

      if (m && !dragMovedRef.current && !m.additive && !m.startedOnCard && selectedIdsRef.current.size > 0) {
        onSelectBatchRef.current([]);
      }
      window.setTimeout(() => {
        dragMovedRef.current = false;
      }, 30);
    };

    window.addEventListener('mousemove', handleMove, { passive: true });
    window.addEventListener('mouseup', handleUp);
    rafIdRef.current = window.requestAnimationFrame(tick);
  };

  // Close open Tag Group popover first on Esc without wiping grid selection
  useEffect(() => {
    if (!taggingGroupKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setTaggingGroupKey(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [taggingGroupKey]);

  if (totalVaultPhotos === 0) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center p-8 text-center"
        onContextMenu={(e) => {
          e.preventDefault();
          onCanvasContextMenu(e);
        }}
      >
        <div className="max-w-md w-full rounded-2xl border-2 border-dashed border-cv-border bg-cv-panel/70 p-8 space-y-4">
          <GifAsset
            src={ASSETS.driveMount}
            alt="Add photos"
            className="w-16 h-16 mx-auto rounded-xl object-cover border border-cv-border"
          />
          <div>
            <h3 className="text-base font-semibold">Link your photo folders</h3>
            <p className="text-xs text-cv-muted mt-1">
              Link one main folder (or multiple folders) in place — <strong>0 files are copied or moved</strong> into the app.
              All nested subfolders are indexed automatically.
            </p>
          </div>
          <button
            onClick={onOpenAddPhotos}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-cv-accent text-white hover:brightness-110"
          >
            <Link2 className="w-4 h-4" />
            Link Folders
          </button>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-cv-muted pt-1">
            <Upload className="w-3.5 h-3.5" />
            <span>Automatically separates Screenshots, Chats, Documents &amp; Blurry shots</span>
          </div>
        </div>
      </div>
    );
  }

  if (photos.length === 0) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center p-8 text-center"
        onContextMenu={(e) => {
          e.preventDefault();
          onCanvasContextMenu(e);
        }}
      >
        <img
          src={ASSETS.emptySearch}
          alt="No matching photos"
          className="w-56 h-40 object-contain rounded-xl mb-4 opacity-90 border border-cv-border bg-cv-panel p-2"
        />
        <h3 className="text-sm font-semibold">No photos match the current filters</h3>
        <p className="text-xs text-cv-muted mt-1 max-w-sm">
          Try clearing flags, media types, tags, or switching back to All Media.
        </p>
        <button
          onClick={onClearFilters}
          className="mt-4 px-3 py-1.5 text-xs font-medium rounded-lg bg-cv-accent text-white hover:brightness-110"
        >
          Reset Filters
        </button>
      </div>
    );
  }

  const renderCard = (photo: PhotoRecord, seqNum: number, dateScope?: { key: string; label: string }) => {
    const selected = selectedIds.has(photo.id);
    const ext = (photo.ext ?? photo.fileName.split('.').pop() ?? '').toUpperCase();
    const isCorrupt = photo.phash === 'corrupt';
    const isVideo = isVideoPhoto(photo);
    const badge = flagDisplay(photo.flag);
    const cat = categoryChip(photo.autoCategory);
    const fb = enableAnimations ? animFeedback[photo.id] : undefined;

    const fbColor =
      fb?.kind === 'pick'
        ? 'bg-emerald-500 text-black'
        : fb?.kind === 'reject'
          ? 'bg-rose-600 text-white'
          : fb?.kind === 'rate'
            ? 'bg-amber-400 text-black'
            : 'bg-cv-accent text-white';

    const startPhotoDrag = (e: React.DragEvent) => {
      const ids = selectedIds.has(photo.id) ? Array.from(selectedIds) : [photo.id];
      e.dataTransfer.setData('application/x-chronovault-photos', JSON.stringify(ids));
      e.dataTransfer.setData('text/plain', ids.join(','));
      e.dataTransfer.effectAllowed = 'copyMove';
      // Custom fanned 3-photo stack drag ghost when dragging 2+ photos
      if (ids.length >= 2 && typeof document !== 'undefined') {
        try {
          const ghost = document.createElement('div');
          ghost.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:124px;height:96px;pointer-events:none;display:flex;align-items:center;justify-content:center;';
          const sample = photos.filter((p) => ids.includes(p.id)).slice(0, 3);
          const angles = ['-11deg', '10deg', '0deg'];
          const offsets = ['-14px', '14px', '0px'];
          sample.reverse().forEach((p, idx) => {
            const card = document.createElement('div');
            const isFront = idx === sample.length - 1;
            card.style.cssText = `position:absolute;width:${isFront ? 68 : 60}px;height:${isFront ? 68 : 60}px;border-radius:10px;overflow:hidden;border:2px solid rgba(255,255,255,0.45);box-shadow:0 10px 22px rgba(0,0,0,0.55);background:#14161c;transform:translateX(${offsets[idx] ?? '0px'}) rotate(${angles[idx] ?? '0deg'});`;
            const img = document.createElement('img');
            img.src = resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, true, 160);
            img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
            card.appendChild(img);
            ghost.appendChild(card);
          });
          const badgeEl = document.createElement('div');
          badgeEl.textContent = `${ids.length}`;
          badgeEl.style.cssText = 'position:absolute;right:12px;bottom:8px;z-index:10;min-width:24px;height:22px;padding:0 6px;border-radius:999px;background:#e11d48;color:#fff;font:700 11px/22px Inter,sans-serif;text-align:center;box-shadow:0 4px 12px rgba(225,29,72,0.55);border:1.5px solid rgba(255,255,255,0.7);';
          ghost.appendChild(badgeEl);
          document.body.appendChild(ghost);
          e.dataTransfer.setDragImage(ghost, 62, 48);
          window.setTimeout(() => ghost.remove(), 0);
        } catch {
          // Fallback to default browser drag preview
        }
      }
      onStartPhotoDrag(ids);
    };

    const openLoupeForCard = () =>
      onOpenLoupe(
        photo.id,
        dateScope
          ? {
              key: dateScope.key,
              label: dateScope.label,
              ids: groupIdsByKey.get(dateScope.key) ?? [],
            }
          : undefined,
      );

    return (
      <div
        key={photo.id}
        data-photo-id={photo.id}
        draggable={!readOnly && selected && !isMobile}
        data-drag-photo={!readOnly && selected && !isMobile ? 'true' : undefined}
        onDragStart={!readOnly && selected && !isMobile ? startPhotoDrag : undefined}
        onDragEnd={() => onEndPhotoDrag()}
        onTouchStart={(e) => {
          if (!isMobile || e.touches.length !== 1) return;
          const t = e.touches[0];
          touchStartPosRef.current = { x: t.clientX, y: t.clientY };
          longPressTriggeredRef.current = false;
          cancelLongPress();
          longPressTimerRef.current = window.setTimeout(() => {
            longPressTriggeredRef.current = true;
            dragSelectActiveRef.current = true;
            dragSelectSeenRef.current = new Set([photo.id]);
            hapticTap();
            onSelect(photo.id, 'toggle', orderedIds);
          }, 380);
        }}
        onTouchMove={(e) => {
          if (!isMobile || e.touches.length !== 1) return;
          const t = e.touches[0];
          if (dragSelectActiveRef.current) {
            const hit = document
              .elementFromPoint(t.clientX, t.clientY)
              ?.closest('[data-photo-id]') as HTMLElement | null;
            if (hit) {
              const hitId = Number(hit.getAttribute('data-photo-id'));
              if (Number.isFinite(hitId) && !dragSelectSeenRef.current.has(hitId)) {
                dragSelectSeenRef.current.add(hitId);
                if (!selectedIds.has(hitId)) {
                  hapticTick();
                  onSelect(hitId, 'toggle', orderedIds);
                }
              }
            }
            return;
          }
          if (!touchStartPosRef.current) return;
          if (
            Math.abs(t.clientX - touchStartPosRef.current.x) > 12 ||
            Math.abs(t.clientY - touchStartPosRef.current.y) > 12
          ) {
            cancelLongPress();
          }
        }}
        onTouchEnd={() => {
          if (!isMobile) return;
          cancelLongPress();
          touchStartPosRef.current = null;
          dragSelectActiveRef.current = false;
          dragSelectSeenRef.current.clear();
        }}
        onTouchCancel={() => {
          if (!isMobile) return;
          cancelLongPress();
          touchStartPosRef.current = null;
          dragSelectActiveRef.current = false;
          dragSelectSeenRef.current.clear();
        }}
        onClick={(e) => {
          if (dragMovedRef.current) return;
          if (isMobile) {
            if (longPressTriggeredRef.current) {
              longPressTriggeredRef.current = false;
              return;
            }
            if (dateScope && onFocusDateGroup) onFocusDateGroup(dateScope.key);
            if (selectedIds.size > 0) {
              // Multi-select mode active: single tap toggles item in/out
              onSelect(photo.id, 'toggle', orderedIds);
            } else {
              // Standard Android gallery behavior: single tap opens full-screen Loupe
              openLoupeForCard();
            }
            return;
          }
          if (dateScope && onFocusDateGroup) onFocusDateGroup(dateScope.key);
          const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single';
          onSelect(photo.id, mode, orderedIds);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isMobile) return;
          onPhotoContextMenu(e, photo.id);
        }}
        onDoubleClick={() => {
          if (isMobile) return;
          openLoupeForCard();
        }}
        title={isMicro ? `${photo.fileName}${photo.tags.length > 0 ? ` · ${photo.tags.join(', ')}` : ''}` : undefined}
        className={`group relative ${isMicro ? 'rounded-md border' : 'rounded-xl border-2 shadow-sm'} overflow-hidden cursor-pointer bg-cv-panel flex flex-col transition-colors duration-100 ${
          fb ? 'cv-card-pulse' : ''
        } ${
          selected
            ? 'border-cv-accent ring-2 ring-cv-accent/35'
            : isMicro
              ? 'border-transparent hover:border-cv-accent/60'
              : 'border-cv-border/80 hover:border-cv-muted/60'
        } ${photo.flag === 'reject' ? (isMobile ? 'opacity-80' : 'opacity-45') : ''}`}
      >
        <div className="relative bg-[#07080a] ring-1 ring-inset ring-white/5 overflow-hidden" style={{ height: `${imgHeight}px` }}>
          {isVideo ? (
            <VideoPoster
              photo={photo}
              compact={isMicro || isCompact}
              onPlayClick={() =>
                onOpenLoupe(
                  photo.id,
                  dateScope
                    ? {
                        key: dateScope.key,
                        label: dateScope.label,
                        ids: groupIdsByKey.get(dateScope.key) ?? [],
                      }
                    : undefined,
                )
              }
            />
          ) : (
            <img
              src={resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, true, isMicro ? cardWidth : Math.max(cardWidth, liveScale))}
              alt={photo.fileName}
              ref={(el) => {
                if (el && enableAnimations) {
                  el.style.opacity = el.complete ? '1' : '0';
                }
              }}
              onLoad={(e) => {
                e.currentTarget.style.opacity = '1';
              }}
              onError={(e) => {
                e.currentTarget.style.opacity = '1';
                const img = e.currentTarget;
                if (img.dataset.fallbackStage === undefined && img.src.includes('/preview/')) {
                  img.dataset.fallbackStage = 'thumb';
                  img.src = resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, true, 160);
                  return;
                }
                if (img.dataset.fallbackStage !== 'full') {
                  img.dataset.fallbackStage = 'full';
                  img.src = resolvePhotoFullUrl(vaultRoot, photo, linkedFolders);
                  return;
                }
                if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
              }}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="w-full h-full object-cover pointer-events-none transition-[transform,opacity] duration-200 ease-out group-hover:scale-[1.018]"
            />
          )}
          {isMicro ? (
            <>
              <div className="absolute top-1 right-1 flex items-center gap-0.5 pointer-events-none">
                {photo.rating > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 ring-1 ring-black/60" title="Favorite" />
                )}
                {photo.flag === 'reject' && (
                  <span className="w-2 h-2 rounded-full bg-rose-400 ring-1 ring-black/60" title="Rejected" />
                )}
              </div>
            </>
          ) : (
            <>
              <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-md bg-black/75 text-white/95">
                #{seqNum} · {ext}
              </span>
              {badge.text && !(isMobile && !readOnly && photo.flag === 'reject') && (
                <span className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 text-[9px] font-bold rounded group-hover:opacity-0 transition ${badge.cls}`}>
                  {badge.text}
                </span>
              )}

              {/* Hover Quick-Action Bar */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="opacity-0 group-hover:opacity-100 transition absolute top-1.5 right-1.5 flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-black/80 border border-white/15"
              >
                {!readOnly && (
                  <>
                    {!isCompact && (
                      <span
                        draggable
                        data-drag-photo="true"
                        onDragStart={startPhotoDrag}
                        onDragEnd={() => onEndPhotoDrag()}
                        title="Drag onto Sidebar Tag or Collection"
                        className="p-1 rounded hover:bg-white/20 text-white/80 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-3 h-3" />
                      </span>
                    )}
                    <button
                      onClick={() => onCurate(photo.id, { rating: photo.rating > 0 ? 0 : 5 })}
                      title="Favorite (F)"
                      className={`p-1 rounded hover:bg-rose-500/30 ${photo.rating > 0 ? 'text-rose-400' : 'text-white/90'}`}
                    >
                      <Heart className={`w-3 h-3 ${photo.rating > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
                    </button>
                    <button
                      onClick={() => onCurate(photo.id, { flag: photo.flag === 'reject' ? 'unflagged' : 'reject' })}
                      title="Reject (X)"
                      className={`p-1 rounded hover:bg-rose-500/30 ${photo.flag === 'reject' ? 'text-rose-400' : 'text-white/90'}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                    {!isCompact && (
                      <button
                        onClick={(e) => onPhotoContextMenu(e, photo.id)}
                        title="Quick Tag / Favorite / Reject"
                        className="p-1 rounded hover:bg-white/20 text-white/90"
                      >
                        <Tag className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
                {!isCompact && (
                  <button
                    onClick={() => onOpenInExplorer(photo.relPath)}
                    title="Open in File Explorer"
                    className="p-1 rounded hover:bg-white/20 text-white/90"
                  >
                    <FolderOpen className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="absolute bottom-1.5 left-1.5 flex gap-1">
                {cat && <span className={`px-1 py-0.5 text-[8px] font-bold rounded ${cat.cls}`}>{cat.label}</span>}
                {photo.isBlurry && <span className="px-1 py-0.5 text-[8px] font-bold rounded bg-rose-600/90 text-white">BLUR</span>}
                {photo.isDark && !photo.isBlurry && <span className="px-1 py-0.5 text-[8px] font-bold rounded bg-slate-800/90 text-amber-300">DARK</span>}
              </div>

              {isMobile && !readOnly && photo.flag === 'reject' && (
                <button
                  type="button"
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticSuccess();
                    onCurate(photo.id, { flag: 'unflagged' });
                  }}
                  className="cv-press absolute bottom-1 inset-x-1 h-7 rounded-lg bg-emerald-600/90 active:bg-emerald-500 backdrop-blur-sm text-white text-[11px] font-bold shadow inline-flex items-center justify-center gap-1 z-10"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('act.restore')}
                </button>
              )}

              {isCorrupt && (
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[9px] font-bold rounded bg-rose-600/90 text-white">
                  FALLBACK
                </span>
              )}
              {showSizeBadge && !isCorrupt && !(isMobile && !readOnly && photo.flag === 'reject') && (
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[9px] font-mono font-bold rounded bg-black/80 text-amber-200 border border-white/15 pointer-events-none">
                  {formatBytesCompact(photo.sizeBytes)}
                </span>
              )}
            </>
          )}

          {fb && (
            <div
              key={fb.ts}
              className={`cv-pop-badge absolute top-1/2 left-1/2 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-xl pointer-events-none whitespace-nowrap ${fbColor}`}
            >
              {fb.label}
            </div>
          )}
        </div>

        {!isWall && !isMicro && (
          <div className={isCompact ? 'px-1.5 py-1 flex items-center justify-between gap-1' : 'px-2 py-1.5 flex flex-col gap-1'}>
            <div className={`${isCompact ? 'text-[10px]' : 'text-[11px]'} font-medium truncate`} title={photo.relPath}>
              {photo.fileName}
            </div>
            <div className="flex items-center justify-between shrink-0">
              <button
                disabled={readOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  onCurate(photo.id, { rating: photo.rating > 0 ? 0 : 5 });
                }}
                title={photo.rating > 0 ? 'Remove Favorite (F)' : 'Add to Favorites (F)'}
                className={`inline-flex items-center gap-1 px-1 py-0.5 rounded-full text-[10px] transition ${
                  photo.rating > 0
                    ? 'bg-rose-500/15 text-rose-400 font-semibold'
                    : 'text-cv-muted/65 hover:text-rose-400 hover:bg-cv-elevated'
                }`}
              >
                <Heart className={`${isCompact ? 'w-3 h-3' : 'w-3.5 h-3.5'} ${photo.rating > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
                {!isCompact && photo.rating > 0 && <span>Fav</span>}
              </button>
              {!isCompact && (
                <span
                  className={`px-1.5 rounded-full text-[9px] font-semibold ${
                    photo.tags.length > 0 ? 'bg-cv-accent/20 text-cv-accent' : 'bg-cv-elevated text-cv-muted'
                  }`}
                >
                  {photo.tags.length}t
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
    {/* Mobile Pull-to-Refresh Indicator */}
    {isMobile && (pullDist > 8 || refreshing) && (
      <div
        style={{
          transform: `translate3d(-50%, ${refreshing ? 12 : Math.min(54, pullDist * 0.65 - 16)}px, 0)`,
        }}
        className="pointer-events-none absolute top-0 left-1/2 z-30 px-3.5 py-2 rounded-full bg-cv-panel/95 backdrop-blur-md border border-cv-border shadow-xl text-xs font-semibold text-cv-text inline-flex items-center gap-2 transition-transform duration-100"
      >
        {refreshing ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-cv-accent" />
            <span>{t('grid.scanningFolders')}</span>
          </>
        ) : (
          <>
            <RefreshCw
              className={`w-4 h-4 text-cv-accent transition-transform ${
                pullDist >= 72 ? 'rotate-180' : ''
              }`}
            />
            <span>{pullDist >= 72 ? t('grid.releaseToRefresh') : t('grid.pullToRefresh')}</span>
          </>
        )}
      </div>
    )}
    <div
      ref={scrollRef}
      className={`flex-1 overflow-y-auto ${isMobile ? 'px-3 pr-7 pt-2 pb-28 cv-no-scrollbar' : 'px-5 pt-3 pb-28'} relative select-none`}
      onTouchStart={(e) => {
        if (!isMobile) return;
        if (e.touches.length === 2 && isAndroidSimple) {
          pullStartYRef.current = null;
          setPullDist(0);
          const d = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY,
          );
          gridPinchRef.current = { dist: Math.max(10, d) };
          return;
        }
        if (e.touches.length === 1 && onRefresh && !refreshing && (scrollRef.current?.scrollTop ?? 0) <= 2) {
          pullStartYRef.current = e.touches[0].clientY;
          pullTriggeredRef.current = false;
        } else {
          pullStartYRef.current = null;
        }
      }}
      onTouchMove={(e) => {
        if (!isMobile) return;
        if (e.touches.length === 2 && gridPinchRef.current && isAndroidSimple) {
          const d = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY,
          );
          const ratio = d / gridPinchRef.current.dist;
          if (ratio > 1.26 && mobileCols > 2) {
            const nextCols = (mobileCols - 1) as 2 | 3 | 4;
            gridPinchRef.current.dist = d;
            hapticTick();
            setMobileCols(nextCols);
            try {
              localStorage.setItem('chronovault.mobileCols.v1', String(nextCols));
            } catch {
              // ignore
            }
          } else if (ratio < 0.78 && mobileCols < 4) {
            const nextCols = (mobileCols + 1) as 2 | 3 | 4;
            gridPinchRef.current.dist = d;
            hapticTick();
            setMobileCols(nextCols);
            try {
              localStorage.setItem('chronovault.mobileCols.v1', String(nextCols));
            } catch {
              // ignore
            }
          }
          return;
        }
        if (
          e.touches.length === 1 &&
          pullStartYRef.current !== null &&
          !dragSelectActiveRef.current &&
          (scrollRef.current?.scrollTop ?? 0) <= 2
        ) {
          const dy = e.touches[0].clientY - pullStartYRef.current;
          if (dy > 8) {
            const clamped = Math.min(110, dy);
            if (clamped >= 72 && !pullTriggeredRef.current) {
              pullTriggeredRef.current = true;
              hapticTick();
            }
            setPullDist(clamped);
          } else {
            setPullDist(0);
          }
        }
      }}
      onTouchEnd={() => {
        gridPinchRef.current = null;
        if (pullStartYRef.current !== null) {
          if (pullDist >= 72 && onRefresh && !refreshing) {
            hapticSuccess();
            onRefresh();
          }
          pullStartYRef.current = null;
          pullTriggeredRef.current = false;
          setPullDist(0);
        }
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        if (target.closest('button, input, select, a, form, [data-drag-photo="true"]')) return;
        const startedOnCard = Boolean(target.closest('[data-photo-id]'));
        startMarqueeSession(e, startedOnCard);
      }}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 15 : -15;
          scheduleScaleCommit(liveScale + delta);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onCanvasContextMenu(e);
      }}
    >
      {/* Clickable Folder Breadcrumb Bar when browsing a linked folder or subfolder */}
      {activeFolderPath && onNavigateFolder && (() => {
        const isLinked = activeFolderPath.startsWith('@link/');
        let crumbs: Array<{ label: string; path: string }> = [];
        if (isLinked) {
          const rest = activeFolderPath.slice(6);
          const parts = rest.split('/').filter(Boolean);
          const linkId = parts[0];
          const lf = linkedFolders.find((l) => l.id === linkId);
          crumbs.push({ label: lf?.label ?? linkId, path: `@link/${linkId}` });
          let acc = `@link/${linkId}`;
          for (let i = 1; i < parts.length; i++) {
            acc = `${acc}/${parts[i]}`;
            crumbs.push({ label: parts[i], path: acc });
          }
        } else {
          const parts = activeFolderPath.split('/').filter((p) => p && p !== '.');
          let acc = '';
          for (const part of parts) {
            acc = acc ? `${acc}/${part}` : part;
            crumbs.push({ label: part, path: acc });
          }
        }
        return (
          <div className="mb-1.5 px-2 py-1 rounded-lg bg-cv-rail/90 border border-cv-border flex items-center flex-wrap gap-1 text-[11px]">
            <button
              onClick={() => onNavigateFolder(null)}
              className="text-cv-muted hover:text-cv-accent font-medium transition"
            >
              All Linked
            </button>
            {crumbs.map((c, idx) => (
              <span key={c.path} className="inline-flex items-center gap-1">
                <ChevronRight className="w-3 h-3 text-cv-muted/60" />
                <button
                  onClick={() => onNavigateFolder(c.path)}
                  className={idx === crumbs.length - 1 ? 'text-cv-text font-semibold' : 'text-cv-muted hover:text-cv-accent transition'}
                >
                  {c.label}
                </button>
              </span>
            ))}
          </div>
        );
      })()}

      {/* Optional Rejected / Collection contextual banner */}
      {bannerSlot}

      {/* Mobile Sticky Quick-Jump Bar (Jump to Date/Section + Back to Top) */}
      {isMobile && (headerSections.length > 1 || scrollTopPx > 320) && (
        <div className="sticky top-1 z-20 mb-2 flex items-center justify-between gap-2 pointer-events-none">
          {headerSections.length > 0 ? (
            <button
              type="button"
              onClick={() => setJumpSheetOpen(true)}
              className="pointer-events-auto min-h-[38px] px-3 py-1.5 rounded-full bg-cv-panel/95 backdrop-blur-md border border-cv-border shadow-md text-xs font-semibold text-cv-text inline-flex items-center gap-1.5"
            >
              <CalendarDays className="w-3.5 h-3.5 text-cv-accent shrink-0" />
              <span className="truncate max-w-[170px]">
                {currentScrollLabel || headerSections[0]?.label || 'Jump to Date'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-cv-muted shrink-0" />
            </button>
          ) : (
            <span />
          )}
          {scrollTopPx > 320 && (
            <button
              type="button"
              onClick={() => {
                rowVirtualizer.scrollToOffset(0);
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
              className="pointer-events-auto min-h-[38px] px-3 py-1.5 rounded-full bg-cv-panel/95 backdrop-blur-md border border-cv-border shadow-md text-xs font-semibold text-cv-accent inline-flex items-center gap-1"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              {t('act.top')}
            </button>
          )}
        </div>
      )}

      {/* Grid Header Bar: View/Group Mode Switcher + Favorites Spotlight + Scale Slider (hidden in Android Simple Mode for clean gallery) */}
      {!isAndroidSimple && (
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <CvSelect
            compact
            value={groupMode}
            onChange={(v) => onGroupModeChange(v as GridGroupMode)}
            title="Switch viewing & grouping layout (drag tag order in Search Studio to reorder 'Grouped by Tag'!)"
            options={[
              { value: 'day', label: `By Day${groupMode === 'day' ? ` (${groups.length})` : ''}` },
              { value: 'month', label: `By Month${groupMode === 'month' ? ` (${groups.length})` : ''}` },
              { value: 'year', label: `By Year${groupMode === 'year' ? ` (${groups.length})` : ''}` },
              { value: 'tag', label: `By Tag${groupMode === 'tag' ? ` (${groups.length})` : ''}` },
              { value: 'type', label: `By Media Type${groupMode === 'type' ? ` (${groups.length})` : ''}` },
              { value: 'folder', label: `By Folder${groupMode === 'folder' ? ` (${groups.length})` : ''}` },
              { value: 'wall', label: 'Visual Wall' },
              { value: 'flat', label: 'Flat Grid' },
            ]}
          />

          <button
            onClick={onToggleFavoritesSpotlight}
            title="Pin Favorites from the current results at the top"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border transition ${
              favoritesSpotlight
                ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 font-medium'
                : 'bg-cv-panel border-cv-border text-cv-muted hover:text-rose-400'
            }`}
          >
            <Heart className={`w-3 h-3 ${favoritesSpotlight ? 'fill-rose-500 text-rose-500' : ''}`} />
            <span className="hidden sm:inline">Spotlight</span>
          </button>

          <span
            title="Automatic smart thumbnails: 400px cached for tiles ≤ 200px, 800px crisp previews above 200px, full originals only on Loupe zoom."
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-500/12 border-amber-400/35 text-amber-300 font-medium cursor-default"
          >
            <Zap className="w-3 h-3" />
            {cardWidth > 200 ? 'Auto 800px' : 'Auto 400px'}
          </span>
          <button
            onClick={() => onSelectBatch(orderedIds)}
            className="px-2 py-0.5 rounded-md bg-cv-panel border border-cv-border text-cv-muted hover:text-cv-text"
          >
            Select All ({photos.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-cv-muted">
          <div className="hidden md:flex items-center gap-0.5 bg-cv-panel border border-cv-border rounded-md p-0.5">
            {(
              [
                { label: 'Micro', size: 72 },
                { label: 'S', size: 110 },
                { label: 'M', size: 170 },
                { label: 'L', size: 250 },
              ] as const
            ).map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => commitScaleImmediate(preset.size)}
                title={`Set grid scale to ${preset.size}px`}
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition ${
                  Math.abs(liveScale - preset.size) <= 10
                    ? 'bg-cv-accent text-white'
                    : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <span>Scale</span>
          <input
            type="range"
            min={64}
            max={320}
            value={liveScale}
            onChange={(e) => scheduleScaleCommit(Number(e.target.value))}
            onPointerUp={() => commitScaleImmediate(liveScale)}
            onKeyUp={() => commitScaleImmediate(liveScale)}
            title="Adjust thumbnail scale (64–320px, or Ctrl + Mouse Wheel)"
            className="w-24 cursor-pointer"
          />
          <span className="font-mono w-8 text-right">{liveScale}</span>
        </div>
      </div>
      )}

      {/* Unified Virtualized Container (handles 50k–250k+ libraries smoothly across ALL group modes) */}
      <div
        ref={gridWrapRef}
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const entry = virtualEntries[virtualRow.index];
          if (!entry) return null;
          if (entry.kind === 'header') {
            const isTagging = taggingGroupKey === entry.groupKey;
            const allGroupSelected =
              entry.ids.length > 0 && entry.ids.every((id) => selectedIds.has(id));
            return (
              <div
                key={`hdr-${entry.groupKey}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                  zIndex: isTagging ? 30 : 10,
                }}
              >
                <div
                  className={`relative flex items-center gap-3 px-1 pt-2 pb-1 text-xs ${
                    allGroupSelected ? 'text-cv-accent' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 shrink-0">
                    {entry.isFavSpotlight ? (
                      <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                    ) : (
                      <CalendarDays className="w-3.5 h-3.5 text-cv-accent" />
                    )}
                    <span className="font-semibold tracking-tight text-cv-text text-[12px]">{entry.label}</span>
                    <span className="text-[10px] font-mono text-cv-muted px-1.5 py-0.2 rounded-full bg-cv-elevated/80">
                      {entry.count}
                    </span>
                  </div>
                  <div
                    className={`flex-1 h-px ${
                      entry.isFavSpotlight
                        ? 'bg-rose-500/35'
                        : allGroupSelected
                          ? 'bg-cv-accent/55'
                          : 'bg-cv-border'
                    }`}
                  />
                  {!isAndroidSimple && (
                  <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                    {onStartMonthClean && groupMode === 'month' && /^\d{4}-\d{2}$/.test(entry.groupKey) && (
                      <button
                        type="button"
                        onClick={() => onStartMonthClean(entry.groupKey)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 font-semibold transition"
                      >
                        <Sparkles className="w-3 h-3" /> {t('home.cardQuickClean')}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        onFocusDateGroup?.(entry.groupKey);
                        if (allGroupSelected) {
                          const grpSet = new Set(entry.ids);
                          onSelectBatch(Array.from(selectedIds).filter((id) => !grpSet.has(id)));
                        } else {
                          onSelectBatch(entry.ids);
                        }
                      }}
                      className={`px-2 py-0.5 rounded border transition ${
                        allGroupSelected
                          ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                          : 'bg-cv-elevated border-cv-border hover:border-cv-accent'
                      }`}
                    >
                      {allGroupSelected ? 'Deselect Group' : 'Select Group'}
                    </button>
                    {!readOnly && (
                      <>
                        <button
                          onClick={() => {
                            onFocusDateGroup?.(entry.groupKey);
                            if (isTagging) {
                              setTaggingGroupKey(null);
                            } else {
                              // Highlight every item in the group so the user clearly sees the tag scope
                              onSelectBatch(entry.ids);
                              setTaggingGroupKey(entry.groupKey);
                            }
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border transition ${
                            isTagging
                              ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                              : 'bg-cv-elevated border-cv-border hover:border-cv-accent'
                          }`}
                        >
                          <Tag className="w-3 h-3" /> Tag Group
                        </button>
                        {isTagging && (
                          <>
                            <div
                              className="fixed inset-0 z-20"
                              onClick={() => setTaggingGroupKey(null)}
                            />
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1.5 z-30 w-72 rounded-xl bg-cv-panel border border-cv-accent/60 shadow-2xl p-3 space-y-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-cv-text truncate">
                                  Tag all {entry.count} item(s) in {entry.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setTaggingGroupKey(null)}
                                  className="p-0.5 rounded text-cv-muted hover:text-cv-text"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="space-y-1">
                                <TagInput
                                  autoFocus
                                  compact
                                  allTags={allTags}
                                  placeholder="Type new or existing tag + Enter..."
                                  submitLabel="Apply"
                                  onSubmit={(tag) => {
                                    onTagBatch(entry.ids, tag);
                                    setGroupTagFilter('');
                                    setTaggingGroupKey(null);
                                  }}
                                  onCancel={() => {
                                    setGroupTagFilter('');
                                    setTaggingGroupKey(null);
                                  }}
                                />
                              </div>

                              {allTags.length > 0 && (
                                <div className="space-y-1.5 pt-1 border-t border-cv-border">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted">
                                      1-Click Apply ({sortedGroupTags.length})
                                    </span>
                                    {allTags.length >= 8 && (
                                      <div className="relative flex-1 max-w-[130px]">
                                        <Search className="w-2.5 h-2.5 text-cv-muted absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                          type="text"
                                          value={groupTagFilter}
                                          onChange={(e) => setGroupTagFilter(e.target.value)}
                                          placeholder="Filter tags..."
                                          className="w-full pl-5 pr-1.5 py-0.5 rounded bg-cv-bg border border-cv-border text-[10px] text-cv-text focus:outline-none focus:border-cv-accent"
                                        />
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto pr-0.5">
                                    {sortedGroupTags.length === 0 ? (
                                      <span className="text-[10px] text-cv-muted italic">No matching tags</span>
                                    ) : (
                                      sortedGroupTags.map((t) => (
                                        <button
                                          key={t.id}
                                          type="button"
                                          onClick={() => {
                                            onTagBatch(entry.ids, t.name);
                                            setGroupTagFilter('');
                                            setTaggingGroupKey(null);
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-bg border border-cv-border hover:border-cv-accent text-[11px] text-cv-text transition"
                                        >
                                          <span
                                            className="w-2 h-2 rounded-full shrink-0"
                                            style={{ backgroundColor: t.colorHex }}
                                          />
                                          <span>{t.name}</span>
                                          <span className="text-[9px] font-mono text-cv-muted">{t.count}</span>
                                        </button>
                                      ))
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div
              key={virtualRow.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
                display: 'grid',
                gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
                gap: `${gap}px`,
                contain: 'layout style paint',
              }}
            >
              {entry.items.map((photo, offsetIdx) => {
                const fb = enableAnimations ? animFeedback[photo.id] : undefined;
                const sig = `${photo.id}|${selectedIds.has(photo.id) ? 1 : 0}|${photo.flag}|${photo.rating}|${photo.colorLabel}|${photo.tags.length}|${cardWidth}|${liveScale > 200 ? 1 : 0}|${isMicro ? 1 : 0}|${isCompact ? 1 : 0}|${isWall ? 1 : 0}|${fb?.ts ?? ''}|${readOnly ? 1 : 0}|${showSizeBadge ? 1 : 0}`;
                return (
                  <MemoCardSlot key={photo.id} sig={sig}>
                    {renderCard(
                      photo,
                      entry.startSeq + offsetIdx,
                      entry.groupKey ? { key: entry.groupKey, label: entry.groupLabel } : undefined,
                    )}
                  </MemoCardSlot>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Pagination Load More Footer (supports 50,000+ media libraries smoothly) */}
      {typeof totalMatches === 'number' && totalMatches > photos.length && onLoadMore && (
        <div className="py-5 flex flex-col items-center gap-2 text-xs text-cv-muted">
          <span>
            Showing <strong className="text-cv-text">{photos.length}</strong> of{' '}
            <strong className="text-cv-text">{totalMatches}</strong> matching items
          </span>
          <button
            onClick={onLoadMore}
            className="px-4 py-1.5 rounded-xl bg-cv-accent text-white font-semibold hover:brightness-110 shadow-sm"
          >
            Load More ({Math.min(500, totalMatches - photos.length)} more)
          </button>
        </div>
      )}

      {/* 60 FPS Ref-Driven Rubber-Band Selection Box (zero React re-renders while dragging) */}
      <div
        ref={marqueeBoxRef}
        style={{ display: 'none', top: 0, left: 0, willChange: 'transform, width, height' }}
        className="fixed z-40 border border-cv-accent bg-cv-accent/15 rounded-sm pointer-events-none"
      >
        <span
          ref={marqueeCountRef}
          className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-cv-accent text-white text-[10px] font-semibold font-mono shadow whitespace-nowrap"
        />
      </div>
    </div>

    {/* Android Draggable Fast-Scroll Thumb + Floating Date Bubble */}
    {isMobile && canFastScroll && (
      <div
        ref={fastScrollRailRef}
        className="absolute right-0 top-12 bottom-6 w-10 z-20 pointer-events-none"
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
          aria-label="Fast scroll handle"
          className={`pointer-events-auto touch-none absolute right-0 w-9 h-11 rounded-l-2xl border shadow-lg flex items-center justify-center transition-colors ${
            isScrubbing
              ? 'bg-cv-accent border-cv-accent text-white scale-105'
              : 'bg-cv-panel/95 border-cv-border text-cv-accent'
          }`}
        >
          <ArrowUpDown className="w-4 h-4" />
          {isScrubbing && currentScrollLabel && (
            <div className="absolute right-11 top-1/2 -translate-y-1/2 px-3.5 py-2 rounded-2xl bg-cv-accent text-white text-xs font-bold shadow-xl whitespace-nowrap pointer-events-none">
              {currentScrollLabel}
            </div>
          )}
        </div>
      </div>
    )}

    {/* Android Native Jump-to-Date / Group Switcher Bottom Sheet (with interactive drag-to-close) */}
    {isMobile && jumpSheetOpen && (
      <div
        className="fixed inset-0 z-50 bg-black/55 cv-backdrop-fade flex flex-col justify-end"
        onClick={() => setJumpSheetOpen(false)}
      >
        <div
          ref={jumpSheetRef}
          className="w-full max-h-[75vh] bg-cv-panel border-t border-cv-border rounded-t-3xl shadow-2xl flex flex-col overflow-hidden cv-sheet-up cv-pb-safe will-change-transform"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="pt-2.5 pb-3 px-4 border-b border-cv-border bg-cv-rail shrink-0 space-y-2.5 touch-none"
            onTouchStart={(e) => {
              if (e.touches.length === 1) {
                jumpSheetDragYRef.current = e.touches[0].clientY;
                if (jumpSheetRef.current) jumpSheetRef.current.style.transition = 'none';
              }
            }}
            onTouchMove={(e) => {
              if (jumpSheetDragYRef.current === null || e.touches.length !== 1) return;
              const dy = Math.max(0, e.touches[0].clientY - jumpSheetDragYRef.current);
              if (jumpSheetRef.current) {
                jumpSheetRef.current.style.transform = `translate3d(0, ${dy}px, 0)`;
              }
            }}
            onTouchEnd={(e) => {
              const startY = jumpSheetDragYRef.current;
              jumpSheetDragYRef.current = null;
              const dy = startY !== null && e.changedTouches[0] ? e.changedTouches[0].clientY - startY : 0;
              if (dy > 85) {
                hapticTick();
                setJumpSheetOpen(false);
              } else if (jumpSheetRef.current) {
                jumpSheetRef.current.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
                jumpSheetRef.current.style.transform = 'translate3d(0, 0, 0)';
              }
            }}
          >
            <div className="w-10 h-1 rounded-full bg-cv-border mx-auto" />
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sm text-cv-text">{t('grid.jumpToDate')}</span>
              <button
                type="button"
                onClick={() => setJumpSheetOpen(false)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-cv-muted hover:text-cv-text"
                aria-label="Close date jump"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Group-by switcher */}
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'day', label: t('grid.byDay') },
                  { id: 'month', label: t('grid.byMonth') },
                  { id: 'year', label: t('grid.byYear') },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onGroupModeChange(g.id)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold border transition ${
                    groupMode === g.id
                      ? 'bg-cv-accent border-cv-accent text-white'
                      : 'bg-cv-bg border-cv-border text-cv-muted'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
            {headerSections.map((sec) => (
              <div key={sec.groupKey} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setJumpSheetOpen(false);
                    rowVirtualizer.scrollToOffset(sec.top);
                    if (scrollRef.current) scrollRef.current.scrollTop = sec.top;
                  }}
                  className="flex-1 min-w-0 min-h-[48px] px-4 py-2.5 rounded-2xl bg-cv-bg border border-cv-border active:border-cv-accent flex items-center justify-between text-left"
                >
                  <span className="text-sm font-semibold text-cv-text truncate">{sec.label}</span>
                  <span className="text-xs font-mono text-cv-muted px-2 py-0.5 rounded-full bg-cv-elevated shrink-0">
                    {sec.count}
                  </span>
                </button>
                {onStartMonthClean && groupMode === 'month' && /^\d{4}-\d{2}$/.test(sec.groupKey) && (
                  <button
                    type="button"
                    onClick={() => {
                      setJumpSheetOpen(false);
                      onStartMonthClean(sec.groupKey);
                    }}
                    className="cv-press min-h-[48px] px-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t('home.cleanPrefix')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    )}
    </div>
  );
}
