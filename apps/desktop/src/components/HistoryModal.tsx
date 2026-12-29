import type {
  ColorLabel,
  LinkedFolder,
  PhotoFlag,
  PhotoRecord,
} from '@chronovault/contracts';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderMinus,
  FolderPlus,
  Heart,
  History,
  Link2,
  MousePointerClick,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Unlink,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoThumbUrl,
} from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { formatBytesCompact } from './DashboardView';
import { VideoPoster } from './VideoPoster';

export type ActionHistoryCategory =
  | 'tag'
  | 'favorite'
  | 'reject'
  | 'collection'
  | 'export'
  | 'folder'
  | 'delete'
  | 'rule';

export interface ActionHistoryItem {
  id?: number;
  fileName: string;
  relPath?: string;
  folder?: string;
  before?: string;
  after?: string;
  sizeBytes?: number;
}

export type ActionHistoryEntry = {
  id: string;
  timestamp: string;
  isoDate?: string;
  category?: ActionHistoryCategory;
  label: string;
  detail?: string;
  tagColorHex?: string;
  items?: ActionHistoryItem[];
  totalAffected?: number;
  exportDir?: string;
  undone: boolean;
  undoneAt?: string;
  reversible: boolean;
} & (
  | { kind: 'run'; runId: string }
  | {
      kind: 'curation';
      snapshots: Array<{ id: number; flag: PhotoFlag; rating: number; colorLabel: ColorLabel }>;
    }
  | { kind: 'tag_add'; photoIds: number[]; tag: string }
  | { kind: 'tag_remove'; photoIds: number[]; tag: string }
  | { kind: 'collection_add'; collectionId: number; collectionName: string; photoIds: number[] }
  | { kind: 'collection_remove'; collectionId: number; collectionName: string; photoIds: number[] }
  | { kind: 'delete_permanent'; deletedCount: number; freedBytes: number }
  | { kind: 'export'; exportedCount: number; destinationDir: string }
  | { kind: 'folder_link'; folderCount: number; addedCount: number }
  | { kind: 'folder_unlink'; folderName: string }
  | { kind: 'tag_manage'; fromTag: string; toTag: string }
);

