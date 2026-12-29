import type {
  ExportLayout,
  ExportRequest,
  SearchFacets,
  TagInfo,
  TagMatchMode,
} from '@chronovault/contracts';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  Calendar,
  Check,
  CheckSquare,
  Download,
  Eye,
  Folder,
  FolderOpen,
  FolderTree,
  Heart,
  Pencil,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cvClient, isTauriRuntime } from '../api/client';
import { CalendarRangePicker, formatDateRangeLabel } from './CalendarRangePicker';
import { formatBytesCompact } from './DashboardView';

export type ExportScope = 'tags_favs' | 'selected' | 'favorites' | 'current_view';

interface ExportModalProps {
  open: boolean;
  selectedCount: number;
  favoritesCount: number;
  currentViewCount: number;
  allTags: TagInfo[];
  availableYears: number[];
  initialIncludeTags?: string[];
  initialFavoriteOnly?: boolean;
  initialDateFrom?: string | null;
  initialDateTo?: string | null;
  exporting: boolean;
  onExportFiltered: (request: ExportRequest, fallbackScope?: ExportScope) => void;
  onClose: () => void;
}

const LAYOUT_OPTIONS: Array<{
  id: ExportLayout;
  title: string;
  desc: string;
  tree: string[];
  icon: typeof Folder;
}> = [
  {
    id: 'single_folder',
    title: 'Single Folder',
    desc: 'All copies side-by-side',
    tree: ['Export/', '  IMG_001.jpg'],
    icon: Folder,
  },
  {
    id: 'by_tag',
    title: 'By Tag',
    desc: 'One subfolder per tag',
    tree: ['Export/Greece/', '  IMG_001.jpg'],
    icon: Tag,
  },
  {
    id: 'by_date',
    title: 'By Date',
    desc: 'Grouped by Year / Month',
    tree: ['Export/2026/08/', '  IMG_001.jpg'],
    icon: Calendar,
  },
  {
    id: 'by_tag_and_date',
    title: 'Tag → Date',
    desc: 'Nested tag & month',
    tree: ['Export/Greece/2026-08/', '  IMG_001.jpg'],
    icon: FolderTree,
  },
];

