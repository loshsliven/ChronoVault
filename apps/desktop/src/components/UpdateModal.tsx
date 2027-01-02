import { Download, ExternalLink, FolderOpen, Loader2, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { UpdateCheckResult, UpdateProgressPayload } from '../utils/updater';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';

interface UpdateModalProps {
  update: UpdateCheckResult;
  updating?: boolean;
  progress?: UpdateProgressPayload | null;
  onAutoInstall?: (update: UpdateCheckResult) => void;
  onInstallFromFile?: () => void;
  onDownload: (url: string) => void;
  onSkipVersion: (version: string) => void;
  onClose: () => void;
}

export function UpdateModal({
  update,
  updating = false,
  progress = null,
  onAutoInstall,
  onInstallFromFile,
  onDownload,
  onSkipVersion,
  onClose,
}: UpdateModalProps) {
  const { t } = useI18n();
  const isAndroid = update.platformKey === 'android';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={() => {
        if (!updating) onClose();
      }}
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
                ChronoVault v{update.latestVersion} {t('update.available')}
              </h2>
              <div className="text-[11px] text-cv-muted">
                {t('update.youHave')} <span className="font-mono">v{update.currentVersion}</span>
                {update.released ? ` · ${update.released}` : ''}
              </div>
            </div>
          </div>
          {!updating && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 text-xs">
          {update.notes.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-cv-muted">
                {t('update.whatsNew')}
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
              {t('update.safeNotice')}
            </span>
          </div>

          {updating && (
            <div className="p-3 rounded-xl bg-cv-bg border border-cv-accent/40 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-cv-text">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cv-accent" />
                  {progress?.message || t('update.preparing')}
                </span>
                {progress && progress.totalBytes > 0 && (
                  <span className="font-mono text-cv-muted">
                    {progress.percent}%
                  </span>
                )}
              </div>
              <div className="h-1.5 rounded-full bg-cv-elevated overflow-hidden">
                <div
                  className="h-full bg-cv-accent transition-all duration-200"
                  style={{ width: `${Math.max(8, progress?.percent ?? 15)}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            {!isAndroid && onAutoInstall ? (
              <>
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => onAutoInstall(update)}
                  className="w-full py-2.5 px-4 rounded-xl bg-cv-accent text-white font-semibold hover:brightness-110 inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
                >
                  {updating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>
                    {updating
                      ? t('update.updating')
                      : `${t('update.installNow')}${update.sizeBytes > 0 ? ` · ${formatBytesCompact(update.sizeBytes)}` : ''}`}
                  </span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => onDownload(update.downloadUrl)}
                    title="Save the release file to update manually or update a portable drive later"
                    className="py-2 px-3 rounded-xl bg-cv-elevated border border-cv-border hover:border-cv-accent text-cv-text font-medium inline-flex items-center justify-center gap-1.5 text-[11px] transition disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('update.downloadFileOnly')}</span>
                  </button>
                  {onInstallFromFile && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={onInstallFromFile}
                      title="Already downloaded the .zip / .AppImage / .dmg? Point ChronoVault at it to update in place"
                      className="py-2 px-3 rounded-xl bg-cv-elevated border border-cv-border hover:border-cv-accent text-cv-text font-medium inline-flex items-center justify-center gap-1.5 text-[11px] transition disabled:opacity-50"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{t('update.installFromFile')}</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => (onAutoInstall ? onAutoInstall(update) : onDownload(update.downloadUrl))}
                  className="w-full py-2.5 px-4 rounded-xl bg-cv-accent text-white font-semibold hover:brightness-110 inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
                >
                  {updating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    {updating
                      ? t('update.updating')
                      : `${t('update.downloadFor')} ${update.platformLabel}${update.sizeBytes > 0 ? ` · ${formatBytesCompact(update.sizeBytes)}` : ''}`}
                  </span>
                </button>
                {isAndroid && (
                  <p className="text-[10.5px] text-cv-muted text-center leading-relaxed">
                    {t('update.androidTip')}
                  </p>
                )}
              </>
            )}

            {!updating && (
              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSkipVersion(update.latestVersion)}
                  className="text-cv-muted hover:text-cv-text hover:underline"
                >
                  {t('update.skip')} v{update.latestVersion}
                </button>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onDownload(update.releaseUrl)}
                    className="inline-flex items-center gap-1 text-cv-muted hover:text-cv-accent"
                  >
                    {t('update.releasePage')} <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1 rounded-lg bg-cv-elevated border border-cv-border text-cv-text hover:border-cv-accent font-medium"
                  >
                    {t('update.later')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
