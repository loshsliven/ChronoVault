import type { AutoCategory, LinkedFolder, PhotoRecord } from '@chronovault/contracts';
import { Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { isVideoPhoto, resolvePhotoFullUrl, resolvePhotoThumbUrl } from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { LiveProgressBar } from './LiveProgressBar';
import { VideoPoster } from './VideoPoster';

export interface QuarantineCategorySummary {
  category: AutoCategory;
  label: string;
  count: number;
  bytes: number;
}

interface EmptyQuarantineModalProps {
  open: boolean;
  mode?: 'category' | 'selection' | 'rejected';
  category: AutoCategory | null;
  categoryLabel: string;
  count: number;
  totalBytes: number;
  otherCategories: QuarantineCategorySummary[];
  samplePhotos?: PhotoRecord[];
  vaultRoot?: string;
  linkedFolders?: LinkedFolder[];
  useFastThumbnails?: boolean;
  emptying: boolean;
  onConfirm: (category: AutoCategory | null) => void;
  onClose: () => void;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function EmptyQuarantineModal({
  open,
  mode = 'category',
  category,
  categoryLabel,
  count,
  totalBytes,
  otherCategories,
  samplePhotos = [],
  vaultRoot = '',
  linkedFolders = [],
  useFastThumbnails = true,
  emptying,
  onConfirm,
  onClose,
}: EmptyQuarantineModalProps) {
  if (!open) return null;

  const heading =
    mode === 'selection'
      ? 'Move Marked Selection to Trash'
      : mode === 'rejected'
        ? 'Move All Rejected to Trash'
        : `Move ${categoryLabel} to Trash`;

  const promptText =
    mode === 'selection'
      ? `Move the marked selection (${count} item${count === 1 ? '' : 's'}, ~${fmtBytes(totalBytes)}) to Recycle Bin / Safe Trash?`
      : mode === 'rejected'
        ? `Move all ${count} rejected item${count === 1 ? '' : 's'} (~${fmtBytes(totalBytes)}) to Recycle Bin / Safe Trash?`
        : `Move these ${count} ${categoryLabel.toLowerCase()} (~${fmtBytes(totalBytes)}) to Recycle Bin / Safe Trash?`;

  const previewItems = samplePhotos.slice(0, 6);
  const extraCount = Math.max(0, count - previewItems.length);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!emptying) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-cv-panel border border-emerald-500/40 rounded-2xl shadow-2xl overflow-hidden cv-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-emerald-500/25 bg-emerald-500/10 flex items-center justify-between">
          <div className="flex items-center gap-2 text-cv-text">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-sm font-semibold">{heading}</h2>
          </div>
          {!emptying && (
            <button onClick={onClose} className="p-1 rounded-lg text-cv-muted hover:text-cv-text">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border text-cv-text space-y-1.5">
            <div className="font-semibold text-[13px] leading-snug">{promptText}</div>
            <div className="text-[11px] text-emerald-300 leading-relaxed">
              <strong>Recoverable:</strong> Moves files to your <strong>Windows Recycle Bin</strong> (or{' '}
              <code className="font-mono">_Vault_Trash/</code> on USB drives for 1-click restore). Never permanently erases files.
            </div>
            <div className="text-[10px] text-cv-muted">
              An audit log is saved in <code className="font-mono">vault/logs/</code> and a catalog backup is created in{' '}
              <code className="font-mono">vault/backups/</code>.
            </div>
          </div>

          {previewItems.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted">
                Preview of items moving to Trash
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {previewItems.map((p) => (
                  <div
                    key={p.id}
                    className="aspect-square rounded-lg overflow-hidden bg-cv-bg border border-cv-border relative"
                    title={p.fileName}
                  >
                    {isVideoPhoto(p) ? (
                      <VideoPoster photo={p} compact />
                    ) : (
                      <img
                        src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, useFastThumbnails)}
                        alt={p.fileName}
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (useFastThumbnails && img.dataset.fallbackStage !== 'full') {
                            img.dataset.fallbackStage = 'full';
                            img.src = resolvePhotoFullUrl(vaultRoot, p, linkedFolders);
                            return;
                          }
                          if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
                        }}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                ))}
              </div>
              {extraCount > 0 && (
                <div className="text-[10px] text-cv-muted text-right">
                  + {extraCount} more item{extraCount === 1 ? '' : 's'}
                </div>
              )}
            </div>
          )}

          {mode === 'category' && otherCategories.length > 0 && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-[11px] text-cv-text space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Not touched in Quarantine:
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {otherCategories.map((c) => (
                  <span
                    key={c.category}
                    className="px-2 py-0.5 rounded-full bg-cv-panel border border-cv-border text-[10px] font-medium"
                  >
                    {c.label}: <strong>{c.count}</strong> ({fmtBytes(c.bytes)})
                  </span>
                ))}
              </div>
            </div>
          )}

          {emptying && (
            <LiveProgressBar
              fallbackPhase={`Moving ${count} item(s) to Recycle Bin / Safe Trash...`}
              fallbackDetail="Creating catalog backup & saving audit log inside vault/logs/"
            />
          )}
        </div>

        <div className="px-5 py-3 border-t border-cv-border bg-cv-rail flex justify-end gap-2">
          <button
            disabled={emptying}
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border text-cv-text disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            disabled={emptying || count === 0}
            onClick={() => onConfirm(category)}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:brightness-110 disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            {emptying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {emptying ? 'Moving to Trash…' : 'Move to Recycle Bin / Trash'}
          </button>
        </div>
      </div>
    </div>
  );
}
