import type {
  CollectionInfo,
  FolderNode,
  TagInfo,
  TagMatchMode,
} from '@chronovault/contracts';
import {
  AlertTriangle,
  Calendar,
  CopyCheck,
  Download,
  Film,
  Filter,
  Folder,
  FolderHeart,
  Heart,
  Link2,
  Loader2,
  Menu,
  Monitor,
  MoreVertical,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../utils/i18n';

export type QuickFilterKind = 'favorites' | 'videos' | 'screenshots' | 'untagged' | 'blurry_dark';

interface TopBarProps {
  queryText: string;
  onQueryChange: (val: string) => void;
  tagMatchMode: TagMatchMode;
  showTagLogic: boolean;
  onToggleTagMatchMode: () => void;
  scanning: boolean;
  undoing: boolean;
  canUndo: boolean;
  showFilterBar: boolean;
  searchStudioOpen: boolean;
  activeFilterCount: number;
  allTags: TagInfo[];
  folders: FolderNode[];
  collections: CollectionInfo[];
  availableYears: number[];
  includeTags: string[];
  onPickTag: (tagName: string) => void;
  onPickFolder: (folderPath: string) => void;
  onPickCollection: (col: CollectionInfo) => void;
  onPickYear: (year: number) => void;
  onQuickFilter: (kind: QuickFilterKind) => void;
  onToggleFilterBar: () => void;
  onToggleSearchStudio: () => void;
  onOpenAddPhotos: () => void;
  onScan: () => void;
  onOpenSmartRules: () => void;
  onOpenDedupe: () => void;
  onOpenExport: () => void;
  onUndo: () => void;
  isMobile?: boolean;
  mobileUiMode?: 'simple' | 'full';
  onToggleMobileUiMode?: () => void;
  inspectorOpen?: boolean;
  onToggleSidebar?: () => void;
  onToggleInspector?: () => void;
}

interface SuggestionItem {
  key: string;
  kind: 'tag' | 'folder' | 'collection' | 'year' | 'quick';
  label: string;
  meta?: string;
  colorHex?: string;
  onSelect: () => void;
}

const QUICK_JUMPS: Array<{
  kind: QuickFilterKind;
  label: string;
  icon: typeof Heart;
  tone: string;
}> = [
  { kind: 'favorites', label: 'Favorites', icon: Heart, tone: 'text-rose-400' },
  { kind: 'videos', label: 'Videos', icon: Film, tone: 'text-sky-400' },
  { kind: 'screenshots', label: 'Screenshots', icon: Monitor, tone: 'text-cyan-400' },
  { kind: 'untagged', label: 'Untagged', icon: Tag, tone: 'text-amber-400' },
  { kind: 'blurry_dark', label: 'Blurry / Dark', icon: AlertTriangle, tone: 'text-rose-400' },
];

export function TopBar({
  queryText,
  onQueryChange,
  tagMatchMode,
  showTagLogic,
  onToggleTagMatchMode,
  scanning,
  undoing,
  canUndo,
  showFilterBar,
  searchStudioOpen,
  activeFilterCount,
  allTags,
  folders,
  collections,
  availableYears,
  includeTags,
  onPickTag,
  onPickFolder,
  onPickCollection,
  onPickYear,
  onQuickFilter,
  onToggleFilterBar,
  onToggleSearchStudio,
  onOpenAddPhotos,
  onScan,
  onOpenSmartRules,
  onOpenDedupe,
  onOpenExport,
  onUndo,
  isMobile = false,
  mobileUiMode = 'simple',
  onToggleMobileUiMode,
  inspectorOpen = false,
  onToggleSidebar,
  onToggleInspector,
}: TopBarProps) {
  const { t } = useI18n();
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const mobileToolsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!mobileToolsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!mobileToolsRef.current?.contains(e.target as Node)) {
        setMobileToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [mobileToolsOpen]);

  // Close suggestion popover on outside click
  useEffect(() => {
    if (!suggestOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!capsuleRef.current?.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [suggestOpen]);

  const trimmed = queryText.trim().toLowerCase();

  const suggestions = useMemo<SuggestionItem[]>(() => {
    if (!suggestOpen) return [];
    const items: SuggestionItem[] = [];

    if (!trimmed) {
      return [];
    }

    // Matching Tags
    const tagMatches = allTags
      .filter((t) => t.name.toLowerCase().includes(trimmed))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 6);
    for (const t of tagMatches) {
      items.push({
        key: `tag-${t.id}`,
        kind: 'tag',
        label: t.name,
        meta: `${t.count}`,
        colorHex: t.colorHex,
        onSelect: () => {
          onPickTag(t.name);
          onQueryChange('');
          setSuggestOpen(false);
          inputRef.current?.blur();
        },
      });
    }

    // Matching Collections
    const colMatches = collections
      .filter((c) => c.name.toLowerCase().includes(trimmed))
      .slice(0, 4);
    for (const c of colMatches) {
      items.push({
        key: `col-${c.id}`,
        kind: 'collection',
        label: c.name,
        meta: `${c.count}`,
        onSelect: () => {
          onPickCollection(c);
          onQueryChange('');
          setSuggestOpen(false);
          inputRef.current?.blur();
        },
      });
    }

    // Matching Folders / Subfolders
    const folderMatches = folders
      .filter((f) => f.path !== '.' && f.path.toLowerCase().includes(trimmed))
      .slice(0, 5);
    for (const f of folderMatches) {
      const display = f.path.replace(/^@link\/[^/]+\/?/, '') || f.path;
      items.push({
        key: `fld-${f.path}`,
        kind: 'folder',
        label: display,
        meta: `${f.count}`,
        onSelect: () => {
          onPickFolder(f.path);
          onQueryChange('');
          setSuggestOpen(false);
          inputRef.current?.blur();
        },
      });
    }

    // Matching Years
    if (/^\d{2,4}$/.test(trimmed)) {
      const yearMatches = availableYears
        .filter((y) => String(y).includes(trimmed))
        .slice(0, 4);
      for (const y of yearMatches) {
        items.push({
          key: `yr-${y}`,
          kind: 'year',
          label: `Year ${y}`,
          onSelect: () => {
            onPickYear(y);
            onQueryChange('');
            setSuggestOpen(false);
            inputRef.current?.blur();
          },
        });
      }
    }

    // Matching Quick Jumps
    for (const qj of QUICK_JUMPS) {
      if (qj.label.toLowerCase().includes(trimmed)) {
        items.push({
          key: `qk-${qj.kind}`,
          kind: 'quick',
          label: qj.label,
          onSelect: () => {
            onQuickFilter(qj.kind);
            onQueryChange('');
            setSuggestOpen(false);
            inputRef.current?.blur();
          },
        });
      }
    }

    return items;
  }, [
    allTags,
    availableYears,
    collections,
    folders,
    onPickCollection,
    onPickFolder,
    onPickTag,
    onPickYear,
    onQueryChange,
    onQuickFilter,
    suggestOpen,
    trimmed,
  ]);

  const topTags = useMemo(() => {
    return [...allTags]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [allTags]);

  useEffect(() => {
    setActiveIdx(-1);
  }, [trimmed, suggestOpen]);

  return (
    <header className={`${isMobile ? 'min-h-[3.5rem] cv-pt-safe px-3 py-1.5 bg-cv-panel/95 backdrop-blur-md' : 'min-h-[3.25rem] px-2.5 py-1.5 bg-cv-panel'} shrink-0 border-b border-cv-border flex ${isMobile ? 'flex-nowrap' : 'flex-wrap'} items-center gap-2 min-w-0 relative z-20`}>
      {isMobile && onToggleSidebar && (
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Open navigation menu"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-cv-bg border border-cv-border text-cv-text hover:border-cv-accent transition shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}
      {/* Primary CTA: Link Folders (on mobile this lives in the thumb-friendly Bottom Nav & overflow menu) */}
      {!isMobile && (
        <button
          onClick={onOpenAddPhotos}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-xl bg-cv-accent hover:brightness-110 text-white shrink-0 transition shadow-sm"
          title="Link or unlink folders in place — indexes photos without copying or moving files"
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Link Folders</span>
        </button>
      )}

      {/* Unified Smart Search + Search Studio Capsule (ZERO gap!) */}
      <div ref={capsuleRef} className={`relative flex-1 ${isMobile ? 'min-w-0' : 'min-w-[230px] max-w-[490px]'}`}>
        <div
          className={`flex items-stretch ${isMobile ? 'rounded-full h-11' : 'rounded-xl'} border bg-cv-bg overflow-hidden transition shadow-sm ${
            suggestOpen || searchStudioOpen
              ? 'border-cv-accent ring-2 ring-cv-accent/15'
              : 'border-cv-border hover:border-cv-accent/55'
          }`}
        >
          {/* Search Input Segment */}
          <div className="relative flex-1 min-w-0 flex items-center">
            <Search className="w-3.5 h-3.5 text-cv-muted absolute left-2.5 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={queryText}
              onFocus={() => setSuggestOpen(true)}
              onChange={(e) => {
                onQueryChange(e.target.value);
                if (!suggestOpen) setSuggestOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSuggestOpen(false);
                  inputRef.current?.blur();
                } else if (e.key === 'ArrowDown' && suggestions.length > 0) {
                  e.preventDefault();
                  setActiveIdx((i) => (i + 1) % suggestions.length);
                } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
                  e.preventDefault();
                  setActiveIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
                } else if (e.key === 'Enter' && activeIdx >= 0 && suggestions[activeIdx]) {
                  e.preventDefault();
                  suggestions[activeIdx].onSelect();
                } else if (e.key === 'Enter') {
                  setSuggestOpen(false);
                }
              }}
              placeholder="Search tags, folders, years, or type..."
              className="w-full bg-transparent pl-8 pr-12 py-1.5 text-xs text-cv-text placeholder:text-cv-muted focus:outline-none"
            />
            <div className="absolute right-1.5 flex items-center gap-1">
              {queryText && (
                <button
                  type="button"
                  onClick={() => {
                    onQueryChange('');
                    inputRef.current?.focus();
                  }}
                  title="Clear search"
                  className="p-0.5 rounded-full text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
              {showTagLogic && (
                <button
                  type="button"
                  onClick={onToggleTagMatchMode}
                  title="Match ALL selected tags (AND) or ANY tag (OR)"
                  className="px-1.5 py-0.5 text-[9px] font-bold rounded-md bg-cv-elevated border border-cv-border text-cv-accent hover:border-cv-accent"
                >
                  {tagMatchMode.toUpperCase()}
                </button>
              )}
            </div>
          </div>

          {/* Hairline divider + Attached Search Studio Button (Desktop only — hidden on mobile for clean search bar) */}
          {!isMobile && (
            <button
              type="button"
              onClick={() => {
                setSuggestOpen(false);
                onToggleSearchStudio();
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold border-l transition shrink-0 ${
                searchStudioOpen
                  ? 'bg-cv-accent border-cv-accent text-white'
                  : 'bg-cv-accent/12 border-cv-border text-cv-accent hover:bg-cv-accent/22'
              }`}
              title="Open Interactive Search Studio (visual tags, Favorites, media types & calendar)"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Search Studio</span>
              {activeFilterCount > 0 && (
                <span
                  className={`px-1.5 rounded-full text-[9px] font-bold font-mono ${
                    searchStudioOpen ? 'bg-white/25 text-white' : 'bg-cv-accent text-white'
                  }`}
                >
                  {activeFilterCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Instant Visual Suggestions Popover */}
        {suggestOpen && !searchStudioOpen && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-2xl bg-cv-panel/95 cv-studio-frost cv-surface-sheen border border-cv-border overflow-hidden text-xs cv-toast-in">
            {!trimmed ? (
              <div className="p-3 space-y-3">
                {/* Quick Visual Jumps */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted px-0.5">
                    Quick Jumps
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_JUMPS.map((qj) => {
                      const Icon = qj.icon;
                      return (
                        <button
                          key={qj.kind}
                          type="button"
                          onClick={() => {
                            onQuickFilter(qj.kind);
                            setSuggestOpen(false);
                            inputRef.current?.blur();
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cv-bg border border-cv-border hover:border-cv-accent/60 hover:bg-cv-elevated text-[11px] font-medium text-cv-text transition"
                        >
                          <Icon className={`w-3 h-3 ${qj.tone}`} />
                          <span>{qj.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Top Tags */}
                {topTags.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted px-0.5">
                      Popular Tags
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {topTags.map((t) => {
                        const active = includeTags.includes(t.name);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              onPickTag(t.name);
                              setSuggestOpen(false);
                              inputRef.current?.blur();
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] transition ${
                              active
                                ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                                : 'bg-cv-bg border-cv-border text-cv-text hover:border-cv-accent/60'
                            }`}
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
                  </div>
                )}

                <div className="pt-2 border-t border-cv-border/70 flex items-center justify-between text-[10px] text-cv-muted">
                  <span>Start typing any tag, folder, collection, or year — no filenames needed</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSuggestOpen(false);
                      onToggleSearchStudio();
                    }}
                    className="text-cv-accent font-semibold hover:underline shrink-0 ml-2"
                  >
                    Visual Builder →
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-2 space-y-1 max-h-72 overflow-y-auto">
                {suggestions.length === 0 ? (
                  <div className="px-3 py-3 text-[11px] text-cv-muted">
                    No matching tags, folders, or collections for <strong className="text-cv-text">“{queryText}”</strong>.
                    <div className="mt-0.5 text-[10px]">Press <kbd className="px-1 rounded bg-cv-bg border border-cv-border">Enter</kbd> to search filenames &amp; paths directly.</div>
                  </div>
                ) : (
                  suggestions.map((s, idx) => (
                    <button
                      key={s.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={s.onSelect}
                      className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition ${
                        idx === activeIdx
                          ? 'bg-cv-accent/15 text-cv-text'
                          : 'hover:bg-cv-elevated/80 text-cv-text'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {s.kind === 'tag' && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: s.colorHex || '#3b82f6' }}
                          />
                        )}
                        {s.kind === 'folder' && <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                        {s.kind === 'collection' && <FolderHeart className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                        {s.kind === 'year' && <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        {s.kind === 'quick' && <Sparkles className="w-3.5 h-3.5 text-cv-accent shrink-0" />}
                        <span className="truncate font-medium">{s.label}</span>
                        <span className="text-[9px] uppercase tracking-wider text-cv-muted shrink-0">
                          {s.kind === 'tag'
                            ? 'Tag'
                            : s.kind === 'folder'
                              ? 'Folder'
                              : s.kind === 'collection'
                                ? 'Collection'
                                : s.kind === 'year'
                                  ? 'Year'
                                  : 'Filter'}
                        </span>
                      </span>
                      {s.meta && (
                        <span className="text-[10px] font-mono text-cv-muted shrink-0">{s.meta}</span>
                      )}
                    </button>
                  ))
                )}
                <div className="px-2.5 pt-1.5 pb-0.5 border-t border-cv-border/60 text-[10px] text-cv-muted flex items-center justify-between">
                  <span>
                    <kbd className="px-1 rounded bg-cv-bg border border-cv-border">↑↓</kbd> navigate ·{' '}
                    <kbd className="px-1 rounded bg-cv-bg border border-cv-border">Enter</kbd> select
                  </span>
                  <span>
                    Or keep text to match filenames/paths
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right-Side Segmented Action Groups (Desktop) OR Native Android Controls (Mobile) */}
      {isMobile ? (
        <div ref={mobileToolsRef} className="relative flex items-center gap-1.5 shrink-0">
          {onToggleMobileUiMode && (
            <button
              type="button"
              onClick={onToggleMobileUiMode}
              title={
                mobileUiMode === 'simple'
                  ? 'Simple Mode active — tap to switch to Full Mode'
                  : 'Full Mode active — tap to switch to Simple Mode'
              }
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold transition shrink-0 ${
                mobileUiMode === 'simple'
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-sky-500/15 border-sky-500/45 text-sky-300'
              }`}
            >
              {mobileUiMode === 'simple' ? t('mode.simple') : t('mode.full')}
            </button>
          )}
          {mobileUiMode === 'full' && (
            <>
              <button
                type="button"
                onClick={onToggleFilterBar}
                aria-label="Toggle filters"
                className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border transition ${
                  showFilterBar || activeFilterCount > 0
                    ? 'bg-cv-accent/15 border-cv-accent/50 text-cv-accent'
                    : 'bg-cv-bg border-cv-border text-cv-text'
                }`}
              >
                <Filter className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setMobileToolsOpen((v) => !v)}
                aria-label="More tools"
                className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border transition ${
                  mobileToolsOpen
                    ? 'bg-cv-accent border-cv-accent text-white'
                    : 'bg-cv-bg border-cv-border text-cv-text'
                }`}
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </>
          )}
          {mobileToolsOpen && (
            <div className="absolute right-0 top-[calc(100%+6px)] w-52 rounded-2xl bg-cv-panel border border-cv-border shadow-2xl py-1.5 text-xs z-50">
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onScan();
                }}
                disabled={scanning}
                className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated disabled:opacity-50"
              >
                {scanning ? (
                  <Loader2 className="w-4 h-4 animate-spin text-cv-accent" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-cv-muted" />
                )}
                <span>{scanning ? 'Scanning…' : 'Scan Folders Now'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onOpenSmartRules();
                }}
                className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated text-amber-300"
              >
                <Wand2 className="w-4 h-4" />
                <span>Auto-Tag Rules</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onOpenDedupe();
                }}
                className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated text-sky-300"
              >
                <CopyCheck className="w-4 h-4" />
                <span>Duplicates &amp; Similar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onOpenExport();
                }}
                className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated text-emerald-300"
              >
                <Download className="w-4 h-4" />
                <span>Export Photos…</span>
              </button>
              {canUndo && (
                <button
                  type="button"
                  disabled={undoing}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onUndo();
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated text-amber-300 border-t border-cv-border/60 mt-1 pt-2.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Undo Last Action</span>
                </button>
              )}
              {onToggleInspector && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onToggleInspector();
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-cv-elevated border-t border-cv-border/60 mt-1 pt-2.5"
                >
                  <PanelRight className="w-4 h-4 text-cv-muted" />
                  <span>{inspectorOpen ? 'Hide Details Panel' : 'Show Details Panel'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-1.5 ml-auto min-w-0">
        {/* Group 1: Quick Filter Bar & Auto-Tag */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-cv-bg border border-cv-border shadow-sm">
          <button
            onClick={onToggleFilterBar}
            className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg transition ${
              showFilterBar
                ? 'bg-cv-accent/15 text-cv-accent font-semibold'
                : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
            }`}
            title="Show/Hide quick filter bar"
          >
            <Filter className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Filters</span>
          </button>

          <button
            onClick={onOpenSmartRules}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg text-amber-200 hover:bg-amber-500/20 transition"
            title="Auto-tag & mark photos using smart rules (never moves files)"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Auto-Tag</span>
          </button>
        </div>

        {/* Group 2: Tools & Maintenance */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-cv-bg border border-cv-border shadow-sm">
          <button
            onClick={onOpenDedupe}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg text-cv-text hover:bg-cv-elevated transition"
            title="Review exact & similar duplicates and mark extras as Rejected (never deletes files)"
          >
            <CopyCheck className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden xl:inline">Duplicates</span>
          </button>

          <button
            onClick={onOpenExport}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg text-emerald-300 hover:bg-emerald-500/15 transition"
            title="Copy selected or filtered photos to any folder without moving originals"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export</span>
          </button>

          <button
            onClick={onScan}
            disabled={scanning}
            aria-label="Scan linked folders now"
            className={`p-1.5 rounded-lg transition disabled:opacity-60 ${
              scanning
                ? 'bg-cv-accent/20 text-cv-accent'
                : 'text-cv-muted hover:bg-cv-elevated hover:text-cv-accent'
            }`}
            title="Force scan linked folders now (also auto-scans quietly in background)"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {canUndo && (
          <button
            onClick={onUndo}
            disabled={undoing}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-xl bg-amber-500/20 border border-amber-500/45 text-amber-200 hover:bg-amber-500/30 transition shrink-0 shadow-sm"
            title="Undo last action (Ctrl+Z)"
          >
            {undoing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>Undo</span>
          </button>
        )}
        {isMobile && onToggleInspector && (
          <button
            type="button"
            onClick={onToggleInspector}
            aria-label="Toggle photo details inspector"
            className={`p-2 rounded-xl border transition shrink-0 ${
              inspectorOpen
                ? 'bg-cv-accent border-cv-accent text-white'
                : 'bg-cv-bg border-cv-border text-cv-text hover:border-cv-accent'
            }`}
          >
            <PanelRight className="w-4 h-4" />
          </button>
        )}
      </div>
      )}
    </header>
  );
}
