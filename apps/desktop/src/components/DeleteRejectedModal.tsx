import type { LinkedFolder, PhotoRecord } from '@chronovault/contracts';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { formatFolderDisplayPath } from '../utils/curationMeta';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';

interface DeleteRejectedModalProps {
  open: boolean;
  items: PhotoRecord[];
  totalRejectedCount: number;
  isAll: boolean;
  deleting: boolean;
  linkedFolders: LinkedFolder[];
  onConfirm: () => void;
  onClose: () => void;
}

export function DeleteRejectedModal({
  open,
  items,
  totalRejectedCount,
  isAll,
  deleting,
  linkedFolders,
  onConfirm,
  onClose,
}: DeleteRejectedModalProps) {
  const { t } = useI18n();
  if (!open) return null;

  const count = isAll ? totalRejectedCount : items.length;
  const totalBytes = items.reduce((acc, p) => acc + (p.sizeBytes ?? 0), 0);

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/60 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Delete Rejected Files from Device"
      onClick={() => !deleting && onClose()}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-cv-panel border border-rose-500/45 cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-rose-500/10 border-b border-rose-500/25 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/45 flex items-center justify-center text-rose-500 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-cv-text">
              {t('trash.deleteTitle')}
            </h2>
            <p className="text-[11px] text-cv-muted mt-0.5 leading-relaxed">
              {t('trash.deletePrefix')}{' '}
              <strong className="text-rose-400">
                {count} {count === 1 ? t('trash.deleteFile') : t('trash.deleteFiles')}
              </strong>
              {totalBytes > 0 ? <> (<strong>{formatBytesCompact(totalBytes)}</strong>)</> : null}{' '}
              {t('trash.deleteSuffix')}
            </p>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="p-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-1.5 flex-1 min-h-0">
          {items.length === 0 ? (
            <div className="p-4 text-center text-xs text-cv-muted">
              {count} rejected file{count === 1 ? '' : 's'} will be removed from disk.
            </div>
          ) : (
            items.slice(0, 200).map((p) => (
              <div
                key={p.id}
                className="px-2.5 py-1.5 rounded-lg bg-cv-bg border border-cv-border flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-cv-text truncate">{p.fileName}</div>
                  <div className="text-[10px] font-mono text-cv-muted truncate">
                    {formatFolderDisplayPath(p.relPath, linkedFolders)}
                  </div>
                </div>
                <span className="text-[10px] font-mono text-cv-muted shrink-0">
                  {formatBytesCompact(p.sizeBytes)}
                </span>
              </div>
            ))
          )}
          {items.length > 200 && (
            <div className="text-center text-[10px] text-cv-muted pt-1">
              …and {(items.length - 200).toLocaleString()} more rejected file(s)
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-cv-rail border-t border-cv-border flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="min-h-[42px] px-4 py-1.5 rounded-xl bg-cv-panel border border-cv-border hover:border-cv-muted text-xs font-medium text-cv-text disabled:opacity-40"
          >
            {t('act.cancel')}
          </button>
          <button
            type="button"
            disabled={deleting || count === 0}
            onClick={onConfirm}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-sm disabled:opacity-40 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleting ? t('trash.deleting') : `${t('trash.deleteConfirm')} (${count})`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
