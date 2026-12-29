import type {
  AutoCategory,
  ColorLabel,
  LinkedFolder,
  PhotoFlag,
  PhotoRecord,
  SearchFacets,
  TagInfo,
  TagMatchMode,
} from '@chronovault/contracts';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Calendar,
  Camera,
  FileText,
  Film,
  Flag,
  FlagOff,
  GripVertical,
  Heart,
  MessageSquare,
  Monitor,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isVideoPhoto, resolvePhotoThumbUrl } from '../api/client';
import { handleImgFallback } from '../assets/assetMap';
import { COLOR_LABEL_META, getColorLabelName } from '../utils/curationMeta';
import type { ColorLabelNames } from '../utils/settings';
import { CalendarRangePicker, formatDateRangeLabel } from './CalendarRangePicker';
import { formatBytesCompact } from './DashboardView';
import { VideoPoster } from './VideoPoster';

interface SearchStudioProps {
  open: boolean;
  vaultRoot?: string;
  linkedFolders?: LinkedFolder[];
  previewPhotos?: PhotoRecord[];
  allTags: TagInfo[];
  facets: SearchFacets | null;
  includeTags: string[];
  excludeTags: string[];
  tagMatchMode: TagMatchMode;
  favoriteOnly: boolean;
  flagFilter: PhotoFlag | null;
  colorFilters: ColorLabel[];
  colorLabelNames?: ColorLabelNames;
  mediaTypeFilters: AutoCategory[];
  dateFrom: string | null;
  dateTo: string | null;
  availableYears: number[];
  onCycleTag: (tagName: string) => void;
  onExcludeTag: (tagName: string) => void;
  onReorderIncludeTags: (nextOrder: string[]) => void;
  onToggleTagMatchMode: () => void;
  onToggleFavoriteOnly: () => void;
  onFlagFilterChange: (flag: PhotoFlag | null) => void;
  onToggleColorFilter: (color: ColorLabel) => void;
  onToggleMediaTypeFilter: (cat: AutoCategory) => void;
  onDateRangeChange: (from: string | null, to: string | null) => void;
  onSaveSmartView: (name: string) => void;
  onOpenPreviewPhoto?: (id: number) => void;
  onClearAll: () => void;
  onClose: () => void;
}

type TagSortKey = 'count' | 'alpha' | 'color';

const MEDIA_CARDS: Array<{ value: AutoCategory; label: string; icon: typeof Camera }> = [
  { value: 'photo', label: 'Photos', icon: Camera },
  { value: 'video', label: 'Videos', icon: Film },
  { value: 'screenshot', label: 'Screens', icon: Monitor },
  { value: 'messaging', label: 'Chat', icon: MessageSquare },
  { value: 'document', label: 'Docs', icon: FileText },
];

function isoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function SearchStudio({
  open,
  vaultRoot = '',
  linkedFolders = [],
  previewPhotos = [],
  allTags,
  facets,
  includeTags,
  excludeTags,
  tagMatchMode,
  favoriteOnly,
  flagFilter,
  colorFilters,
  colorLabelNames,
  mediaTypeFilters,
  dateFrom,
  dateTo,
  availableYears,
  onCycleTag,
  onExcludeTag,
  onReorderIncludeTags,
  onToggleTagMatchMode,
  onToggleFavoriteOnly,
  onFlagFilterChange,
  onToggleColorFilter,
  onToggleMediaTypeFilter,
  onDateRangeChange,
  onSaveSmartView,
  onOpenPreviewPhoto,
  onClearAll,
  onClose,
}: SearchStudioProps) {
  const [tagFilter, setTagFilter] = useState('');
  const [tagSort, setTagSort] = useState<TagSortKey>('count');
  const [showCalendar, setShowCalendar] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [savingName, setSavingName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  // Close cleanly on Enter when not typing inside an input
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const facetCountByName = useMemo(() => {
    const map = new Map<string, number>();
    if (facets) {
      for (const tc of facets.tagCounts) {
        map.set(tc.name.toLowerCase(), tc.count);
      }
    }
    return map;
  }, [facets]);

  const sortedTags = useMemo(() => {
    const q = tagFilter.trim().toLowerCase();
    const filtered = q
      ? allTags.filter((t) => t.name.toLowerCase().includes(q))
      : allTags;
    const out = [...filtered];
    out.sort((a, b) => {
      if (tagSort === 'alpha') return a.name.localeCompare(b.name);
      if (tagSort === 'color') return a.colorHex.localeCompare(b.colorHex) || a.name.localeCompare(b.name);
      const ca = facetCountByName.get(a.name.toLowerCase()) ?? a.count;
      const cb = facetCountByName.get(b.name.toLowerCase()) ?? b.count;
      return cb - ca || b.count - a.count || a.name.localeCompare(b.name);
    });
    return out;
  }, [allTags, tagFilter, tagSort, facetCountByName]);

  if (!open) return null;

  const activeCount =
    includeTags.length +
    excludeTags.length +
    (favoriteOnly ? 1 : 0) +
    (flagFilter ? 1 : 0) +
    colorFilters.length +
    mediaTypeFilters.length +
    (dateFrom || dateTo ? 1 : 0);

  const matchCount = facets?.totalMatches ?? previewPhotos.length;
  const topThumbs = previewPhotos.slice(0, 6);
  const thisYear = new Date().getFullYear();
  const last30From = isoDateDaysAgo(30);
  const todayStr = isoDateDaysAgo(0);

  const moveTag = (from: number, to: number) => {
    if (to < 0 || to >= includeTags.length || from === to) return;
    const next = [...includeTags];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onReorderIncludeTags(next);
  };

  const handleSaveView = () => {
    const clean = savingName.trim();
    if (!clean) return;
    onSaveSmartView(clean);
    setSavingName('');
    setShowSaveInput(false);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center pt-14 px-4 pb-6 bg-black/35 cv-backdrop-fade"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search Studio"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[840px] max-h-[82vh] overflow-y-auto rounded-2xl bg-cv-panel/90 cv-studio-frost cv-float-studio-in border border-cv-accent/45 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.65)] text-xs flex flex-col"
      >
        {/* Header & Live Recipe Bar */}
        <div className="px-5 py-3.5 border-b border-cv-border/80 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-cv-text shrink-0 mr-1.5">
              <span className="w-6 h-6 rounded-lg bg-cv-accent/20 border border-cv-accent/45 flex items-center justify-center text-cv-accent">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              Search Studio
            </span>

            {activeCount === 0 && (
              <span className="text-[11px] text-cv-muted">
                Build a visual filter below and preview matching shots live
              </span>
            )}

            {favoriteOnly && (
              <button
                type="button"
                onClick={onToggleFavoriteOnly}
                className="cv-chip-pop inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 font-semibold text-[11px]"
              >
                <Heart className="w-3 h-3 fill-rose-500 text-rose-500" /> Favorites
                <X className="w-2.5 h-2.5 opacity-75" />
              </button>
            )}

            {includeTags.map((tag, idx) => (
              <span
                key={tag}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveTag(dragIdx, idx);
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                title="Drag to reorder tag priority (updates 'By Tag' view)"
                className={`cv-chip-pop inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-accent text-white font-semibold text-[11px] cursor-grab active:cursor-grabbing shadow-sm ${
                  dragIdx === idx ? 'opacity-50 scale-95' : ''
                }`}
              >
                <GripVertical className="w-2.5 h-2.5 opacity-75" />
                <span>+{tag}</span>
                {includeTags.length >= 2 && idx > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveTag(idx, idx - 1);
                    }}
                    className="hover:bg-white/20 rounded p-0.5"
                    title="Move earlier"
                  >
                    <ArrowLeft className="w-2.5 h-2.5" />
                  </button>
                )}
                {includeTags.length >= 2 && idx < includeTags.length - 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveTag(idx, idx + 1);
                    }}
                    className="hover:bg-white/20 rounded p-0.5"
                    title="Move later"
                  >
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCycleTag(tag);
                  }}
                  className="hover:bg-white/20 rounded p-0.5"
                  title="Switch to exclude (-tag)"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}

            {excludeTags.map((tag) => (
              <button
                key={`ex-${tag}`}
                type="button"
                onClick={() => onCycleTag(tag)}
                className="cv-chip-pop inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[11px] line-through"
                title="Click to remove exclusion"
              >
                <span>-{tag}</span>
                <X className="w-2.5 h-2.5" />
              </button>
            ))}

            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => onDateRangeChange(null, null)}
                className="cv-chip-pop inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300 text-[11px] font-medium"
              >
                <Calendar className="w-3 h-3" /> {formatDateRangeLabel(dateFrom, dateTo)}
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeCount > 0 && !showSaveInput && (
              <button
                type="button"
                onClick={() => setShowSaveInput(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px] transition"
                title="Save this recipe as a Smart View"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-cv-accent" /> Save
              </button>
            )}
            {showSaveInput && (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={savingName}
                  onChange={(e) => setSavingName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveView();
                    if (e.key === 'Escape') setShowSaveInput(false);
                  }}
                  placeholder="Smart View name..."
                  className="w-36 px-2 py-1 rounded-lg bg-cv-bg border border-cv-accent text-[11px] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveView}
                  className="px-2 py-1 rounded-lg bg-cv-accent text-white text-[10px] font-semibold"
                >
                  Save
                </button>
              </div>
            )}
            {activeCount > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-bg border border-cv-border text-cv-muted hover:text-cv-text text-[11px]"
              >
                <RotateCcw className="w-3 h-3" /> Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
              title="Close Search Studio (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Visual Media Type Cards + Curation Tiles */}
          <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-3">
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted px-0.5">
                Media Types
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {MEDIA_CARDS.map((m) => {
                  const Icon = m.icon;
                  const active = mediaTypeFilters.includes(m.value);
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => onToggleMediaTypeFilter(m.value)}
                      className={`py-2.5 px-1.5 rounded-xl border flex flex-col items-center gap-1 text-[11px] transition-all duration-150 ${
                        active
                          ? 'bg-cv-accent text-white border-cv-accent font-semibold shadow-md -translate-y-0.5'
                          : 'bg-cv-bg/75 border-cv-border text-cv-muted hover:text-cv-text hover:border-cv-accent/50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted px-0.5">
                Curation Status
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={onToggleFavoriteOnly}
                  className={`py-2.5 px-1 rounded-xl border flex flex-col items-center gap-1 text-[10px] transition-all duration-150 ${
                    favoriteOnly
                      ? 'bg-rose-500/20 border-rose-500/60 text-rose-400 font-semibold -translate-y-0.5'
                      : 'bg-cv-bg/75 border-cv-border text-cv-muted hover:text-rose-400 hover:border-rose-400/50'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${favoriteOnly ? 'fill-rose-500 text-rose-500' : ''}`} />
                  <span>Fav</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFlagFilterChange(flagFilter === 'unflagged' ? null : 'unflagged')}
                  className={`py-2.5 px-1 rounded-xl border flex flex-col items-center gap-1 text-[10px] transition-all duration-150 ${
                    flagFilter === 'unflagged'
                      ? 'bg-cv-elevated border-cv-accent/60 text-cv-text font-semibold -translate-y-0.5'
                      : 'bg-cv-bg/75 border-cv-border text-cv-muted hover:text-cv-text'
                  }`}
                >
                  <FlagOff className="w-4 h-4" />
                  <span>Unmarked</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFlagFilterChange(flagFilter === 'reject' ? null : 'reject')}
                  className={`py-2.5 px-1 rounded-xl border flex flex-col items-center gap-1 text-[10px] transition-all duration-150 ${
                    flagFilter === 'reject'
                      ? 'bg-rose-500/20 border-rose-500/60 text-rose-400 font-semibold -translate-y-0.5'
                      : 'bg-cv-bg/75 border-cv-border text-cv-muted hover:text-rose-400'
                  }`}
                >
                  <X className="w-4 h-4" />
                  <span>Reject</span>
                </button>
              </div>
            </div>
          </div>

          {/* Tags Matrix */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-cv-accent" />
                <span className="text-[11px] font-semibold text-cv-text">
                  Tags ({allTags.length})
                </span>
                <span className="text-[10px] text-cv-muted hidden sm:inline">
                  Click = Include · 2nd click / Right-click = Exclude
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {includeTags.length >= 2 && (
                  <button
                    type="button"
                    onClick={onToggleTagMatchMode}
                    className="px-2 py-0.5 rounded-md bg-cv-accent/15 border border-cv-accent/40 text-cv-accent text-[10px] font-bold"
                  >
                    {tagMatchMode === 'and' ? 'ALL (AND)' : 'ANY (OR)'}
                  </button>
                )}
                <div className="flex items-center rounded-md bg-cv-bg border border-cv-border p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'count', label: 'Top' },
                      { id: 'alpha', label: 'A–Z' },
                      { id: 'color', label: 'Color' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setTagSort(s.id)}
                      className={`px-1.5 py-0.5 rounded transition ${
                        tagSort === s.id
                          ? 'bg-cv-elevated text-cv-text font-semibold'
                          : 'text-cv-muted hover:text-cv-text'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="w-3 h-3 text-cv-muted absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    placeholder="Filter tags..."
                    className="w-32 pl-6 pr-2 py-0.5 rounded-md bg-cv-bg border border-cv-border text-[11px] focus:outline-none focus:border-cv-accent"
                  />
                </div>
              </div>
            </div>

            {allTags.length === 0 ? (
              <div className="p-3 rounded-xl bg-cv-bg/60 border border-dashed border-cv-border text-[11px] text-cv-muted">
                No tags yet — tag photos in the grid or Loupe to build visual tag searches here.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1 py-0.5">
                {sortedTags.map((t) => {
                  const isInc = includeTags.includes(t.name);
                  const isExc = excludeTags.includes(t.name);
                  const liveCnt = facetCountByName.get(t.name.toLowerCase()) ?? t.count;
                  const dimmed = !isInc && !isExc && liveCnt === 0 && activeCount > 0;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onCycleTag(t.name)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onExcludeTag(t.name);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] transition-all duration-150 ${
                        isInc
                          ? 'bg-cv-accent text-white border-cv-accent font-semibold shadow-sm scale-[1.03]'
                          : isExc
                            ? 'bg-rose-500/20 border-rose-500/60 text-rose-300 line-through'
                            : dimmed
                              ? 'bg-cv-bg/40 border-cv-border/50 text-cv-muted/45 hover:text-cv-text hover:opacity-100'
                              : 'bg-cv-bg/80 border-cv-border text-cv-text hover:border-cv-accent/60 hover:-translate-y-0.5'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: isInc ? '#fff' : isExc ? '#f43f5e' : t.colorHex }}
                      />
                      <span>{t.name}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 rounded-full ${
                          isInc ? 'bg-white/20 text-white' : 'bg-cv-panel text-cv-muted'
                        }`}
                      >
                        {liveCnt}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Date Presets */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-cv-border/60">
            <span className="text-[10px] uppercase tracking-wider text-cv-muted font-semibold mr-auto">
              Date Range
            </span>
              <button
                type="button"
                onClick={() =>
                  dateFrom === last30From && dateTo === todayStr
                    ? onDateRangeChange(null, null)
                    : onDateRangeChange(last30From, todayStr)
                }
                className={`px-2 py-1 rounded-lg border text-[11px] transition ${
                  dateFrom === last30From && dateTo === todayStr
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 font-semibold'
                    : 'bg-cv-bg/70 border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                Last 30d
              </button>
              <button
                type="button"
                onClick={() =>
                  dateFrom === `${thisYear}-01-01` && dateTo === `${thisYear}-12-31`
                    ? onDateRangeChange(null, null)
                    : onDateRangeChange(`${thisYear}-01-01`, `${thisYear}-12-31`)
                }
                className={`px-2 py-1 rounded-lg border text-[11px] transition ${
                  dateFrom === `${thisYear}-01-01` && dateTo === `${thisYear}-12-31`
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 font-semibold'
                    : 'bg-cv-bg/70 border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                {thisYear}
              </button>
              <button
                type="button"
                onClick={() =>
                  dateFrom === `${thisYear - 1}-01-01` && dateTo === `${thisYear - 1}-12-31`
                    ? onDateRangeChange(null, null)
                    : onDateRangeChange(`${thisYear - 1}-01-01`, `${thisYear - 1}-12-31`)
                }
                className={`px-2 py-1 rounded-lg border text-[11px] transition ${
                  dateFrom === `${thisYear - 1}-01-01` && dateTo === `${thisYear - 1}-12-31`
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 font-semibold'
                    : 'bg-cv-bg/70 border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                {thisYear - 1}
              </button>
              <button
                type="button"
                onClick={() => setShowCalendar((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] transition ${
                  showCalendar || dateFrom || dateTo
                    ? 'bg-sky-500/15 border-sky-400/50 text-sky-400 font-semibold'
                    : 'bg-cv-bg/70 border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                <Calendar className="w-3 h-3" />
                <span>Calendar</span>
              </button>
          </div>

          {showCalendar && (
            <div className="pt-1 cv-studio-enter">
              <CalendarRangePicker
                dateFrom={dateFrom}
                dateTo={dateTo}
                activeDates={facets?.activeDates ?? []}
                availableYears={availableYears}
                compact
                onChange={onDateRangeChange}
              />
            </div>
          )}
        </div>

        {/* Footer: 6-Thumbnail Live Preview Strip + Show Matches CTA */}
        <div className="px-5 py-3 bg-cv-rail/85 border-t border-cv-border rounded-b-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {topThumbs.length === 0 ? (
              <span className="text-[11px] text-cv-muted italic">
                No matching items yet — adjust filters above
              </span>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
                {topThumbs.map((p) => {
                  const isVid = isVideoPhoto(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (onOpenPreviewPhoto) {
                          onOpenPreviewPhoto(p.id);
                        }
                        onClose();
                      }}
                      title={`${p.fileName} — click to open`}
                      className="cv-thumb-fade-in w-14 h-11 rounded-lg overflow-hidden border border-cv-border hover:border-cv-accent bg-black/50 shrink-0 relative transition-transform duration-150 hover:scale-105"
                    >
                      {isVid ? (
                        <VideoPoster photo={p} />
                      ) : (
                        <img
                          src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, true, 120)}
                          alt={p.fileName}
                          decoding="async"
                          onError={handleImgFallback}
                          className="w-full h-full object-cover"
                        />
                      )}
                      {isVid && (
                        <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-cyan-600/90 text-[7px] font-bold text-white">
                          ▶
                        </span>
                      )}
                    </button>
                  );
                })}
                {matchCount > topThumbs.length && (
                  <span className="text-[10px] font-mono text-cv-muted pl-1 shrink-0">
                    +{(matchCount - topThumbs.length).toLocaleString()}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {facets && (
              <span className="text-[11px] text-cv-muted font-mono hidden sm:inline">
                {formatBytesCompact(facets.totalBytes)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cv-accent hover:brightness-110 text-white text-xs font-semibold shadow-md transition"
            >
              <span>
                Show {matchCount.toLocaleString()} Match{matchCount === 1 ? '' : 'es'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
