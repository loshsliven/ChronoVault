import { Download, ExternalLink, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { UpdateCheckResult } from '../utils/updater';
import { formatBytesCompact } from './DashboardView';

interface UpdateModalProps {
  update: UpdateCheckResult;
  onDownload: (url: string) => void;
  onSkipVersion: (version: string) => void;
  onClose: () => void;
}

export function UpdateModal({
  update,
  onDownload,
  onSkipVersion,
  onClose,
}: UpdateModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-cv-panel border border-cv-accent/50 rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-cv-accent/15 text-cv-accent shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-cv-text truncate">
                ChronoVault v{update.latestVersion} Available
              </h2>
              <div className="text-[11px] text-cv-muted">
                You have <span className="font-mono">v{update.currentVersion}</span>
                {update.released ? ` · Released ${update.released}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {update.notes.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted">
                What&apos;s New
              </div>
              <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-[11px] text-cv-text leading-relaxed">
                {update.notes.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-cv-accent mt-1.5 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[11px] text-cv-muted leading-relaxed">
              A newer version of ChronoVault is ready to download with the latest improvements and fixes.
            </p>
          )}

          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-cv-text">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Your indexed library, tags, and linked folders stay intact when you update.
            </span>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => onDownload(update.downloadUrl)}
              className="w-full py-2.5 px-4 rounded-xl bg-cv-accent text-white font-semibold hover:brightness-110 inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <Download className="w-4 h-4" />
              <span>
                Download for {update.platformLabel}
                {update.sizeBytes > 0 ? ` · ${formatBytesCompact(update.sizeBytes)}` : ''}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onSkipVersion(update.latestVersion)}
                className="text-cv-muted hover:text-cv-text hover:underline"
              >
                Skip v{update.latestVersion}
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onDownload(update.releaseUrl)}
                  className="inline-flex items-center gap-1 text-cv-muted hover:text-cv-accent"
                >
                  Release Page <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1 rounded-lg bg-cv-elevated border border-cv-border text-cv-text hover:border-cv-accent font-medium"
                >
                  Later
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
