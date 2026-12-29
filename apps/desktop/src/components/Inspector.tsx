import type {
  CollectionInfo,
  LinkedFolder,
  PhotoFlag,
  PhotoRecord,
  RuleConfigFile,
  TagInfo,
} from '@chronovault/contracts';
import {
  Columns2,
  Download,
  FolderMinus,
  FolderOpen,
  Heart,
  Info,
  Layers,
  LayoutGrid,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isVideoPhoto } from '../api/client';
import { formatFolderDisplayPath } from '../utils/curationMeta';
import { TagInput } from './TagInput';
import { CvDisclosure, SharpnessMeter } from './ui/StudioControls';

interface InspectorProps {
  selectedPhotos: PhotoRecord[];
  linkedFolders?: LinkedFolder[];
  allTags: TagInfo[];
  recentTags?: string[];
  collections: CollectionInfo[];
  activeCollection?: CollectionInfo | null;
  rules: RuleConfigFile | null;
  readOnly: boolean;
  width?: number;
  onWidthChange?: (next: number) => void;
  onCurate: (
    photoIds: number[],
    patch: { flag?: PhotoFlag; rating?: number },
  ) => void;
  onAddTag: (photoIds: number[], tag: string) => void;
  onRemoveTag: (photoIds: number[], tag: string) => void;
  onAddToCollection: (collectionId: number, photoIds: number[]) => void;
  onRemoveFromCollection?: (collectionId: number, photoIds: number[]) => void;
  onCompareSelected?: () => void;
  onSurveySelected?: () => void;
  onExportSelected?: () => void;
  onDeleteRejectedSelected?: (items: PhotoRecord[]) => void;
  onClearSelection?: () => void;
  onOpenInExplorer: (relPath: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function Inspector({
  selectedPhotos,
  linkedFolders = [],
  allTags,
  recentTags = [],
  collections,
  activeCollection,
  rules,
  readOnly,
  width = 288,
  onWidthChange,
  onCurate,
  onAddTag,
  onRemoveTag,
  onAddToCollection,
  onRemoveFromCollection,
  onCompareSelected,
  onSurveySelected,
  onExportSelected,
  onDeleteRejectedSelected,
  onClearSelection,
  onOpenInExplorer,
}: InspectorProps) {
  const resizingRef = useRef<{ startX: number; startW: number } | null>(null);
  const [showAllPartialTags, setShowAllPartialTags] = useState(false);

  useEffect(() => {
    setShowAllPartialTags(false);
  }, [selectedPhotos.length]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current || !onWidthChange) return;
      const dx = resizingRef.current.startX - e.clientX;
      const next = Math.max(240, Math.min(420, Math.round(resizingRef.current.startW + dx)));
      onWidthChange(next);
    };
    const onUp = () => {
      if (resizingRef.current) {
        resizingRef.current = null;
        document.body.style.cursor = '';
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [onWidthChange]);

  const selectedIds = useMemo(() => selectedPhotos.map((p) => p.id), [selectedPhotos]);
  const single = selectedPhotos.length === 1 ? selectedPhotos[0] : null;
  const tagColorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of allTags) m.set(t.name.toLowerCase(), t.colorHex);
    return m;
  }, [allTags]);

  const summary = useMemo(() => {
    let bytes = 0;
    let videos = 0;
    let favs = 0;
    let rejected = 0;
    let untagged = 0;
    let minDate = '';
    let maxDate = '';
    for (const p of selectedPhotos) {
      bytes += p.sizeBytes ?? 0;
      if (isVideoPhoto(p)) videos += 1;
      if (p.rating > 0) favs += 1;
      if (p.flag === 'reject') rejected += 1;
      if (p.tags.length === 0) untagged += 1;
      const d = p.takenAt?.slice(0, 10) ?? '';
      if (d) {
        if (!minDate || d < minDate) minDate = d;
        if (!maxDate || d > maxDate) maxDate = d;
      }
    }
    return {
      bytes,
      videos,
      photosCount: selectedPhotos.length - videos,
      favs,
      rejected,
      untagged,
      dateSpan: minDate ? (minDate === maxDate ? minDate : `${minDate} → ${maxDate}`) : 'Unknown',
    };
  }, [selectedPhotos]);

  const sharedTags = useMemo(() => {
    if (selectedPhotos.length === 0) return [];
    const counts = new Map<string, number>();
    for (const p of selectedPhotos) {
      for (const t of p.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({
        name,
        count,
        all: count === selectedPhotos.length,
        colorHex: tagColorMap.get(name.toLowerCase()) ?? '#64748b',
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [selectedPhotos, tagColorMap]);

  const commonTags = useMemo(() => sharedTags.filter((t) => t.all), [sharedTags]);
  const partialTags = useMemo(() => sharedTags.filter((t) => !t.all), [sharedTags]);

  const suggestions = useMemo(() => {
    const existing = new Set(commonTags.map((t) => t.name.toLowerCase()));
    const recentRank = new Map<string, number>();
    recentTags.forEach((name, idx) => recentRank.set(name.toLowerCase(), idx));
    return [...allTags]
      .filter((t) => !existing.has(t.name.toLowerCase()))
      .sort((a, b) => {
        const ra = recentRank.get(a.name.toLowerCase()) ?? 9999;
        const rb = recentRank.get(b.name.toLowerCase()) ?? 9999;
        if (ra !== rb) return ra - rb;
        return b.count - a.count || a.name.localeCompare(b.name);
      })
      .slice(0, 8);
  }, [allTags, commonTags, recentTags]);

  const matchedRule = useMemo(() => {
    if (!single || !rules) return null;
    for (const r of rules.rules) {
      if (!r.enabled) continue;
      if (r.id === 'rule-receipts-2026') {
        const nameOk = /^(IMG_|SCAN_)?receipt/i.test(single.fileName);
        const yrOk = (single.takenAt ?? '').startsWith('2026');
        if (nameOk && yrOk) return r;
      }
    }
    return null;
  }, [single, rules]);

  const submitTag = (tag: string) => {
    const clean = tag.trim();
    if (!clean || selectedIds.length === 0 || readOnly) return;
    onAddTag(selectedIds, clean);
  };

  const clampedWidth = Math.max(240, Math.min(420, width));

  const renderResizeHandle = () =>
    onWidthChange ? (
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          resizingRef.current = { startX: e.clientX, startW: clampedWidth };
          document.body.style.cursor = 'col-resize';
        }}
        title="Drag to resize details panel"
        className="absolute top-0 left-0 w-1.5 h-full cursor-col-resize hover:bg-cv-accent/40 transition-colors z-20"
      />
    ) : null;

  if (selectedPhotos.length === 0) {
    return (
      <aside
        style={{ width: `${clampedWidth}px` }}
        className="shrink-0 bg-cv-rail border-l border-cv-border p-4 flex flex-col items-center justify-center text-center text-xs text-cv-muted relative"
      >
        {renderResizeHandle()}
        <Info className="w-6 h-6 mb-2 opacity-50" />
        <div className="font-semibold text-cv-text">Details &amp; Tagging</div>
        <p className="mt-1 leading-relaxed">
          Select one or more photos to tag, mark Favorite, reject for deletion, or add to a collection.
        </p>
        <div className="mt-4 text-[10px] px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border">
          Keys: F Fav · X Reject · Space Loupe · Ctrl+H History
        </div>
      </aside>
    );
  }

  const allFav = selectedPhotos.length > 0 && selectedPhotos.every((p) => p.rating > 0);
  const allRejected = selectedPhotos.length > 0 && selectedPhotos.every((p) => p.flag === 'reject');

  return (
    <aside
      style={{ width: `${clampedWidth}px` }}
      className="shrink-0 bg-cv-rail border-l border-cv-border h-full overflow-y-auto p-3.5 space-y-4 text-xs relative"
    >
      {renderResizeHandle()}

      {/* Header */}
      <div className="border-b border-cv-border pb-2.5">
        <div className="text-[10px] uppercase tracking-wider text-cv-muted font-semibold flex items-center justify-between gap-2">
          <span>{single ? 'Selected Item' : `${selectedPhotos.length} Selected`}</span>
          <span className="font-mono text-cv-text/80">{formatBytes(summary.bytes)}</span>
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <div className="text-sm font-semibold truncate" title={single?.fileName}>
            {single ? single.fileName : `${selectedPhotos.length} items`}
          </div>
          {!single && onClearSelection && (
            <button
              type="button"
              onClick={onClearSelection}
              className="text-[10px] text-cv-muted hover:text-cv-text shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Quick Actions: Favorite + Reject/Restore */}
      <div className="grid grid-cols-2 gap-1.5 pb-3 border-b border-cv-border">
        <button
          disabled={readOnly}
          onClick={() => onCurate(selectedIds, { rating: allFav ? 0 : 5 })}
          className={`py-1.5 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 font-semibold transition ${
            allFav
              ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
              : 'bg-cv-panel border-cv-border hover:border-rose-400/60 text-cv-text'
          }`}
          title="Toggle Favorite (F)"
        >
          <Heart className={`w-3.5 h-3.5 ${allFav ? 'fill-rose-500 text-rose-500' : 'text-rose-400'}`} />
          <span>{allFav ? 'Favorited' : 'Favorite'}</span>
        </button>

        <button
          disabled={readOnly}
          onClick={() => onCurate(selectedIds, { flag: allRejected ? 'unflagged' : 'reject' })}
          className={`py-1.5 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 font-semibold transition ${
            allRejected
              ? 'bg-rose-500/20 border-rose-500/55 text-rose-400'
              : 'bg-cv-panel border-cv-border hover:border-rose-400/60 text-cv-text'
          }`}
          title={allRejected ? 'Restore from Rejected (U)' : 'Mark Rejected for deletion (X)'}
        >
          <X className="w-3.5 h-3.5" />
          <span>{allRejected ? 'Unreject' : 'Reject'}</span>
        </button>
      </div>

      {/* Color-Coded Tags Editor */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-cv-text">
            <Tag className="w-3.5 h-3.5 text-cv-accent" /> Tags
          </span>
          <span className="text-[10px] font-mono text-cv-muted">{sharedTags.length}</span>
        </div>

        {/* Always keep Add Tag input pinned at top so large tag clouds never bury it */}
        <TagInput
          allTags={allTags}
          excludeTags={commonTags.map((t) => t.name)}
          disabled={readOnly}
          placeholder={readOnly ? 'Read-only vault' : 'Add tag + Enter...'}
          onSubmit={submitTag}
        />

        {sharedTags.length === 0 ? (
          <div className="text-[11px] text-cv-muted italic">Untagged — type above or pick a quick tag below</div>
        ) : (
          <div className="space-y-2">
            {/* Tags present on ALL selected photos */}
            {commonTags.length > 0 && (
              <div className="space-y-1">
                {selectedPhotos.length > 1 && (
                  <div className="text-[10px] font-medium text-cv-muted">
                    On all {selectedPhotos.length} selected ({commonTags.length})
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                  {commonTags.map((t) => (
                    <span
                      key={t.name}
                      style={{
                        borderColor: `${t.colorHex}66`,
                        backgroundColor: `${t.colorHex}18`,
                      }}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] border text-cv-text"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: t.colorHex }}
                      />
                      <span className="font-medium">{t.name}</span>
                      {!readOnly && (
                        <button
                          onClick={() => onRemoveTag(selectedIds, t.name)}
                          className="text-cv-muted hover:text-rose-400"
                          title={`Remove "${t.name}" from selected`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Partial tags (only on some of the selected photos) — capped & expandable */}
            {partialTags.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-cv-muted">
                  <span className="font-medium">On some selected ({partialTags.length})</span>
                  {partialTags.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPartialTags((v) => !v)}
                      className="text-cv-accent hover:underline font-medium"
                    >
                      {showAllPartialTags ? 'Show less' : `+${partialTags.length - 6} more`}
                    </button>
                  )}
                </div>
                <div className={`flex flex-wrap gap-1.5 ${showAllPartialTags ? 'max-h-36 overflow-y-auto pr-0.5' : ''}`}>
                  {(showAllPartialTags ? partialTags : partialTags.slice(0, 6)).map((t) => (
                    <span
                      key={t.name}
                      style={{
                        borderColor: `${t.colorHex}55`,
                        backgroundColor: `${t.colorHex}12`,
                      }}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] border border-dashed text-cv-text"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: t.colorHex }}
                      />
                      <span className="font-medium">{t.name}</span>
                      <span className="text-[9px] font-mono text-cv-muted">
                        {t.count}/{selectedPhotos.length}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => submitTag(t.name)}
                          className="hover:text-emerald-400 text-cv-accent"
                          title={`Apply "${t.name}" to all ${selectedPhotos.length} selected`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                      {!readOnly && (
                        <button
                          onClick={() => onRemoveTag(selectedIds, t.name)}
                          className="text-cv-muted hover:text-rose-400"
                          title={`Remove "${t.name}" from all selected`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {suggestions.length > 0 && !readOnly && (
          <div className="space-y-1 pt-0.5">
            <div className="text-[10px] font-medium text-cv-muted">
              {recentTags.length > 0 ? 'Recent & frequent tags' : 'Quick-add existing tags'}
            </div>
            <div className="flex flex-wrap gap-1">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => submitTag(s.name)}
                  style={{
                    borderColor: `${s.colorHex}55`,
                    backgroundColor: `${s.colorHex}12`,
                  }}
                  className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border text-cv-text hover:brightness-95 transition"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.colorHex }}
                  />
                  <span>+ {s.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Collections Section */}
      {!readOnly && (collections.length > 0 || activeCollection) && (
        <div className="space-y-1.5 border-t border-cv-border pt-3">
          <div className="flex items-center gap-1.5 font-semibold text-cv-text">
            <Layers className="w-3.5 h-3.5 text-sky-400" /> Collections
          </div>
          {activeCollection && onRemoveFromCollection && (
            <button
              type="button"
              onClick={() => onRemoveFromCollection(activeCollection.id, selectedIds)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <FolderMinus className="w-3.5 h-3.5" />
              Remove from &ldquo;{activeCollection.name}&rdquo;
            </button>
          )}
          {collections.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {collections.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onAddToCollection(c.id, selectedIds)}
                  className="text-[10px] px-2 py-1 rounded-md bg-cv-panel border border-cv-border hover:border-sky-400 text-cv-text transition"
                >
                  + {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Single Photo Details OR Rich Multi-Select Summary */}
      {single ? (
        <div className="space-y-2.5 border-t border-cv-border pt-3 text-[11px]">
          {!isVideoPhoto(single) && typeof single.sharpness === 'number' && (
            <SharpnessMeter sharpness={single.sharpness} />
          )}

          <div className="flex items-center justify-between">
            <span className="font-semibold text-cv-text">Photo Details</span>
            <button
              onClick={() => onOpenInExplorer(single.relPath)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cv-panel border border-cv-border hover:border-cv-accent text-[10px]"
              title="Reveal this photo in File Explorer"
            >
              <FolderOpen className="w-3 h-3" /> Open Folder
            </button>
          </div>
          <div className="space-y-1 bg-cv-bg p-2.5 rounded-xl border border-cv-border">
            <div className="flex justify-between">
              <span className="text-cv-muted">Dimensions</span>
              <span className="font-mono">{single.width && single.height ? `${single.width} × ${single.height}` : 'N/A'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">File Size</span>
              <span className="font-mono">{formatBytes(single.sizeBytes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">Date</span>
              <span className="font-mono">{single.takenAt?.slice(0, 10) ?? 'Unknown'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">Type</span>
              <span className="capitalize">{single.autoCategory}</span>
            </div>
          </div>

          <CvDisclosure title="Technical Info & Path">
            <div className="mt-1 space-y-1.5 text-[10px] font-mono break-all">
              <div>
                <span className="text-cv-muted">path: </span>
                {formatFolderDisplayPath(single.relPath, linkedFolders)}
              </div>
              <div>
                <span className="text-cv-muted">sha256: </span>
                {single.sha256.slice(0, 20)}…
              </div>
              <div>
                <span className="text-cv-muted">phash: </span>
                {single.phash}
              </div>
              {matchedRule && (
                <div className="font-sans pt-1 text-cv-muted">
                  Matches rule: {matchedRule.name}
                </div>
              )}
            </div>
          </CvDisclosure>
        </div>
      ) : (
        <div className="space-y-2.5 border-t border-cv-border pt-3 text-[11px]">
          <div className="font-semibold text-cv-text">Selection Summary</div>
          <div className="p-2.5 rounded-xl bg-cv-bg border border-cv-border space-y-1">
            <div className="flex justify-between">
              <span className="text-cv-muted">Media</span>
              <span className="font-mono">
                {summary.photosCount} photo{summary.photosCount === 1 ? '' : 's'}
                {summary.videos > 0 ? ` · ${summary.videos} video${summary.videos === 1 ? '' : 's'}` : ''}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">Total Size</span>
              <span className="font-mono">{formatBytes(summary.bytes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">Date Span</span>
              <span className="font-mono text-[10px]">{summary.dateSpan}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cv-muted">Favorites / Untagged</span>
              <span className="font-mono">
                {summary.favs} / {summary.untagged}
              </span>
            </div>
            {summary.rejected > 0 && (
              <div className="flex justify-between text-rose-400">
                <span>Rejected</span>
                <span className="font-mono font-semibold">{summary.rejected}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {onCompareSelected && (
              <button
                type="button"
                onClick={onCompareSelected}
                className="py-1.5 px-2 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent text-[11px] font-medium inline-flex items-center justify-center gap-1"
              >
                <Columns2 className="w-3.5 h-3.5 text-sky-400" /> Compare
              </button>
            )}
            {onSurveySelected && (
              <button
                type="button"
                onClick={onSurveySelected}
                className="py-1.5 px-2 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent text-[11px] font-medium inline-flex items-center justify-center gap-1"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-cv-accent" /> Survey
              </button>
            )}
          </div>

          {onExportSelected && (
            <button
              type="button"
              onClick={onExportSelected}
              className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600/90 hover:brightness-110 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" /> Export {selectedPhotos.length} Selected
            </button>
          )}

          {!readOnly && summary.rejected > 0 && onDeleteRejectedSelected && (
            <button
              type="button"
              onClick={() =>
                onDeleteRejectedSelected(selectedPhotos.filter((p) => p.flag === 'reject'))
              }
              className="w-full py-1.5 px-2.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete {summary.rejected} Rejected from Device
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
