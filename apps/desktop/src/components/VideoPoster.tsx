import type { PhotoRecord } from '@chronovault/contracts';
import { Film, Play } from 'lucide-react';
import { formatBytesCompact } from './DashboardView';

interface VideoPosterProps {
  photo: PhotoRecord;
  compact?: boolean;
  onPlayClick?: (e: React.MouseEvent) => void;
}

/**
 * Lightweight zero-decode video card poster for grids/lists.
 * Prevents WebView2 from spawning dozens of heavy `<video>` decoders while scrolling.
 * Clicking the play medallion opens & plays the video immediately in one click.
 */
export function VideoPoster({ photo, compact = false, onPlayClick }: VideoPosterProps) {
  const ext = (photo.ext ?? photo.fileName.split('.').pop() ?? 'MP4').toUpperCase();
  const btnSize = compact ? 'w-8 h-8' : 'w-12 h-12';
  const iconSize = compact ? 'w-3.5 h-3.5' : 'w-5 h-5';

  return (
    <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-cyan-950 flex flex-col items-center justify-center relative select-none pointer-events-none">
      {onPlayClick ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlayClick(e);
          }}
          title={`Play ${photo.fileName}`}
          aria-label={`Play ${photo.fileName}`}
          className={`pointer-events-auto ${btnSize} rounded-full bg-black/55 hover:bg-cv-accent border border-white/35 hover:border-white/80 flex items-center justify-center shadow-lg transition-all duration-150 hover:scale-110 active:scale-95`}
        >
          <Play className={`${iconSize} text-white fill-white/95 ml-0.5`} />
        </button>
      ) : (
        <div
          className={`${btnSize} rounded-full bg-black/45 border border-white/30 flex items-center justify-center shadow-lg transition-transform duration-300 group-hover:scale-110`}
        >
          <Play className={`${iconSize} text-white fill-white/90 ml-0.5`} />
        </div>
      )}
      {!compact && (
        <div className="mt-2 inline-flex items-center gap-1.5 text-[10px] font-mono text-cyan-200/90">
          <Film className="w-3 h-3" />
          <span>{ext}</span>
          <span className="opacity-60">·</span>
          <span>{formatBytesCompact(photo.sizeBytes)}</span>
        </div>
      )}
    </div>
  );
}
