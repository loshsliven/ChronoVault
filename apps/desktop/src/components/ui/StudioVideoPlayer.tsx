import {
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface StudioVideoPlayerProps {
  src: string;
  fileName: string;
  autoPlay?: boolean;
  compact?: boolean;
  onOpenExternal?: () => void;
}

const SPEED_STEPS = [1, 1.5, 2, 0.5] as const;

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Custom uncropped studio video player with instant Range-safe autoplay,
 * graceful muted fallback, bespoke timeline scrubber, speed/loop controls,
 * fullscreen, and full hardware decoder cleanup on unmount/src switch.
 */
export function StudioVideoPlayer({
  src,
  fileName,
  autoPlay = true,
  compact = false,
  onOpenExternal,
}: StudioVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const autoPlayedSrcRef = useRef<string>('');
  const flashTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [mutedAutoplayNotice, setMutedAutoplayNotice] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [looping, setLooping] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [flashIcon, setFlashIcon] = useState<'play' | 'pause' | null>(null);

  const playbackRate = SPEED_STEPS[speedIdx];

  // Reset state & release hardware decoder cleanly whenever src changes or unmounts
  useEffect(() => {
    setLoading(true);
    setError(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setMutedAutoplayNotice(false);
    autoPlayedSrcRef.current = '';

    const el = videoRef.current;
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    };
  }, [src]);

  // Keep element volume/muted/loop/rate synced
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = muted;
    el.loop = looping;
    el.playbackRate = playbackRate;
  }, [volume, muted, looping, playbackRate]);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const triggerFlash = useCallback((kind: 'play' | 'pause') => {
    setFlashIcon(kind);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashIcon(null);
      flashTimerRef.current = null;
    }, 450);
  }, []);

  const attemptAutoPlay = useCallback(() => {
    if (!autoPlay || autoPlayedSrcRef.current === src) return;
    const el = videoRef.current;
    if (!el) return;
    autoPlayedSrcRef.current = src;
    el.play()
      .then(() => {
        setPlaying(true);
        setMutedAutoplayNotice(false);
      })
      .catch((err) => {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError') {
          el.muted = true;
          setMuted(true);
          el.play()
            .then(() => {
              setPlaying(true);
              setMutedAutoplayNotice(true);
            })
            .catch(() => setPlaying(false));
        }
      });
  }, [autoPlay, src]);

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || error) return;
    if (el.paused || el.ended) {
      el.play()
        .then(() => {
          setPlaying(true);
          triggerFlash('play');
        })
        .catch(() => {
          el.muted = true;
          setMuted(true);
          void el.play().then(() => {
            setPlaying(true);
            setMutedAutoplayNotice(true);
            triggerFlash('play');
          });
        });
    } else {
      el.pause();
      setPlaying(false);
      triggerFlash('pause');
    }
  }, [error, triggerFlash]);

  const seekBy = useCallback((delta: number) => {
    const el = videoRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const next = Math.max(0, Math.min(el.duration, el.currentTime + delta));
    el.currentTime = next;
    setCurrentTime(next);
  }, []);

  const seekToClientX = useCallback((clientX: number) => {
    const bar = timelineRef.current;
    const el = videoRef.current;
    if (!bar || !el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const target = ratio * el.duration;
    el.currentTime = target;
    setCurrentTime(target);
  }, []);

  // Drag scrubbing on timeline
  useEffect(() => {
    if (!scrubbing) return;
    const onMove = (e: MouseEvent) => seekToClientX(e.clientX);
    const onUp = () => setScrubbing(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [scrubbing, seekToClientX]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const toggleMute = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (muted || el.muted || volume === 0) {
      const nextVol = volume === 0 ? 0.75 : volume;
      setVolume(nextVol);
      setMuted(false);
      el.volume = nextVol;
      el.muted = false;
      setMutedAutoplayNotice(false);
    } else {
      setMuted(true);
      el.muted = true;
    }
  }, [muted, volume]);

  // Keyboard shortcuts for active non-compact video player
  useEffect(() => {
    if (compact) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space' || k === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (k === 'j') {
        e.preventDefault();
        seekBy(-5);
      } else if (k === 'l') {
        e.preventDefault();
        seekBy(5);
      } else if (k === 'm') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compact, seekBy, toggleMute, togglePlay]);

  const ext = (fileName.split('.').pop() ?? 'VIDEO').toUpperCase();
  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      className="w-full h-full flex flex-col min-h-0 overflow-hidden bg-black rounded-xl border border-white/10 shadow-2xl relative select-none"
    >
      {/* Uncropped Video Viewport */}
      <div
        className="flex-1 min-h-0 w-full relative flex items-center justify-center overflow-hidden bg-black"
        onClick={() => {
          if (!error) togglePlay();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!error) toggleFullscreen();
        }}
      >
        {loading && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 z-10 pointer-events-none gap-2 text-xs text-white/90">
            <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
            <span>Loading video…</span>
          </div>
        )}

        {mutedAutoplayNotice && playing && !error && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            className="absolute top-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/80 border border-white/25 text-white text-[11px] font-semibold shadow-lg hover:bg-black transition"
          >
            <VolumeX className="w-3.5 h-3.5 text-amber-400" />
            Muted · Click to Unmute
          </button>
        )}

        {/* Center Play overlay when paused (or brief flash on toggle) */}
        {!error && !loading && (!playing || flashIcon) && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div
              className={`${
                compact ? 'w-11 h-11' : 'w-16 h-16'
              } rounded-full bg-black/60 border border-white/30 backdrop-blur-sm flex items-center justify-center shadow-2xl transition-opacity duration-200 ${
                flashIcon ? 'opacity-95 scale-105' : 'opacity-90'
              }`}
            >
              {flashIcon === 'play' ? (
                <Play className={`${compact ? 'w-5 h-5' : 'w-7 h-7'} text-white fill-white ml-0.5`} />
              ) : flashIcon === 'pause' ? (
                <Pause className={`${compact ? 'w-5 h-5' : 'w-7 h-7'} text-white fill-white`} />
              ) : (
                <Play className={`${compact ? 'w-5 h-5' : 'w-7 h-7'} text-white fill-white ml-0.5`} />
              )}
            </div>
          </div>
        )}

        {error ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="p-6 rounded-2xl bg-cv-panel border border-cv-border text-center space-y-3 max-w-sm mx-4"
          >
            <div className="text-sm font-semibold text-cv-text">
              Codec not supported in built-in player
            </div>
            <p className="text-xs text-cv-muted leading-relaxed">
              This <strong>.{ext.toLowerCase()}</strong> file uses a codec (such as HEVC/H.265) that the embedded preview window can&apos;t decode directly.
            </p>
            {onOpenExternal && (
              <button
                type="button"
                onClick={onOpenExternal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cv-accent text-white text-xs font-semibold hover:brightness-110 transition shadow-sm"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open in System Player
              </button>
            )}
          </div>
        ) : (
          <video
            ref={videoRef}
            src={src}
            preload="auto"
            playsInline
            onLoadStart={() => setLoading(true)}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (Number.isFinite(el.duration)) setDuration(el.duration);
              setLoading(false);
            }}
            onCanPlay={() => {
              setLoading(false);
              attemptAutoPlay();
            }}
            onLoadedData={() => setLoading(false)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              if (scrubbing) return;
              const el = e.currentTarget;
              setCurrentTime(el.currentTime);
              if (el.buffered.length > 0) {
                setBufferedEnd(el.buffered.end(el.buffered.length - 1));
              }
            }}
            onProgress={(e) => {
              const el = e.currentTarget;
              if (el.buffered.length > 0) {
                setBufferedEnd(el.buffered.end(el.buffered.length - 1));
              }
            }}
            onError={() => {
              setLoading(false);
              setError(true);
              setPlaying(false);
            }}
            className="w-full h-full max-w-full max-h-full object-contain cursor-pointer"
          />
        )}
      </div>

      {/* Bespoke Docked Studio Control Bar (never clips or overlaps video frame) */}
      {!error && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 px-3 py-2 bg-[#0d1016] border-t border-white/10 flex flex-col gap-1.5 text-white"
        >
          {/* Scrubber Timeline */}
          <div
            ref={timelineRef}
            onMouseDown={(e) => {
              e.preventDefault();
              setScrubbing(true);
              seekToClientX(e.clientX);
            }}
            className="group relative h-3 flex items-center cursor-pointer"
          >
            <div className="w-full h-1 group-hover:h-1.5 transition-all rounded-full bg-white/15 relative overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-white/25 rounded-full"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${playedPct}%`, backgroundColor: 'rgb(var(--cv-accent))' }}
              />
            </div>
            <span
              className="w-3 h-3 rounded-full bg-white shadow border-2 pointer-events-none absolute -translate-x-1/2 scale-0 group-hover:scale-100 transition-transform"
              style={{
                left: `${playedPct}%`,
                borderColor: 'rgb(var(--cv-accent))',
              }}
            />
          </div>

          {/* Control Buttons Row */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={togglePlay}
                title="Play / Pause (Space)"
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition shrink-0"
              >
                {playing ? (
                  <Pause className="w-3.5 h-3.5 fill-white" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                )}
              </button>

              {!compact && (
                <>
                  <button
                    type="button"
                    onClick={() => seekBy(-5)}
                    title="Back 5s (J)"
                    className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(5)}
                    title="Forward 5s (L)"
                    className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              <span className="font-mono text-[10.5px] text-white/85 tabular-nums whitespace-nowrap ml-1">
                {fmtTime(currentTime)} <span className="text-white/40">/</span> {fmtTime(duration)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  title="Mute / Unmute (M)"
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                {!compact && (
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      setMuted(v === 0);
                      if (v > 0) setMutedAutoplayNotice(false);
                    }}
                    className="w-16"
                    aria-label="Volume"
                  />
                )}
              </div>

              {!compact && (
                <>
                  <button
                    type="button"
                    onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_STEPS.length)}
                    title="Playback speed"
                    className="px-1.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono text-[10px] font-semibold transition min-w-[34px]"
                  >
                    {playbackRate}×
                  </button>
                  <button
                    type="button"
                    onClick={() => setLooping((v) => !v)}
                    title="Toggle loop"
                    className={`p-1.5 rounded-lg transition ${
                      looping
                        ? 'bg-cv-accent/30 text-sky-300'
                        : 'text-white/70 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {onOpenExternal && (
                <button
                  type="button"
                  onClick={onOpenExternal}
                  title="Open in system media player"
                  className="p-1.5 rounded-lg text-white/75 hover:text-cyan-300 hover:bg-white/10 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                title="Fullscreen (Double-click video)"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
