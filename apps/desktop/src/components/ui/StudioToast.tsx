import { AlertTriangle, CheckCircle2, FolderOpen, Info, Layers, RotateCcw, Tag, Trash2, X } from 'lucide-react';
import { GifAsset } from '../GifAsset';

export type StudioToastKind = 'working' | 'success' | 'info' | 'error';

export type StudioToastStackAccent = 'collection' | 'tag' | 'reject' | 'export';

export interface StudioToastStackPreview {
  thumbs: string[];
  count: number;
  subtitle?: string;
  accent?: StudioToastStackAccent;
}

export interface StudioToastData {
  id: number;
  kind: StudioToastKind;
  title: string;
  detail?: string;
  icon?: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  stackPreview?: StudioToastStackPreview;
}

interface StudioToastProps {
  toast: StudioToastData | null;
  onDismiss: () => void;
}

export function StudioToast({ toast, onDismiss }: StudioToastProps) {
  if (!toast) return null;

  const isWorking = toast.kind === 'working';
  const duration = toast.durationMs ?? (toast.actionLabel ? 5600 : 3400);

  const ringClass =
    toast.kind === 'error'
      ? 'border-rose-500/50 shadow-[0_24px_64px_-12px_rgba(225,29,72,0.35),0_0_0_1px_rgba(244,63,94,0.18)]'
      : toast.kind === 'success'
        ? 'border-emerald-500/45 shadow-[0_24px_64px_-12px_rgba(16,185,129,0.32),0_0_0_1px_rgba(16,185,129,0.16)]'
        : toast.kind === 'working'
          ? 'border-cv-accent/55 shadow-[0_24px_64px_-12px_rgba(59,130,246,0.32),0_0_0_1px_rgb(var(--cv-accent)/0.2)]'
          : 'border-cv-border shadow-[0_24px_64px_-12px_rgba(0,0,0,0.45),0_0_0_1px_rgb(var(--cv-accent)/0.14)]';

  const barColor =
    toast.kind === 'error'
      ? 'bg-rose-500'
      : toast.kind === 'success'
        ? 'bg-emerald-500'
        : 'bg-cv-accent';

  /* Fanned 3-Photo Stack Showcase Card (Collections, Batch Tag, Reject Extras, Export) */
  if (toast.stackPreview && toast.stackPreview.thumbs.length > 0 && !isWorking) {
    const sp = toast.stackPreview;
    const thumbs = sp.thumbs.slice(0, 3);
    const accent = sp.accent ?? 'collection';
    const badgeColor =
      accent === 'reject'
        ? 'bg-rose-500/90 text-white'
        : accent === 'export'
          ? 'bg-emerald-500/90 text-emerald-950'
          : accent === 'tag'
            ? 'bg-amber-500/90 text-amber-950'
            : 'bg-cv-accent text-white';

    const AccentIcon =
      accent === 'reject'
        ? Trash2
        : accent === 'export'
          ? FolderOpen
          : accent === 'tag'
            ? Tag
            : Layers;

    return (
      <div
        className="fixed inset-0 z-[80] pointer-events-none flex items-center justify-center p-4"
        role="status"
        aria-live="polite"
      >
        <div
          key={toast.id}
          className={`pointer-events-auto relative w-[340px] max-w-[92vw] rounded-2xl bg-cv-panel/95 cv-studio-frost cv-surface-sheen border overflow-hidden cv-center-toast-in ${ringClass}`}
        >
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="absolute top-3 right-3 z-20 p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <div className="px-6 pt-6 pb-5 flex flex-col items-center text-center">
            {/* Fanned 3-Photo Thumbnail Stack */}
            <div className="relative h-[108px] w-[190px] mb-4 flex items-center justify-center">
              {thumbs.length >= 3 && (
                <div className="cv-stack-fan-l absolute w-[88px] h-[88px] rounded-xl overflow-hidden border border-white/20 shadow-lg bg-cv-elevated">
                  <img src={thumbs[2]} alt="" className="w-full h-full object-cover" />
                </div>
              )}
              {thumbs.length >= 2 && (
                <div className="cv-stack-fan-r absolute w-[88px] h-[88px] rounded-xl overflow-hidden border border-white/20 shadow-lg bg-cv-elevated">
                  <img src={thumbs[1]} alt="" className="w-full h-full object-cover" />
                </div>
              )}
              <div className="cv-stack-fan-c relative z-10 w-[96px] h-[96px] rounded-xl overflow-hidden border-2 border-white/30 shadow-[0_14px_30px_-8px_rgba(0,0,0,0.65)] bg-cv-elevated">
                <img src={thumbs[0]} alt="" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                <div className={`absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shadow ${badgeColor}`}>
                  <AccentIcon className="w-2.5 h-2.5" />
                  <span>{sp.count}</span>
                </div>
              </div>
            </div>

            {/* Title & Subtitle */}
            <div className="text-[15px] font-bold text-cv-text leading-snug tracking-tight max-w-full truncate">
              {toast.title}
            </div>
            {(sp.subtitle || toast.detail) && (
              <div className="text-[11.5px] text-cv-muted mt-1 leading-snug break-words">
                {sp.subtitle ?? toast.detail}
              </div>
            )}

            {/* Action Row */}
            {toast.actionLabel && toast.onAction && (
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    onDismiss();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 text-emerald-950 text-[12px] font-bold hover:brightness-110 transition shadow-sm"
                >
                  {toast.actionLabel.toLowerCase() === 'undo' ? (
                    <RotateCcw className="w-3.5 h-3.5" />
                  ) : (
                    <FolderOpen className="w-3.5 h-3.5" />
                  )}
                  {toast.actionLabel}
                </button>
              </div>
            )}
          </div>

          <div className="h-[3px] w-full bg-cv-border/40 overflow-hidden relative">
            <div
              className={`h-full origin-left ${barColor} cv-toast-progress`}
              style={{ animationDuration: `${duration}ms` }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[80] pointer-events-none flex items-center justify-center p-4"
      role="status"
      aria-live="polite"
    >
      <div
        key={toast.id}
        className={`pointer-events-auto relative min-w-[290px] max-w-[440px] rounded-2xl bg-cv-panel/95 cv-studio-frost cv-surface-sheen border overflow-hidden cv-center-toast-in ${ringClass}`}
      >
        <div className="px-4 py-3.5 flex items-center gap-3.5">
          {/* Bespoke Status Medallion */}
          <div className="shrink-0">
            {toast.icon && !isWorking ? (
              <div className="w-10 h-10 rounded-xl overflow-hidden border border-cv-border shadow-sm">
                <GifAsset src={toast.icon} alt="" className="w-full h-full object-cover" />
              </div>
            ) : toast.kind === 'working' ? (
              <div className="relative w-10 h-10 rounded-xl bg-cv-accent/15 border border-cv-accent/35 flex items-center justify-center">
                <span className="w-5 h-5 rounded-full border-2 border-cv-accent/30 border-t-cv-accent animate-spin" />
              </div>
            ) : toast.kind === 'success' ? (
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            ) : toast.kind === 'error' ? (
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-cv-accent/15 border border-cv-accent/35 flex items-center justify-center text-cv-accent">
                <Info className="w-5 h-5" />
              </div>
            )}
          </div>

          {/* Primary Title & Detail */}
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-cv-text leading-snug">
              {toast.title}
            </div>
            {toast.detail && (
              <div className="text-[11px] text-cv-muted mt-0.5 leading-snug break-words">
                {toast.detail}
              </div>
            )}
          </div>

          {/* Optional Action Button & Dismiss */}
          <div className="flex items-center gap-1.5 shrink-0">
            {toast.actionLabel && toast.onAction && !isWorking && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  onDismiss();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cv-accent text-white text-[11px] font-semibold hover:brightness-110 transition shadow-sm"
              >
                {toast.actionLabel.toLowerCase() === 'undo' && <RotateCcw className="w-3 h-3" />}
                {toast.actionLabel}
              </button>
            )}
            {!isWorking && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss notification"
                className="p-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Thin bottom countdown / indeterminate bar */}
        <div className="h-[3px] w-full bg-cv-border/40 overflow-hidden relative">
          {isWorking ? (
            <div className="absolute inset-y-0 w-2/5 rounded-full bg-gradient-to-r from-transparent via-cv-accent to-transparent cv-progress-wave" />
          ) : (
            <div
              className={`h-full origin-left ${barColor} cv-toast-progress`}
              style={{ animationDuration: `${duration}ms` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
