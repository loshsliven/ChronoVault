import type { TagInfo } from '@chronovault/contracts';
import { GitMerge, Pencil, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CvSelect } from './ui/StudioControls';

interface TagManageModalProps {
  mode: 'rename' | 'merge' | 'manage';
  sourceTag: TagInfo | null;
  allTags: TagInfo[];
  onRename: (tag: TagInfo, newName: string) => void;
  onMerge: (sourceTag: TagInfo, targetTagId: number) => void;
  onDelete?: (tag: TagInfo) => void;
  onSwitchMode?: (mode: 'rename' | 'merge', tag: TagInfo) => void;
  onClose: () => void;
}

export function TagManageModal({
  mode,
  sourceTag,
  allTags,
  onRename,
  onMerge,
  onDelete,
  onSwitchMode,
  onClose,
}: TagManageModalProps) {
  const [name, setName] = useState('');
  const [targetId, setTargetId] = useState<number>(0);
  const [query, setQuery] = useState('');
  const [unusedOnly, setUnusedOnly] = useState(false);

  const candidates = allTags.filter((t) => sourceTag && t.id !== sourceTag.id);

  useEffect(() => {
    if (sourceTag) {
      setName(sourceTag.name);
      setTargetId(candidates[0]?.id ?? 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTag, mode]);

  const unusedCount = useMemo(() => allTags.filter((t) => t.count === 0).length, [allTags]);
  const filteredManageTags = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...allTags]
      .filter((t) => (!unusedOnly || t.count === 0) && (!q || t.name.toLowerCase().includes(q)))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [allTags, query, unusedOnly]);

  if (mode !== 'manage' && !sourceTag) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${mode === 'manage' ? 'max-w-lg' : 'max-w-sm'} bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[85vh]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-cv-border bg-cv-rail flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {mode === 'manage' ? (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5 text-cv-accent" /> Manage Tags ({allTags.length})
              </>
            ) : mode === 'rename' ? (
              <>
                <Pencil className="w-3.5 h-3.5 text-cv-accent" /> Rename Tag
              </>
            ) : (
              <>
                <GitMerge className="w-3.5 h-3.5 text-amber-400" /> Merge Tag
              </>
            )}
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-cv-elevated text-cv-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'manage' ? (
          <div className="p-4 space-y-3 text-xs flex flex-col min-h-0">
            <div className="text-[11px] text-cv-muted">
              Clean up tag sprawl: rename, merge duplicates, or delete unused tags. Tip: use <code className="px-1 py-0.5 rounded bg-cv-bg border border-cv-border text-[10px]">Group/Tag</code> (e.g. <code className="px-1 py-0.5 rounded bg-cv-bg border border-cv-border text-[10px]">People/Mom</code>) to auto-group tags in the sidebar.
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-cv-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  autoFocus
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tags..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-cv-bg border border-cv-border text-xs focus:outline-none focus:border-cv-accent"
                />
              </div>
              <button
                type="button"
                onClick={() => setUnusedOnly((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shrink-0 transition ${
                  unusedOnly
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                Unused ({unusedCount})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-0.5 max-h-[45vh]">
              {filteredManageTags.length === 0 ? (
                <div className="py-8 text-center text-cv-muted italic">
                  {unusedOnly ? 'No unused tags — everything is tidy!' : 'No tags match your search.'}
                </div>
              ) : (
                filteredManageTags.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cv-bg border border-cv-border/70"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.colorHex }}
                      />
                      <span className="font-medium text-cv-text truncate">{t.name}</span>
                      <span className="text-[10px] font-mono text-cv-muted shrink-0">
                        {t.count} {t.count === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onSwitchMode && (
                        <>
                          <button
                            type="button"
                            onClick={() => onSwitchMode('rename', t)}
                            title={`Rename "${t.name}"`}
                            className="p-1 rounded hover:bg-cv-elevated text-cv-muted hover:text-cv-text"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {allTags.length >= 2 && (
                            <button
                              type="button"
                              onClick={() => onSwitchMode('merge', t)}
                              title={`Merge "${t.name}" into another tag`}
                              className="p-1 rounded hover:bg-cv-elevated text-cv-muted hover:text-amber-400"
                            >
                              <GitMerge className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {onDelete && (
                        <button
                          type="button"
                          onClick={() => onDelete(t)}
                          title={`Delete "${t.name}"`}
                          className="p-1 rounded hover:bg-rose-500/15 text-cv-muted hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end pt-1 border-t border-cv-border">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-xs font-medium"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === 'rename' && name.trim() && sourceTag) {
                onRename(sourceTag, name.trim());
              } else if (mode === 'merge' && targetId && sourceTag) {
                onMerge(sourceTag, targetId);
              }
            }}
            className="p-4 space-y-3 text-xs"
          >
            {mode === 'rename' && sourceTag ? (
              <div className="space-y-1.5">
                <div className="text-[11px] text-cv-muted">
                  Rename <strong className="text-cv-text">{sourceTag.name}</strong> ({sourceTag.count} photos):
                </div>
                <input
                  autoFocus
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-cv-bg border border-cv-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-cv-accent"
                />
              </div>
            ) : sourceTag ? (
              <div className="space-y-1.5">
                <div className="text-[11px] text-cv-muted">
                  Move all <strong>{sourceTag.count}</strong> photos from{' '}
                  <strong className="text-rose-300">{sourceTag.name}</strong> into:
                </div>
                <CvSelect
                  value={String(targetId)}
                  onChange={(v) => setTargetId(Number(v))}
                  options={candidates.map((t) => ({
                    value: String(t.id),
                    label: t.name,
                    hint: `${t.count}`,
                  }))}
                  className="w-full"
                />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={mode === 'rename' ? !name.trim() : !targetId}
                className="px-3.5 py-1.5 rounded-lg bg-cv-accent text-white font-semibold disabled:opacity-40"
              >
                {mode === 'rename' ? 'Save Name' : 'Merge Tags'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
