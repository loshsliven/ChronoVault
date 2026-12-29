import type { AutoCategory, ColorLabel, PhotoFlag, SortOrder, TagInfo, TagMatchMode } from '@chronovault/contracts';
import { Camera, FileText, Film, FlagOff, Heart, MessageSquare, Monitor, Search, Tag, X, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CvSelect } from './ui/StudioControls';

const MEDIA_TYPE_CHIPS: Array<{ value: AutoCategory; label: string; icon: typeof Camera }> = [
  { value: 'photo', label: 'Photos', icon: Camera },
  { value: 'video', label: 'Videos', icon: Film },
  { value: 'screenshot', label: 'Screens', icon: Monitor },
  { value: 'messaging', label: 'Chat', icon: MessageSquare },
  { value: 'document', label: 'Docs', icon: FileText },
];

interface FilterBarProps {
  flagFilter: PhotoFlag | null;
  onFlagFilterChange: (flag: PhotoFlag | null) => void;
  favoriteOnly: boolean;
  onToggleFavoriteOnly: () => void;
  favoritesCount: number;
  allTags: TagInfo[];
  recentTags?: string[];
  includeTags: string[];
  tagMatchMode: TagMatchMode;
  onToggleIncludeTag: (tag: string) => void;
  onToggleTagMatchMode: () => void;
  colorFilters: ColorLabel[];
  onToggleColorFilter: (color: ColorLabel) => void;
  mediaTypeFilters: AutoCategory[];
  onToggleMediaTypeFilter: (cat: AutoCategory) => void;
  yearFilter: number | null;
  availableYears: number[];
  onYearFilterChange: (year: number | null) => void;
  sortBy: SortOrder;
  onSortByChange: (order: SortOrder) => void;
  autoAdvance: boolean;
  onToggleAutoAdvance: () => void;
  onResetVisualFilters: () => void;
}