interface HistoryModalProps {
  open: boolean;
  entries: ActionHistoryEntry[];
  undoingId: string | null;
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photosById: Map<number, PhotoRecord>;
  onUndoEntry: (entryId: string) => void;
  onSelectPhotos: (photoIds: number[]) => void;
  onOpenExportFolder: (dir: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

type FilterKey = 'all' | 'undoable' | 'tag' | 'favorite' | 'reject' | 'collection' | 'export' | 'delete';

const FILTER_PILLS: Array<{ id: FilterKey; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'undoable', label: 'Undoable' },
  { id: 'tag', label: 'Tags' },
  { id: 'favorite', label: 'Favorites' },
  { id: 'reject', label: 'Rejected' },
  { id: 'collection', label: 'Collections' },
  { id: 'export', label: 'Exports' },
  { id: 'delete', label: 'Deleted' },
];

function inferCategory(entry: ActionHistoryEntry): ActionHistoryCategory {
  if (entry.category) return entry.category;
  switch (entry.kind) {
    case 'tag_add':
    case 'tag_remove':
    case 'tag_manage':
      return 'tag';
    case 'collection_add':
    case 'collection_remove':
      return 'collection';
    case 'delete_permanent':
      return 'delete';
    case 'export':
      return 'export';
    case 'folder_link':
    case 'folder_unlink':
      return 'folder';
    case 'run':
      return 'rule';
    default: {
      const lower = entry.label.toLowerCase();
      if (lower.includes('fav')) return 'favorite';
      if (lower.includes('reject') || lower.includes('restore')) return 'reject';
      return 'rule';
    }
  }
}

function getEntryPhotoIds(entry: ActionHistoryEntry): number[] {
  if (entry.kind === 'delete_permanent') return [];
  const fromItems = (entry.items ?? [])
    .map((it) => it.id)
    .filter((id): id is number => typeof id === 'number');
  if (fromItems.length > 0) return Array.from(new Set(fromItems));
  if (entry.kind === 'tag_add' || entry.kind === 'tag_remove') return entry.photoIds;
  if (entry.kind === 'collection_add' || entry.kind === 'collection_remove') return entry.photoIds;
  if (entry.kind === 'curation') return entry.snapshots.map((s) => s.id);
  return [];
}

function renderEntryMedallion(entry: ActionHistoryEntry) {
  const cat = inferCategory(entry);
  if (cat === 'tag') {
    return (
      <div
        className="w-8 h-8 rounded-xl border border-cv-border flex items-center justify-center shrink-0"
        style={
          entry.tagColorHex
            ? { backgroundColor: `${entry.tagColorHex}22`, borderColor: `${entry.tagColorHex}55` }
            : undefined
        }
      >
        {entry.tagColorHex ? (
          <span
            className="w-3 h-3 rounded-full shadow-sm"
            style={{ backgroundColor: entry.tagColorHex }}
          />
        ) : (
          <Tag className="w-3.5 h-3.5 text-cv-accent" />
        )}
      </div>
    );
  }
  switch (cat) {
    case 'favorite':
      return (
        <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0 text-rose-400">
          <Heart className="w-3.5 h-3.5 fill-rose-400/35" />
        </div>
      );
    case 'reject':
      return (
        <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0 text-amber-400">
          <XCircle className="w-3.5 h-3.5" />
        </div>
      );
    case 'collection':
      return (
        <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0 text-sky-400">
          {entry.kind === 'collection_remove' ? (
            <FolderMinus className="w-3.5 h-3.5" />
          ) : (
            <FolderPlus className="w-3.5 h-3.5" />
          )}
        </div>
      );
    case 'export':
      return (
        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0 text-emerald-400">
          <Download className="w-3.5 h-3.5" />
        </div>
      );
    case 'folder':
      return (
        <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center shrink-0 text-indigo-400">
          {entry.kind === 'folder_unlink' ? (
            <Unlink className="w-3.5 h-3.5" />
          ) : (
            <Link2 className="w-3.5 h-3.5" />
          )}
        </div>
      );
    case 'delete':
      return (
        <div className="w-8 h-8 rounded-xl bg-rose-600/15 border border-rose-500/45 flex items-center justify-center shrink-0 text-rose-500">
          <Trash2 className="w-3.5 h-3.5" />
        </div>
      );
    default:
      return (
        <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0 text-amber-400">
          <Wand2 className="w-3.5 h-3.5" />
        </div>
      );
  }
}

function getDateGroupLabel(entry: ActionHistoryEntry): string {
  const iso = entry.isoDate;
  if (!iso) {
    // Fallback to date portion before " · " if legacy entry
    if (entry.timestamp.includes(' · ')) {
      return entry.timestamp.split(' · ')[0] || 'Earlier';
    }
    return 'This Session';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const entryStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - entryStart) / 86_400_000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function HistoryModal({
  open,
  entries,
  undoingId,
  vaultRoot,
  linkedFolders,
  photosById,
  onUndoEntry,
  onSelectPhotos,
  onOpenExportFolder,
  onClearHistory,
  onClose,
}: HistoryModalProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [searchText, setSearchText] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter === 'undoable' && (entry.undone || !entry.reversible)) return false;
      if (filter !== 'all' && filter !== 'undoable' && inferCategory(entry) !== filter) {
        return false;
      }
      if (!q) return true;
      if (entry.label.toLowerCase().includes(q)) return true;
      if (entry.detail?.toLowerCase().includes(q)) return true;
      if (entry.exportDir?.toLowerCase().includes(q)) return true;
      if (
        (entry.items ?? []).some(
          (it) =>
            it.fileName.toLowerCase().includes(q) ||
            it.folder?.toLowerCase().includes(q) ||
            it.relPath?.toLowerCase().includes(q),
        )
      ) {
        return true;
      }
      return false;
    });
  }, [entries, filter, searchText]);

  const grouped = useMemo(() => {
    const groups: Array<{ label: string; entries: ActionHistoryEntry[] }> = [];
    for (const entry of filtered) {
      const label = getDateGroupLabel(entry);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.entries.push(entry);
      } else {
        groups.push({ label, entries: [entry] });
      }
    }
    return groups;
  }, [filtered]);

  if (!open) return null;

  const undoableCount = entries.filter((e) => !e.undone && e.reversible).length;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Action History"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-cv-panel border border-cv-border cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-cv-rail border-b border-cv-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-cv-accent/15 border border-cv-accent/35 flex items-center justify-center text-cv-accent shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-cv-text flex items-center gap-2">
                Action History
                <span className="px-1.5 py-0.5 rounded-full bg-cv-bg border border-cv-border text-[9.5px] font-mono text-cv-muted">
                  Saved in vault
                </span>
              </h2>
              <div className="text-[11px] text-cv-muted truncate">
                {todayLabel} · Click any entry to inspect thumbnails, files &amp; before/after details
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {entries.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1 bg-rose-500/10 border border-rose-500/35 rounded-lg px-2 py-1 text-[10.5px]">
                  <span className="text-rose-400 font-medium">Clear log?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                      setExpandedId(null);
                    }}
                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-semibold hover:bg-rose-500"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-1.5 py-0.5 rounded bg-cv-panel border border-cv-border text-cv-muted hover:text-cv-text"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border hover:border-rose-400/60 text-cv-muted hover:text-rose-400 text-[10.5px] font-medium transition"
                  title="Clear only the history log (photos and tags are never touched)"
                >
                  Clear Log
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Filter Rail */}
        <div className="px-5 py-2.5 border-b border-cv-border bg-cv-panel space-y-2 shrink-0 text-[11px]">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-cv-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search actions, tags, filenames, or folders..."
                className="w-full bg-cv-bg border border-cv-border rounded-xl pl-8 pr-8 py-1.5 text-[11.5px] text-cv-text placeholder:text-cv-muted focus:outline-none focus:border-cv-accent"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <span className="text-[10px] text-cv-muted shrink-0 hidden sm:inline">
              <kbd className="px-1 rounded bg-cv-bg border border-cv-border">Ctrl+H</kbd>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {FILTER_PILLS.map((p) => {
              const active = filter === p.id;
              const label =
                p.id === 'all'
                  ? `All (${entries.length})`
                  : p.id === 'undoable'
                    ? `Undoable (${undoableCount})`
                    : p.label;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFilter(p.id)}
                  className={`px-2.5 py-0.5 rounded-full border text-[10.5px] transition ${
                    active
                      ? 'bg-cv-accent border-cv-accent text-white font-semibold'
                      : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text hover:border-cv-accent/45'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Date-Grouped Timeline */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-cv-bg/40 p-4 space-y-4">
          {grouped.length === 0 ? (
            <div className="py-14 text-center text-xs text-cv-muted space-y-1.5">
              <History className="w-7 h-7 mx-auto opacity-40" />
              <div className="font-semibold text-cv-text/80">
                {entries.length === 0 ? 'No actions recorded yet' : 'No matching history entries'}
              </div>
              <p className="text-[11px]">
                {entries.length === 0
                  ? 'Tag, favorite, reject, export, link folders, or delete rejected files to build your audit timeline.'
                  : 'Try clearing the search query or picking another category filter.'}
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <section key={group.label} className="space-y-2">
                <div className="sticky top-0 z-10 flex items-center justify-between px-1 py-1 bg-cv-bg/85 backdrop-blur-sm">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cv-muted">
                    {group.label}
                  </span>
                  <span className="text-[10px] font-mono text-cv-muted">
                    {group.entries.length} action{group.entries.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {group.entries.map((entry) => {
                    const isExpanded = expandedId === entry.id;
                    const entryPhotoIds = getEntryPhotoIds(entry);
                    const existingPhotos = entryPhotoIds
                      .map((id) => photosById.get(id))
                      .filter((p): p is PhotoRecord => Boolean(p));
                    const previewThumbs = existingPhotos.slice(0, 6);
                    const itemsList = entry.items ?? [];
                    const totalCount = entry.totalAffected ?? (itemsList.length || entryPhotoIds.length);
                    const hasDetails =
                      itemsList.length > 0 ||
                      previewThumbs.length > 0 ||
                      Boolean(entry.exportDir) ||
                      Boolean(entry.detail);

                    return (
                      <div
                        key={entry.id}
                        className={`rounded-2xl border overflow-hidden transition ${
                          entry.undone
                            ? 'bg-cv-panel/60 border-cv-border/60 opacity-75'
                            : isExpanded
                              ? 'bg-cv-panel border-cv-accent/55 shadow-sm'
                              : 'bg-cv-panel border-cv-border hover:border-cv-accent/35'
                        }`}
                      >
                        {/* Row Header */}
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId((prev) => (prev === entry.id ? null : entry.id))
                            }
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                          >
                            {renderEntryMedallion(entry)}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`text-xs font-semibold text-cv-text truncate ${
                                    entry.undone ? 'line-through opacity-80' : ''
                                  }`}
                                >
                                  {entry.label}
                                </span>
                                {hasDetails && (
                                  <span className="text-cv-muted shrink-0">
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-cv-muted flex flex-wrap items-center gap-1.5 mt-0.5">
                                <span className="font-mono px-1.5 py-0.5 rounded bg-cv-bg border border-cv-border/70 text-[9.5px] text-cv-text/80">
                                  {entry.timestamp}
                                </span>
                                {entry.detail && (
                                  <span className="truncate max-w-[260px]">{entry.detail}</span>
                                )}
                                {totalCount > 0 && !entry.detail?.includes(String(totalCount)) && (
                                  <span className="text-[9.5px] font-mono opacity-80">
                                    · {totalCount} item{totalCount === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          {/* Row Actions */}
                          <div className="shrink-0 flex items-center gap-1.5">
                            {existingPhotos.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onSelectPhotos(existingPhotos.map((p) => p.id))}
                                title="Highlight these photos in the grid"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cv-bg border border-cv-border hover:border-cv-accent text-[10.5px] font-medium text-cv-text transition"
                              >
                                <MousePointerClick className="w-3 h-3 text-cv-accent" />
                                <span className="hidden sm:inline">Select</span>
                              </button>
                            )}

                            {entry.exportDir && (
                              <button
                                type="button"
                                onClick={() => onOpenExportFolder(entry.exportDir!)}
                                title={entry.exportDir}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/25 text-[10.5px] font-semibold transition"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span className="hidden sm:inline">Open</span>
                              </button>
                            )}

                            {entry.undone ? (
                              <span
                                className="px-2 py-0.5 rounded-full bg-cv-elevated text-cv-muted text-[9.5px] font-medium whitespace-nowrap"
                                title={entry.undoneAt ? `Undone at ${entry.undoneAt}` : 'Undone'}
                              >
                                Undone{entry.undoneAt ? ` · ${entry.undoneAt.split(' · ').pop()}` : ''}
                              </span>
                            ) : !entry.reversible ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/12 border border-rose-500/35 text-rose-400 text-[9.5px] font-medium">
                                {entry.kind === 'delete_permanent' ? 'Permanent' : 'Logged'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={undoingId !== null}
                                onClick={() => onUndoEntry(entry.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-bg border border-cv-border hover:border-cv-accent hover:text-cv-accent text-[10.5px] font-semibold transition disabled:opacity-40"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {undoingId === entry.id ? 'Undoing…' : 'Undo'}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Expandable Details Drawer */}
                        {isExpanded && (
                          <div className="px-3.5 pb-3.5 pt-2 border-t border-cv-border/70 bg-cv-bg/55 space-y-2.5 text-[11px]">
                            {/* Mini Thumbnail Strip */}
                            {previewThumbs.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {previewThumbs.map((p) => {
                                  const isVid = isVideoPhoto(p);
                                  return (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => onSelectPhotos([p.id])}
                                      title={`${p.fileName} — click to select in grid`}
                                      className="w-11 h-11 rounded-lg overflow-hidden border border-cv-border hover:border-cv-accent bg-black/30 shrink-0 transition"
                                    >
                                      {isVid ? (
                                        <VideoPoster photo={p} compact />
                                      ) : (
                                        <img
                                          src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, true, 120)}
                                          alt={p.fileName}
                                          loading="lazy"
                                          decoding="async"
                                          onError={(e) => {
                                            const img = e.currentTarget;
                                            if (img.dataset.fallbackStage !== 'full') {
                                              img.dataset.fallbackStage = 'full';
                                              img.src = resolvePhotoFullUrl(vaultRoot, p, linkedFolders);
                                              return;
                                            }
                                            if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
                                          }}
                                          className="w-full h-full object-cover"
                                        />
                                      )}
                                    </button>
                                  );
                                })}
                                {totalCount > previewThumbs.length && (
                                  <div className="w-11 h-11 rounded-lg border border-dashed border-cv-border bg-cv-panel flex items-center justify-center text-[10px] font-mono text-cv-muted">
                                    +{totalCount - previewThumbs.length}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Export Destination Info */}
                            {entry.exportDir && (
                              <div className="px-2.5 py-2 rounded-xl bg-cv-panel border border-emerald-500/30 flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-cv-text truncate" title={entry.exportDir}>
                                  {entry.exportDir}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onOpenExportFolder(entry.exportDir!)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold shrink-0 hover:brightness-110"
                                >
                                  <ExternalLink className="w-3 h-3" /> Open Folder
                                </button>
                              </div>
                            )}

                            {/* Affected Files Receipt List */}
                            {itemsList.length > 0 && (
                              <div className="rounded-xl border border-cv-border bg-cv-panel overflow-hidden max-h-44 overflow-y-auto divide-y divide-cv-border/60">
                                {itemsList.map((it, idx) => (
                                  <div
                                    key={`${entry.id}-it-${idx}`}
                                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]"
                                  >
                                    <div className="min-w-0 flex items-center gap-2">
                                      <span className="font-mono text-cv-text truncate max-w-[210px]" title={it.relPath || it.fileName}>
                                        {it.fileName}
                                      </span>
                                      {it.folder && (
                                        <span className="px-1.5 py-0.5 rounded bg-cv-bg border border-cv-border/60 text-[9.5px] text-cv-muted truncate max-w-[140px]">
                                          {it.folder}
                                        </span>
                                      )}
                                    </div>
                                    <div className="shrink-0 flex items-center gap-2 text-[9.5px]">
                                      {(it.before || it.after) && (
                                        <span className="inline-flex items-center gap-1 text-cv-muted font-medium">
                                          {it.before && <span>{it.before}</span>}
                                          {it.before && it.after && <ArrowRight className="w-2.5 h-2.5" />}
                                          {it.after && <span className="text-cv-text">{it.after}</span>}
                                        </span>
                                      )}
                                      {typeof it.sizeBytes === 'number' && it.sizeBytes > 0 && (
                                        <span className="font-mono text-cv-muted">
                                          {formatBytesCompact(it.sizeBytes)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                                {totalCount > itemsList.length && (
                                  <div className="px-2.5 py-1.5 text-[10px] text-cv-muted text-center bg-cv-bg/60">
                                    …and {totalCount - itemsList.length} more item(s)
                                  </div>
                                )}
                              </div>
                            )}

                            {entry.undone && entry.undoneAt && (
                              <div className="text-[10px] text-cv-muted">
                                Reverted on <span className="font-mono">{entry.undoneAt}</span>
                              </div>
                            )}

                            {!hasDetails && (
                              <div className="text-[10.5px] text-cv-muted">No extra item details recorded.</div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
