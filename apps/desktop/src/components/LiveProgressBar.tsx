import type { ProgressPayload } from '@chronovault/contracts';
import { Loader2, X } from 'lucide-react';

interface LiveProgressBarProps {
  progress?: ProgressPayload | null;
  fallbackPhase?: string;
  fallbackDetail?: string;
  compact?: boolean;
  onCancel?: () => void;
  cancelling?: boolean;
}

export function LiveProgressBar({
  progress,
  fallbackPhase = 'Working...',
  fallbackDetail = '',
  compact = false,
  onCancel,
  cancelling = false,
}: LiveProgressBarProps) {
  const phase = progress?.phase || fallbackPhase;
  const detail = progress?.detail || fallbackDetail;
  const current = progress?.current ?? 0;
  const total = progress?.total ?? 0;
  const determinate = total > 0;
  const pct = determinate ? Math.min(100, Math.round((current / total) * 100)) : 0;

  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-cv-text min-w-0">
          <Loader2 className="w-3.5 h-3.5 text-cv-accent animate-spin shrink-0" />
          <span className="truncate">{cancelling ? 'Cancelling…' : phase}</span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {determinate ? (
            <span className="font-mono text-[10px] text-cv-accent font-bold">
              {current} / {total} ({pct}%)
            </span>
          ) : (
            <span className="text-[10px] text-cv-muted font-medium animate-pulse">
              In progress…
            </span>
          )}
          {onCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={onCancel}
              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/50 text-rose-300 hover:bg-rose-500/35 text-[10px] font-semibold disabled:opacity-50 transition"
              title="Stop this action cleanly"
            >
              <X className="w-3 h-3" />
              {cancelling ? 'Stopping…' : 'Cancel'}
            </button>
          )}
        </div>
      </div>

      <div className="relative h-2 rounded-full bg-cv-elevated overflow-hidden border border-cv-border/60">
        {determinate ? (
          <div
            className="h-full rounded-full bg-gradient-to-r from-cv-accent via-sky-400 to-emerald-400 transition-all duration-200 relative overflow-hidden"
            style={{ width: `${Math.max(4, pct)}%` }}
          >
            <div className="absolute inset-0 cv-progress-shimmer" />
          </div>
        ) : (
          <div className="absolute inset-y-0 w-2/5 rounded-full bg-gradient-to-r from-transparent via-cv-accent to-transparent cv-progress-wave" />
        )}
      </div>

      {detail && (
        <div className="text-[10px] font-mono text-cv-muted truncate" title={detail}>
          {detail}
        </div>
      )}
    </div>
  );
}

interface LiveProgressDockProps {
  visible: boolean;
  progress: ProgressPayload | null;
  label?: string;
  onCancel?: () => void;
  cancelling?: boolean;
}

export function LiveProgressDock({
  visible,
  progress,
  label,
  onCancel,
  cancelling,
}: LiveProgressDockProps) {
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center sm:items-end sm:pb-11 px-4 pointer-events-none">
      <div className="pointer-events-auto w-full max-w-[460px] rounded-2xl bg-cv-panel border border-cv-accent/60 shadow-2xl px-4 py-3 cv-modal-in">
        <LiveProgressBar
          progress={progress}
          fallbackPhase={label ?? 'Processing vault...'}
          onCancel={onCancel}
          cancelling={cancelling}
        />
      </div>
    </div>
  );
}
