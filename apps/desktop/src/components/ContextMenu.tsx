import type {
  CollectionInfo,
  ColorLabel,
  PhotoFlag,
  PhotoRecord,
  TagInfo,
} from '@chronovault/contracts';
import {
  CheckSquare,
  Columns2,
  Download,
  Flag,
  FolderOpen,
  GitMerge,
  Heart,
  Layers,
  LayoutGrid,
  Link2,
  Maximize,
  Pencil,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  COLOR_LABEL_META,
  FOLDER_ICON_OPTIONS,
  getColorLabelName,
} from '../utils/curationMeta';
import type { ColorLabelNames, FolderIconKey } from '../utils/settings';
import { TagInput } from './TagInput';

export type ContextMenuTarget =
  | { kind: 'photo'; photoIds: number[]; relPath?: string; isQuarantined?: boolean }
  | { kind: 'canvas' }
  | { kind: 'tag'; tag: TagInfo }
  | { kind: 'folder'; folderPath: string; label: string }
  | { kind: 'collection'; collection: CollectionInfo }
  | { kind: 'link'; linkId: string; label: string };

interface ContextMenuProps {
  x: number;
  y: number;
  target: ContextMenuTarget;
  selectedPhotos?: PhotoRecord[];
  allTags: TagInfo[];
  collections: CollectionInfo[];
  readOnly: boolean;
  activeCollection?: CollectionInfo | null;
  colorLabelNames?: ColorLabelNames;
  folderIcons?: Record<string, FolderIconKey>;
  onClose: () => void;
  onCurate: (ids: number[], patch: { flag?: PhotoFlag; rating?: number; colorLabel?: ColorLabel }) => void;
  onAddTag: (ids: number[], tag: string) => void;
  onAddToCollection: (collectionId: number, ids: number[]) => void;
  onRemoveFromCollection?: (collectionId: number, ids: number[]) => void;
  onDeleteRejectedSelected?: (ids: number[]) => void;
  onExportSelected: (ids: number[]) => void;
  onSetView: (view: 'loupe' | 'compare' | 'survey') => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onOpenAddPhotos: () => void;
  onToggleGroup: () => void;
  onOpenSettings: () => void;
  onFilterTag: (tag: string, exclude: boolean) => void;
  onExportTag: (tag: string) => void;
  onRenameTag: (tag: TagInfo) => void;
  onMergeTag: (tag: TagInfo) => void;
  onDeleteTag: (tag: TagInfo) => void;
  onSetFolderIcon: (folderKey: string, icon: FolderIconKey) => void;
  onOpenCollection: (c: CollectionInfo) => void;
  onDeleteCollection: (id: number) => void;
  onUnlinkFolder: (linkId: string, label?: string) => void;
  onUnlinkSubfolder?: (folderRelPath: string, label?: string) => void;
  onOpenInExplorer: (relPath?: string) => void;
  onSelectFolder: (path: string) => void;
}

