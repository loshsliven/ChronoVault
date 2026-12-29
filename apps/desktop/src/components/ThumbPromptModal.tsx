import { Camera, X, Zap } from 'lucide-react';

interface ThumbPromptModalProps {
  open: boolean;
  photoCount: number;
  maxCacheMb: number;
  onUseFastThumbs: () => void;
  onKeepFull: () => void;
}

export function ThumbPromptModal({
  open,
  photoCount,
  maxCacheMb,
  onUseFastThumbs,
  onKeepFull,
}: ThumbPromptModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden">
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold">Large Library Detected ({photoCount} Photos)</h2>
          </div>
          <button onClick={onKeepFull} className="p-1 rounded-lg text-cv-muted hover:text-cv-text">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <p className="text-cv-text">
            Want instant scrolling with cached <strong>400px Fast Thumbnails</strong> in the grid?
            This helps dramatically on USB / LaCie hard drives.
          </p>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30">
              <div className="font-semibold text-amber-300 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5" /> Grid View
              </div>
              <div className="text-cv-muted mt-1">Tiny 400px cache (max {maxCacheMb} MB)</div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30">
              <div className="font-semibold text-emerald-300 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5" /> Loupe / Compare
              </div>
              <div className="text-cv-muted mt-1">ALWAYS full-res original</div>
            </div>
          </div>
          <div className="text-[10px] text-cv-muted">
            You can switch this ON/OFF anytime from the Grid header pill or Settings.
          </div>
        </div>

        <div className="px-5 py-3 border-t border-cv-border bg-cv-rail flex justify-end gap-2">
          <button
            onClick={onKeepFull}
            className="px-3 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-muted"
          >
            Keep Full Photos
          </button>
          <button
            onClick={onUseFastThumbs}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cv-accent text-white hover:brightness-110 flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5" /> Use Fast Thumbnails
          </button>
        </div>
      </div>
    </div>
  );
}
