import type { TagInfo } from '@chronovault/contracts';
import { GitMerge, Pencil, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CvSelect } from './ui/StudioControls';

interface TagManageModalProps {
  mode: 'rename' | 'merge';
  sourceTag: TagInfo | null;
  allTags: TagInfo[];
  onRename: (tag: TagInfo, newName: string) => void;
  onMerge: (sourceTag: TagInfo, targetTagId: number) => void;
  onClose: () => void;
}

export function TagManageModal({
  mode,
  sourceTag,
  allTags,
  onRename,
  onMerge,
  onClose,
}: TagManageModalProps) {
  const [name, setName] = useState('');
  const [targetId, setTargetId] = useState<number>(0);

  const candidates = allTags.filter((t) => sourceTag && t.id !== sourceTag.id);

  useEffect(() => {
    if (sourceTag) {
      setName(sourceTag.name);
      setTargetId(candidates[0]?.id ?? 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTag, mode]);

  if (!sourceTag) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {mode === 'rename' ? (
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'rename' && name.trim()) {
              onRename(sourceTag, name.trim());
            } else if (mode === 'merge' && targetId) {
              onMerge(sourceTag, targetId);
            }
          }}
          className="p-4 space-y-3 text-xs"
        >
          {mode === 'rename' ? (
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
          ) : (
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
          )}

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
      </div>
    </div>
  );
}