export function ContextMenu({
  x,
  y,
  target,
  selectedPhotos = [],
  allTags,
  collections,
  readOnly,
  activeCollection,
  folderIcons,
  onClose,
  onCurate,
  onAddTag,
  onAddToCollection,
  onRemoveFromCollection,
  onDeleteRejectedSelected,
  onExportSelected,
  onSetView,
  onSelectAll,
  onClearSelection,
  onOpenAddPhotos,
  onToggleGroup,
  onOpenSettings,
  onFilterTag,
  onExportTag,
  onRenameTag,
  onMergeTag,
  onDeleteTag,
  onSetFolderIcon,
  onOpenCollection,
  onDeleteCollection,
  onUnlinkFolder,
  onUnlinkSubfolder,
  onOpenInExplorer,
  onSelectFolder,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [tagDraft, setTagDraft] = useState('');

  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({ left: Math.min(x, maxX), top: Math.min(y, maxY) });
  }, [x, y, target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70]" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div
        ref={menuRef}
        style={{ left: pos.left, top: pos.top }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
        className="fixed w-64 bg-cv-panel border border-cv-border rounded-xl shadow-2xl ring-1 ring-black/25 py-1.5 text-xs text-cv-text overflow-hidden"
      >
        {target.kind === 'photo' && (() => {
          const targetIdSet = new Set(target.photoIds);
          const targetPhotos = selectedPhotos.filter((p) => targetIdSet.has(p.id));
          const hasTargetRecords = targetPhotos.length > 0;
          const hasRejected = hasTargetRecords
            ? targetPhotos.some((p) => p.flag === 'reject')
            : true;
          const availableQuickTags = allTags
            .filter((t) => {
              if (!hasTargetRecords) return true;
              const lower = t.name.toLowerCase();
              return targetPhotos.some((p) => !p.tags.some((pt) => pt.toLowerCase() === lower));
            })
            .slice(0, 8);
          const availableCollections = collections.filter((c) => {
            if (activeCollection && c.id === activeCollection.id) return false;
            if (!hasTargetRecords) return true;
            return targetPhotos.some((p) => !(p.collectionIds ?? []).includes(c.id));
          });
          const revealPath = target.relPath || targetPhotos[0]?.relPath;
          return (
          <>
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-cv-muted border-b border-cv-border flex items-center justify-between">
              <span>{target.photoIds.length === 1 ? '1 Photo Selected' : `${target.photoIds.length} Photos Selected`}</span>
              {readOnly && <span className="text-amber-300">Read-Only</span>}
            </div>

            {!readOnly && (
              <>
                {/* Reject / Restore */}
                <div className="px-2.5 py-1.5 grid grid-cols-2 gap-1">
                  <button
                    onClick={() => act(() => onCurate(target.photoIds, { flag: 'reject' }))}
                    className="py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 font-medium"
                  >
                    Reject (X)
                  </button>
                  <button
                    onClick={() => act(() => onCurate(target.photoIds, { flag: 'unflagged' }))}
                    className="py-1 rounded-md bg-cv-elevated hover:bg-cv-border text-cv-muted hover:text-cv-text"
                  >
                    Restore (U)
                  </button>
                </div>

                {/* Favorite Toggle */}
                <div className="px-2.5 py-1.5 grid grid-cols-2 gap-1 border-t border-cv-border/60 border-b border-cv-border/60">
                  <button
                    onClick={() => act(() => onCurate(target.photoIds, { rating: 5 }))}
                    className="py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 font-semibold flex items-center justify-center gap-1"
                  >
                    <Heart className="w-3 h-3 fill-rose-500 text-rose-500" /> Favorite (F)
                  </button>
                  <button
                    onClick={() => act(() => onCurate(target.photoIds, { rating: 0 }))}
                    className="py-1 rounded-md bg-cv-elevated hover:bg-cv-border text-cv-muted hover:text-cv-text"
                  >
                    Unfavorite
                  </button>
                </div>

                {/* Custom Tag inline input with autocomplete & spellcheck */}
                <div className="px-2.5 py-2 space-y-1.5 border-b border-cv-border/60">
                  <div className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-cv-accent shrink-0" />
                    <TagInput
                      autoFocus
                      compact
                      allTags={allTags}
                      placeholder="Custom tag + Enter..."
                      onSubmit={(tag) => act(() => onAddTag(target.photoIds, tag))}
                    />
                  </div>
                  {availableQuickTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                      {availableQuickTags.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => act(() => onAddTag(target.photoIds, t.name))}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-cv-elevated border border-cv-border hover:border-cv-accent"
                        >
                          + {t.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Collections quick add / remove */}
                {(availableCollections.length > 0 || (activeCollection && onRemoveFromCollection)) && (
                  <div className="py-1 border-b border-cv-border/60">
                    {activeCollection && onRemoveFromCollection && (
                      <button
                        onClick={() => act(() => onRemoveFromCollection(activeCollection.id, target.photoIds))}
                        className="w-full px-3 py-1.5 text-left hover:bg-amber-500/15 text-amber-400 font-medium truncate"
                      >
                        Remove from &ldquo;{activeCollection.name}&rdquo;
                      </button>
                    )}
                    {availableCollections.length > 0 && (
                      <>
                        <div className="px-3 py-0.5 text-[10px] text-cv-muted flex items-center gap-1">
                          <Layers className="w-3 h-3" /> Add to Collection
                        </div>
                        {availableCollections.slice(0, 6).map((c) => (
                          <button
                            key={c.id}
                            onClick={() => act(() => onAddToCollection(c.id, target.photoIds))}
                            className="w-full px-4 py-1 text-left hover:bg-cv-elevated truncate"
                          >
                            + {c.name}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {onDeleteRejectedSelected && hasRejected && (
                  <div className="py-1 border-b border-cv-border/60">
                    <button
                      onClick={() => act(() => onDeleteRejectedSelected(target.photoIds))}
                      className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-400 font-medium flex items-center gap-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Rejected from Device
                    </button>
                  </div>
                )}
              </>
            )}

            {/* View & Move actions */}
            <div className="py-1">
              <button
                onClick={() => act(() => onSetView('loupe'))}
                className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2"
              >
                <Maximize className="w-3.5 h-3.5 text-cv-muted" /> Open in Loupe (E)
              </button>
              {revealPath && (
                <button
                  onClick={() => act(() => onOpenInExplorer(revealPath))}
                  className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-cv-muted" /> Reveal in Original Folder
                </button>
              )}
              {target.photoIds.length >= 2 && (
                <>
                  <button
                    onClick={() => act(() => onSetView('compare'))}
                    className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-cv-muted" /> Compare Side-by-Side (C)
                  </button>
                  <button
                    onClick={() => act(() => onSetView('survey'))}
                    className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-cv-muted" /> Survey View (N)
                  </button>
                </>
              )}
              <button
                onClick={() => act(() => onExportSelected(target.photoIds))}
                className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2 text-emerald-300"
              >
                <Download className="w-3.5 h-3.5" /> Export / Copy Selected...
              </button>
            </div>
          </>
          );
        })()}

        {target.kind === 'canvas' && (
          <div className="py-1">
            <button onClick={() => act(onSelectAll)} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2">
              <CheckSquare className="w-3.5 h-3.5 text-cv-muted" /> Select All (Ctrl+A)
            </button>
            <button onClick={() => act(onClearSelection)} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Clear Selection
            </button>
            <div className="my-1 border-t border-cv-border/70" />
            <button onClick={() => act(onOpenAddPhotos)} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2">
              <Link2 className="w-3.5 h-3.5 text-sky-400" /> Link / Manage Folders...
            </button>
            <button onClick={() => act(onToggleGroup)} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Toggle Group by Date / Event
            </button>
            <div className="my-1 border-t border-cv-border/70" />
            <button onClick={() => act(onOpenSettings)} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2">
              <Settings className="w-3.5 h-3.5 text-cv-muted" /> Settings &amp; Guide
            </button>
          </div>
        )}

        {target.kind === 'tag' && (
          <div className="py-1">
            <div className="px-3 py-1 text-[10px] font-semibold text-cv-muted border-b border-cv-border flex items-center justify-between">
              <span className="truncate">Tag: {target.tag.name}</span>
              <span>{target.tag.count}</span>
            </div>
            <button onClick={() => act(() => onFilterTag(target.tag.name, false))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Show only this tag
            </button>
            <button onClick={() => act(() => onFilterTag(target.tag.name, true))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Exclude this tag
            </button>
            {!readOnly && (
              <>
                <button onClick={() => act(() => onExportTag(target.tag.name))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated text-emerald-300 flex items-center gap-2">
                  <Download className="w-3.5 h-3.5" /> Export tagged photos...
                </button>
                <div className="my-1 border-t border-cv-border/70" />
                <button onClick={() => act(() => onRenameTag(target.tag))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5 text-cv-muted" /> Rename Tag...
                </button>
                {allTags.length >= 2 && (
                  <button onClick={() => act(() => onMergeTag(target.tag))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2">
                    <GitMerge className="w-3.5 h-3.5 text-amber-400" /> Merge into Tag...
                  </button>
                )}
                <button onClick={() => act(() => onDeleteTag(target.tag))} className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" /> Delete Tag (keeps photos)
                </button>
              </>
            )}
          </div>
        )}

        {target.kind === 'collection' && (
          <div className="py-1">
            <button onClick={() => act(() => onOpenCollection(target.collection))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Open "{target.collection.name}"
            </button>
            {!readOnly && (
              <button onClick={() => act(() => onDeleteCollection(target.collection.id))} className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5" /> Delete Collection (keeps photos)
              </button>
            )}
          </div>
        )}

        {target.kind === 'folder' && (
          <div className="py-1">
            <div className="px-3 py-1 text-[10px] font-semibold text-cv-muted truncate border-b border-cv-border">
              Folder: {target.label}
            </div>
            <button onClick={() => act(() => onSelectFolder(target.folderPath))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated">
              Show photos in this folder
            </button>
            <button onClick={() => act(() => onOpenInExplorer(target.folderPath))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2 text-cv-accent">
              <FolderOpen className="w-3.5 h-3.5" /> Open in File Explorer
            </button>
            <div className="px-3 pt-2 pb-1.5 mt-1 border-t border-cv-border/70">
              <div className="text-[10px] text-cv-muted mb-1.5">Folder Icon (app only)</div>
              <div className="grid grid-cols-6 gap-1">
                {FOLDER_ICON_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = (folderIcons?.[target.folderPath] ?? 'folder') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      onClick={() => act(() => onSetFolderIcon(target.folderPath, opt.key))}
                      title={opt.label}
                      className={`p-1.5 rounded-md flex items-center justify-center transition ${
                        active
                          ? 'bg-cv-accent/25 ring-1 ring-cv-accent'
                          : 'bg-cv-bg hover:bg-cv-elevated'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${opt.colorCls}`} />
                    </button>
                  );
                })}
              </div>
            </div>
            {!readOnly && /^@link\/[^/]+$/.test(target.folderPath) && (
              <button
                onClick={() => act(() => onUnlinkFolder(target.folderPath.slice(6), target.label))}
                className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2 border-t border-cv-border/70 mt-1"
              >
                <Unlink className="w-3.5 h-3.5" /> Unlink Folder (keeps files)
              </button>
            )}
            {!readOnly && onUnlinkSubfolder && /^@link\/[^/]+\/.+$/.test(target.folderPath) && (
              <button
                onClick={() => act(() => onUnlinkSubfolder(target.folderPath, target.label))}
                className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2 border-t border-cv-border/70 mt-1"
              >
                <Unlink className="w-3.5 h-3.5" /> Unlink Subfolder (keeps files)
              </button>
            )}
          </div>
        )}

        {target.kind === 'link' && (
          <div className="py-1">
            <div className="px-3 py-1 text-[10px] text-cv-muted truncate border-b border-cv-border">{target.label}</div>
            <button onClick={() => act(() => onOpenInExplorer(`@link/${target.linkId}`))} className="w-full px-3 py-1.5 text-left hover:bg-cv-elevated flex items-center gap-2 text-cv-accent">
              <FolderOpen className="w-3.5 h-3.5" /> Open in File Explorer
            </button>
            <div className="px-3 pt-2 pb-1.5 mt-1 border-t border-cv-border/70">
              <div className="text-[10px] text-cv-muted mb-1.5">Folder Icon (app only)</div>
              <div className="grid grid-cols-6 gap-1">
                {FOLDER_ICON_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const key = `@link/${target.linkId}`;
                  const active = (folderIcons?.[key] ?? 'folder') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      onClick={() => act(() => onSetFolderIcon(key, opt.key))}
                      title={opt.label}
                      className={`p-1.5 rounded-md flex items-center justify-center transition ${
                        active
                          ? 'bg-cv-accent/25 ring-1 ring-cv-accent'
                          : 'bg-cv-bg hover:bg-cv-elevated'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${opt.colorCls}`} />
                    </button>
                  );
                })}
              </div>
            </div>
            {!readOnly && (
              <button onClick={() => act(() => onUnlinkFolder(target.linkId, target.label))} className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2 border-t border-cv-border/70 mt-1">
                <Unlink className="w-3.5 h-3.5" /> Unlink Folder (keeps files)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