export function FilterBar({
  flagFilter,
  onFlagFilterChange,
  favoriteOnly,
  onToggleFavoriteOnly,
  favoritesCount,
  allTags,
  recentTags = [],
  includeTags,
  tagMatchMode,
  onToggleIncludeTag,
  onToggleTagMatchMode,
  colorFilters,
  onToggleColorFilter,
  mediaTypeFilters,
  onToggleMediaTypeFilter,
  yearFilter,
  availableYears,
  onYearFilterChange,
  sortBy,
  onSortByChange,
  autoAdvance,
  onToggleAutoAdvance,
  onResetVisualFilters,
}: FilterBarProps) {
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagQuery, setTagQuery] = useState('');

  const filteredMenuTags = useMemo(() => {
    const q = tagQuery.trim().toLowerCase();
    const recentRank = new Map<string, number>();
    recentTags.forEach((name, idx) => recentRank.set(name.toLowerCase(), idx));
    return [...allTags]
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const ai = includeTags.includes(a.name) ? 0 : 1;
        const bi = includeTags.includes(b.name) ? 0 : 1;
        if (ai !== bi) return ai - bi;
        const ra = recentRank.get(a.name.toLowerCase()) ?? 9999;
        const rb = recentRank.get(b.name.toLowerCase()) ?? 9999;
        if (ra !== rb) return ra - rb;
        return b.count - a.count || a.name.localeCompare(b.name);
      });
  }, [allTags, includeTags, recentTags, tagQuery]);

  const hasFilter =
    flagFilter !== null ||
    favoriteOnly ||
    colorFilters.length > 0 ||
    mediaTypeFilters.length > 0 ||
    includeTags.length > 0 ||
    yearFilter !== null;

  return (
    <div className="min-h-[2.5rem] shrink-0 px-3 py-1 border-b border-cv-border bg-cv-rail/90 flex flex-wrap items-center gap-2 text-[11px] relative">
      {/* ❤️ Favorites Composable Filter */}
      <button
        onClick={onToggleFavoriteOnly}
        title="Combine Favorites with any tag, multiple tags, media type, or time period (search: is:fav)"
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border transition shrink-0 font-medium ${
          favoriteOnly
            ? 'bg-rose-500/20 border-rose-500/60 text-rose-300 shadow-sm font-semibold'
            : 'bg-cv-bg border-cv-border text-cv-muted hover:text-rose-400 hover:border-rose-400/50'
        }`}
      >
        <Heart className={`w-3 h-3 ${favoriteOnly ? 'fill-rose-500 text-rose-500' : ''}`} />
        <span>Favorites</span>
        {favoritesCount > 0 && (
          <span className="text-[10px] font-mono opacity-75">{favoritesCount}</span>
        )}
      </button>

      {/* Multi-Select Media Type Filter (combine e.g. Photos + Videos!) */}
      <div
        className="flex items-center gap-0.5 bg-cv-bg border border-cv-border rounded-lg p-0.5 shrink-0"
        title="Combine multiple media types (e.g., click Photos + Videos together)"
      >
        {MEDIA_TYPE_CHIPS.map((chip) => {
          const Icon = chip.icon;
          const active = mediaTypeFilters.includes(chip.value);
          return (
            <button
              key={chip.value}
              onClick={() => onToggleMediaTypeFilter(chip.value)}
              className={`px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 transition ${
                active
                  ? 'bg-cv-accent text-white font-semibold shadow-sm'
                  : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
              }`}
              title={`Toggle ${chip.label} in filter (multi-select allowed)`}
            >
              <Icon className="w-3 h-3" />
              <span className="hidden sm:inline">{chip.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inline Multi-Tag Picker */}
      {allTags.length > 0 && (
        <div className="relative shrink-0">
          <button
            onClick={() => setTagMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border transition ${
              includeTags.length > 0
                ? 'bg-cv-accent/15 border-cv-accent/50 text-cv-accent font-semibold'
                : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
            }`}
            title="Combine multiple tags (AND / OR) right from the filter bar"
          >
            <Tag className="w-3 h-3" />
            <span>Tags{includeTags.length > 0 ? ` (${includeTags.length})` : ''}</span>
          </button>

          {tagMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => {
                  setTagMenuOpen(false);
                  setTagQuery('');
                }}
              />
              <div className="absolute left-0 top-full mt-1 z-40 w-64 rounded-xl bg-cv-panel border border-cv-border shadow-2xl p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] px-1">
                  <span className="font-semibold text-cv-muted uppercase tracking-wider">
                    Filter by Tags ({allTags.length})
                  </span>
                  {includeTags.length >= 2 && (
                    <button
                      onClick={onToggleTagMatchMode}
                      className="px-1.5 py-0.5 rounded bg-cv-elevated border border-cv-border text-cv-accent font-bold"
                    >
                      Match: {tagMatchMode.toUpperCase()}
                    </button>
                  )}
                </div>
                {allTags.length >= 6 && (
                  <div className="relative">
                    <Search className="w-3 h-3 text-cv-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      autoFocus
                      type="text"
                      value={tagQuery}
                      onChange={(e) => setTagQuery(e.target.value)}
                      placeholder="Filter tags..."
                      className="w-full pl-6 pr-2 py-1 rounded-lg bg-cv-bg border border-cv-border text-[11px] text-cv-text focus:outline-none focus:border-cv-accent"
                    />
                  </div>
                )}
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {filteredMenuTags.length === 0 ? (
                    <div className="px-2 py-2 text-[11px] text-cv-muted italic text-center">No matching tags</div>
                  ) : (
                    filteredMenuTags.map((t) => {
                      const active = includeTags.includes(t.name);
                      return (
                        <button
                          key={t.id}
                          onClick={() => onToggleIncludeTag(t.name)}
                          className={`w-full px-2 py-1 rounded-lg flex items-center justify-between text-[11px] transition ${
                            active
                              ? 'bg-cv-accent/20 text-cv-accent font-semibold'
                              : 'hover:bg-cv-elevated text-cv-text'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.colorHex }} />
                            <span className="truncate">{t.name}</span>
                          </span>
                          <span className="text-[10px] font-mono opacity-65">{t.count}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Flag filter (All / Unmarked / Rejected) */}
      <div className="flex items-center gap-0.5 bg-cv-bg border border-cv-border rounded-lg p-0.5 shrink-0">
        <button
          onClick={() => onFlagFilterChange(null)}
          className={`px-2 py-0.5 rounded-md transition ${flagFilter === null ? 'bg-cv-elevated text-cv-text font-medium' : 'text-cv-muted hover:text-cv-text'}`}
        >
          All
        </button>
        <button
          onClick={() => onFlagFilterChange(flagFilter === 'unflagged' ? null : 'unflagged')}
          title="Show Unmarked items"
          className={`px-1.5 py-0.5 rounded-md flex items-center gap-1 transition ${flagFilter === 'unflagged' ? 'bg-cv-elevated text-cv-text font-medium' : 'text-cv-muted hover:text-cv-text'}`}
        >
          <FlagOff className="w-3 h-3" />
        </button>
        <button
          onClick={() => onFlagFilterChange(flagFilter === 'reject' ? null : 'reject')}
          title="Show Rejected items (X)"
          className={`px-2 py-0.5 rounded-md flex items-center gap-1 transition ${flagFilter === 'reject' ? 'bg-rose-500/20 text-rose-400 font-medium' : 'text-cv-muted hover:text-cv-text'}`}
        >
          <X className="w-3 h-3" /> Reject
        </button>
      </div>

      {/* Year dropdown */}
      <CvSelect
        compact
        value={yearFilter !== null ? String(yearFilter) : ''}
        onChange={(v) => onYearFilterChange(v ? Number(v) : null)}
        options={[
          { value: '', label: 'All Years' },
          ...availableYears.map((y) => ({ value: String(y), label: String(y) })),
        ]}
      />

      {/* Sort dropdown */}
      <CvSelect
        compact
        value={sortBy}
        onChange={(v) => onSortByChange(v as SortOrder)}
        options={[
          { value: 'date_desc', label: 'Date: Newest' },
          { value: 'date_asc', label: 'Date: Oldest' },
          { value: 'rating_desc', label: 'Favorites First' },
          { value: 'name_asc', label: 'Name: A–Z' },
          { value: 'name_desc', label: 'Name: Z–A' },
          { value: 'size_desc', label: 'Size: Largest' },
        ]}
      />

      {hasFilter && (
        <button
          onClick={onResetVisualFilters}
          className="text-[10px] text-cv-accent hover:underline shrink-0 font-medium"
        >
          Clear filters
        </button>
      )}

      <div className="ml-auto flex items-center gap-2 shrink-0">
        <button
          onClick={onToggleAutoAdvance}
          title="Auto-advance to next item after flagging or favoriting"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-md border transition ${
            autoAdvance
              ? 'bg-cv-accent/20 border-cv-accent/50 text-cv-accent font-medium'
              : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
          }`}
        >
          <Zap className="w-3 h-3" />
          Auto-Advance
        </button>
      </div>
    </div>
  );
}