export function ExportModal({
  open,
  selectedCount,
  favoritesCount,
  currentViewCount,
  allTags,
  availableYears,
  initialIncludeTags = [],
  initialFavoriteOnly = false,
  initialDateFrom = null,
  initialDateTo = null,
  exporting,
  onExportFiltered,
  onClose,
}: ExportModalProps) {
  const [scope, setScope] = useState<ExportScope>('tags_favs');
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<TagMatchMode>('and');
  const [tagSearch, setTagSearch] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [useCalendar, setUseCalendar] = useState(false);
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [layout, setLayout] = useState<ExportLayout>('single_folder');
  const [destDir, setDestDir] = useState('');
  const [editingPath, setEditingPath] = useState(false);
  const [facets, setFacets] = useState<SearchFacets | null>(null);
  const [loadingFacets, setLoadingFacets] = useState(false);

  useEffect(() => {
    if (!open) return;
    const defaultScope: ExportScope =
      initialIncludeTags.length > 0 || initialFavoriteOnly
        ? 'tags_favs'
        : selectedCount > 0
          ? 'selected'
          : favoritesCount > 0
            ? 'favorites'
            : 'current_view';
    setScope(defaultScope);
    setChosenTags(initialIncludeTags);
    setFavoriteOnly(initialFavoriteOnly);
    setDateFrom(initialDateFrom);
    setDateTo(initialDateTo);
    setUseCalendar(Boolean(initialDateFrom || initialDateTo));
    setLayout('single_folder');
    setTagSearch('');
    setEditingPath(false);
  }, [open, selectedCount, favoritesCount, initialIncludeTags, initialFavoriteOnly, initialDateFrom, initialDateTo]);

  // Live preview count & active calendar dates
  useEffect(() => {
    if (!open) return;
    if (scope !== 'tags_favs' && scope !== 'favorites') {
      setFacets(null);
      return;
    }
    let cancelled = false;
    setLoadingFacets(true);
    const q = {
      status: 'active' as const,
      includeTags: scope === 'tags_favs' ? chosenTags : [],
      includeTagsMode: tagMode,
      excludeTags: [],
      favoriteOnly: scope === 'favorites' ? true : favoriteOnly,
      dateFrom: useCalendar && dateFrom ? dateFrom : undefined,
      dateTo: useCalendar && dateTo ? dateTo : undefined,
    };
    const timer = window.setTimeout(() => {
      void cvClient
        .getSearchFacets(q)
        .then((res) => {
          if (!cancelled) setFacets(res);
        })
        .catch(() => {
          if (!cancelled) setFacets(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingFacets(false);
        });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, scope, chosenTags, tagMode, favoriteOnly, useCalendar, dateFrom, dateTo]);

  const filteredTags = useMemo(() => {
    const q = tagSearch.trim().toLowerCase();
    const list = q ? allTags.filter((t) => t.name.toLowerCase().includes(q)) : allTags;
    return [...list].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [allTags, tagSearch]);

  if (!open) return null;

  const toggleTag = (name: string) => {
    setChosenTags((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name],
    );
  };

  const pickFolder = async () => {
    if (!isTauriRuntime()) {
      setDestDir('C:\\Users\\You\\Desktop\\ChronoVault_Export');
      setEditingPath(false);
      return;
    }
    const chosen = await openDialog({
      directory: true,
      multiple: false,
      title: 'Choose destination folder for exported copies',
    });
    if (typeof chosen === 'string') {
      setDestDir(chosen);
      setEditingPath(false);
    }
  };

  const showDynamicFilters = scope === 'tags_favs' || scope === 'favorites';
  const liveCount =
    showDynamicFilters && facets
      ? facets.totalMatches
      : scope === 'selected'
        ? selectedCount
        : scope === 'favorites'
          ? favoritesCount
          : currentViewCount;

  const canExport = Boolean(destDir.trim()) && !exporting && (liveCount > 0 || loadingFacets);
  const destFolderName = destDir.trim()
    ? destDir.trim().split(/[\\/]/).filter(Boolean).pop() || destDir.trim()
    : '';

  const handleSubmit = () => {
    if (!destDir.trim()) return;
    if (scope === 'selected' || scope === 'current_view') {
      onExportFiltered(
        {
          destinationDir: destDir.trim(),
          layout,
          preferredTags: chosenTags,
        },
        scope,
      );
      return;
    }
    onExportFiltered(
      {
        query: {
          status: 'active',
          includeTags: scope === 'tags_favs' ? chosenTags : [],
          includeTagsMode: tagMode,
          excludeTags: [],
          favoriteOnly: scope === 'favorites' ? true : favoriteOnly,
          dateFrom: useCalendar && dateFrom ? dateFrom : undefined,
          dateTo: useCalendar && dateTo ? dateTo : undefined,
        },
        destinationDir: destDir.trim(),
        layout,
        preferredTags: chosenTags,
      },
      scope,
    );
  };

  const scopeItems: Array<{
    id: ExportScope;
    label: string;
    sub: string;
    icon: typeof Tag;
    count?: number;
    disabled?: boolean;
  }> = [
    { id: 'tags_favs', label: 'Tags & Favorites', sub: 'Custom mix', icon: Sparkles },
    { id: 'favorites', label: 'Favorites', sub: 'Starred items', icon: Heart, count: favoritesCount, disabled: favoritesCount === 0 },
    { id: 'selected', label: 'Selected', sub: 'Active picks', icon: CheckSquare, count: selectedCount, disabled: selectedCount === 0 },
    { id: 'current_view', label: 'Current View', sub: 'Visible grid', icon: Eye, count: currentViewCount, disabled: currentViewCount === 0 },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Studio"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Native Studio Header */}
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-cv-text leading-tight">Export Studio</h2>
              <p className="text-[11px] text-cv-muted">
                Copy share-ready files to any folder — originals stay untouched
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-Pane Native Desktop Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          {/* Left Studio Rail: Source & Destination Well */}
          <aside className="sm:w-56 shrink-0 bg-cv-rail border-b sm:border-b-0 sm:border-r border-cv-border p-3 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-cv-muted">
                Source
              </div>
              {scopeItems.map((opt) => {
                const Icon = opt.icon;
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => setScope(opt.id)}
                    className={`w-full px-2.5 py-2 rounded-xl border border-transparent text-left flex items-center justify-between gap-2 transition disabled:opacity-40 ${
                      active
                        ? 'cv-nav-active'
                        : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated/60'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-[11px] font-semibold leading-tight truncate">
                          {opt.label}
                        </span>
                        <span className="block text-[9.5px] opacity-75 truncate">{opt.sub}</span>
                      </span>
                    </span>
                    {opt.count !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-full bg-cv-bg border border-cv-border/70 text-[9.5px] font-mono text-cv-text/80 shrink-0">
                        {opt.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Destination Folder Well */}
            <div className="space-y-1.5 pt-2 border-t border-cv-border/70">
              <div className="px-1 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-cv-muted">
                  Destination
                </span>
                {destDir && (
                  <button
                    type="button"
                    onClick={() => setEditingPath((v) => !v)}
                    title="Edit path manually"
                    className="p-0.5 rounded text-cv-muted hover:text-cv-text"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              {editingPath ? (
                <div className="space-y-1.5">
                  <input
                    autoFocus
                    type="text"
                    value={destDir}
                    onChange={(e) => setDestDir(e.target.value)}
                    onBlur={() => {
                      if (destDir.trim()) setEditingPath(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setEditingPath(false);
                    }}
                    placeholder="Paste folder path..."
                    className="w-full bg-cv-panel border border-cv-accent rounded-lg px-2 py-1.5 text-[11px] font-mono text-cv-text focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void pickFolder()}
                    className="w-full py-1.5 rounded-lg bg-cv-elevated hover:bg-cv-panel border border-cv-border text-[10.5px] font-medium text-cv-text flex items-center justify-center gap-1.5 transition"
                  >
                    <FolderOpen className="w-3 h-3" /> Choose Folder…
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void pickFolder()}
                  title={destDir || 'Choose destination folder'}
                  className={`w-full p-2.5 rounded-xl border text-left transition flex items-start gap-2 ${
                    destDir
                      ? 'bg-cv-panel border-emerald-500/40 hover:border-emerald-400'
                      : 'bg-cv-bg border-dashed border-cv-border hover:border-cv-accent/60'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      destDir
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-cv-elevated text-cv-muted'
                    }`}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-cv-text truncate">
                      {destDir ? destFolderName : 'Choose Folder…'}
                    </div>
                    <div className="text-[9.5px] text-cv-muted truncate font-mono">
                      {destDir ? destDir : 'Desktop, USB, or share'}
                    </div>
                  </div>
                </button>
              )}
            </div>
          </aside>

          {/* Right Configuration Stage */}
          <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5 text-xs bg-cv-bg/45">
            {/* Tag + Favorite Composer */}
            {scope === 'tags_favs' && (
              <section className="p-3.5 rounded-2xl bg-cv-panel border border-cv-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-cv-muted">
                      Include Filter
                    </span>
                    <button
                      type="button"
                      onClick={() => setFavoriteOnly((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition ${
                        favoriteOnly
                          ? 'bg-rose-500/15 border-rose-500/50 text-rose-400'
                          : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
                      }`}
                    >
                      <Heart className={`w-3 h-3 ${favoriteOnly ? 'fill-rose-500 text-rose-500' : ''}`} />
                      Favorites Only
                    </button>

                    {chosenTags.length >= 2 && (
                      <div className="inline-flex rounded-full bg-cv-bg border border-cv-border p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setTagMode('and')}
                          className={`px-2 py-0.5 rounded-full font-semibold transition ${
                            tagMode === 'and' ? 'bg-cv-accent text-white' : 'text-cv-muted'
                          }`}
                        >
                          ALL
                        </button>
                        <button
                          type="button"
                          onClick={() => setTagMode('or')}
                          className={`px-2 py-0.5 rounded-full font-semibold transition ${
                            tagMode === 'or' ? 'bg-cv-accent text-white' : 'text-cv-muted'
                          }`}
                        >
                          ANY
                        </button>
                      </div>
                    )}
                  </div>

                  {allTags.length > 6 && (
                    <div className="relative">
                      <Search className="w-3 h-3 text-cv-muted absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={tagSearch}
                        onChange={(e) => setTagSearch(e.target.value)}
                        placeholder="Filter tags..."
                        className="w-36 pl-6 pr-2 py-1 rounded-full bg-cv-bg border border-cv-border text-[11px] focus:outline-none focus:border-cv-accent"
                      />
                    </div>
                  )}
                </div>

                {allTags.length === 0 ? (
                  <div className="text-[11px] text-cv-muted py-1">
                    No tags created yet — toggle Favorites Only or pick a date range below.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                    {filteredTags.map((t) => {
                      const active = chosenTags.includes(t.name);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleTag(t.name)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] transition cv-chip-pop ${
                            active
                              ? 'text-white border-transparent font-semibold shadow-sm'
                              : 'bg-cv-bg border-cv-border text-cv-text hover:border-cv-accent/50'
                          }`}
                          style={active ? { backgroundColor: t.colorHex } : undefined}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: active ? '#fff' : t.colorHex }}
                          />
                          <span>{t.name}</span>
                          <span className={`text-[9px] font-mono ${active ? 'opacity-90' : 'text-cv-muted'}`}>
                            {t.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Date Scope Card */}
            {showDynamicFilters && (
              <section className="p-3.5 rounded-2xl bg-cv-panel border border-cv-border space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-cv-muted">
                    Date Scope
                  </span>
                  <div className="inline-flex items-center gap-0.5 bg-cv-bg border border-cv-border rounded-full p-0.5 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => {
                        setUseCalendar(false);
                        setDateFrom(null);
                        setDateTo(null);
                      }}
                      className={`px-2.5 py-0.5 rounded-full font-medium transition ${
                        !useCalendar
                          ? 'bg-cv-panel text-cv-text font-semibold shadow-sm'
                          : 'text-cv-muted hover:text-cv-text'
                      }`}
                    >
                      All Dates
                    </button>
                    <button
                      type="button"
                      onClick={() => setUseCalendar(true)}
                      className={`px-2.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1 transition ${
                        useCalendar
                          ? 'bg-cv-accent text-white font-semibold'
                          : 'text-cv-muted hover:text-cv-text'
                      }`}
                    >
                      <Calendar className="w-3 h-3" /> Range
                    </button>
                  </div>
                </div>

                {useCalendar && (
                  <CalendarRangePicker
                    dateFrom={dateFrom}
                    dateTo={dateTo}
                    activeDates={facets?.activeDates ?? []}
                    availableYears={availableYears}
                    compact
                    onChange={(f, t) => {
                      setDateFrom(f);
                      setDateTo(t);
                    }}
                  />
                )}
              </section>
            )}

            {/* Output Structure Cards */}
            <section className="space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-cv-muted px-0.5">
                Output Structure
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {LAYOUT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = layout === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLayout(opt.id)}
                      className={`p-3 rounded-2xl border text-left transition flex flex-col gap-2 ${
                        active
                          ? 'bg-cv-panel border-emerald-500/60 ring-2 ring-emerald-500/15 shadow-sm'
                          : 'bg-cv-panel/70 border-cv-border hover:border-cv-accent/45 hover:bg-cv-panel'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-cv-bg border border-cv-border/70 text-cv-muted'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-semibold text-cv-text leading-tight">
                              {opt.title}
                            </div>
                            <div className="text-[10px] text-cv-muted truncate">{opt.desc}</div>
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-cv-border'
                          }`}
                        >
                          {active && <Check className="w-2.5 h-2.5" />}
                        </span>
                      </div>
                      <div className="px-2 py-1.5 rounded-lg bg-cv-bg border border-cv-border/60 font-mono text-[9.5px] text-cv-muted leading-snug">
                        {opt.tree.map((line, i) => (
                          <div key={i} className={i === 1 ? 'text-cv-text/80' : ''}>
                            {line}
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Native Studio Footer */}
        <div className="px-5 py-3 border-t border-cv-border bg-cv-rail flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-[11px]">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            {loadingFacets ? (
              <span className="text-cv-muted">Counting matching files…</span>
            ) : (
              <span className="text-cv-text font-medium">
                <strong className="font-mono text-emerald-400">{liveCount.toLocaleString()}</strong> file(s) ready
                {facets && showDynamicFilters && (
                  <span className="text-cv-muted"> · {formatBytesCompact(facets.totalBytes)}</span>
                )}
                {useCalendar && (dateFrom || dateTo) && (
                  <span className="text-cv-muted"> · {formatDateRangeLabel(dateFrom, dateTo)}</span>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs rounded-xl bg-cv-panel border border-cv-border hover:border-cv-muted text-cv-text transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={handleSubmit}
              className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600 text-white hover:brightness-110 disabled:opacity-40 flex items-center gap-1.5 shadow-sm transition"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Exporting…' : `Export ${liveCount.toLocaleString()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
