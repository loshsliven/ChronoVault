import type { ColorLabel, LinkedFolder, PhotoFlag, PhotoRecord, TagInfo } from '@chronovault/contracts';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  Flag,
  FolderOpen,
  Heart,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoPreviewUrl,
  resolvePhotoThumbUrl,
  resolveVideoStreamUrl,
} from '../api/client';
import { handleImgFallback } from '../assets/assetMap';
import { flagDisplay, formatFolderDisplayPath } from '../utils/curationMeta';
import { hapticSuccess, hapticTap, hapticTick, hapticWarning } from '../utils/haptics';
import { useI18n } from '../utils/i18n';
import type { ColorLabelNames } from '../utils/settings';
import { TagInput } from './TagInput';
import { StudioVideoPlayer } from './ui/StudioVideoPlayer';

interface LoupeViewProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photo: PhotoRecord | null;
  prevPhoto?: PhotoRecord | null;
  nextPhoto?: PhotoRecord | null;
  index: number;
  total: number;
  readOnly: boolean;
  allTags?: TagInfo[];
  colorLabelNames?: ColorLabelNames;
  scopeLabel?: string;
  onClearScope?: () => void;
  onBackToGrid: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenExternal?: (relPath: string) => void;
  onOpenInExplorer?: (relPath: string) => void;
  onCompareWithNext?: () => void;
  onAddTag?: (id: number, tag: string) => void;
  onRemoveTag?: (id: number, tag: string) => void;
  onCurate: (id: number, patch: { flag?: PhotoFlag; rating?: number; colorLabel?: ColorLabel }) => void;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LoupeView({
  vaultRoot,
  linkedFolders,
  photo,
  prevPhoto,
  nextPhoto,
  index,
  total,
  readOnly,
  allTags = [],
  colorLabelNames,
  scopeLabel,
  onClearScope,
  onBackToGrid,
  onPrev,
  onNext,
  onOpenExternal,
  onOpenInExplorer,
  onCompareWithNext,
  onAddTag,
  onRemoveTag,
  onCurate,
}: LoupeViewProps) {
  const { t } = useI18n();
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const touchSwipeRef = useRef<{
    x: number;
    y: number;
    px: number;
    py: number;
    time: number;
    axis: 'none' | 'x' | 'y';
  } | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const stageContentRef = useRef<HTMLDivElement>(null);
  const stageBackdropRef = useRef<HTMLDivElement>(null);
  const swipeHintRef = useRef<HTMLDivElement>(null);

  const [hiResLoaded, setHiResLoaded] = useState(false);

  const [showTagBar, setShowTagBar] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [distractionFree, setDistractionFree] = useState(false);
  const [slideshowPlaying, setSlideshowPlaying] = useState(false);
  const [slideshowSec, setSlideshowSec] = useState<3 | 5>(3);

  const isVideo = Boolean(photo && isVideoPhoto(photo));

  useEffect(() => {
    setZoomLevel(1);
    setPan({ x: 0, y: 0 });
    setHiResLoaded(false);
    if (photo && isVideoPhoto(photo)) {
      setSlideshowPlaying(false);
    }
  }, [photo?.id]);

  // Bidirectional memory-safe preload of screen-fit 1800px previews for prev & next photos
  useEffect(() => {
    const preloads: HTMLImageElement[] = [];
    for (const candidate of [nextPhoto, prevPhoto]) {
      if (!candidate || isVideoPhoto(candidate) || candidate.phash === 'corrupt') continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = resolvePhotoPreviewUrl(vaultRoot, candidate, linkedFolders, 1800);
      img.decode?.().catch(() => {});
      preloads.push(img);
    }
    return () => {
      for (const img of preloads) {
        img.src = '';
      }
    };
  }, [prevPhoto, nextPhoto, vaultRoot, linkedFolders]);

  // Slideshow timer (stops cleanly at end or on manual exit)
  useEffect(() => {
    if (!slideshowPlaying) return;
    if (index >= total - 1) {
      setSlideshowPlaying(false);
      return;
    }
    const id = window.setInterval(() => {
      onNext();
    }, slideshowSec * 1000);
    return () => window.clearInterval(id);
  }, [slideshowPlaying, slideshowSec, index, total, onNext]);

  // Loupe-specific shortcuts: T (tag bar), I (info overlay), Tab (distraction-free)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 't') {
        e.preventDefault();
        setShowTagBar((v) => !v);
      } else if (k === 'i') {
        e.preventDefault();
        setShowInfo((v) => !v);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setDistractionFree((v) => !v);
      } else if (k === 'z' && !isVideo) {
        e.preventDefault();
        setZoomLevel((z) => {
          const next = z > 1 ? 1 : 2;
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isVideo]);

  const applyZoom = (next: number) => {
    const clamped = Math.max(1, Math.min(3, Number(next.toFixed(2))));
    setZoomLevel(clamped);
    if (clamped <= 1) setPan({ x: 0, y: 0 });
  };

  if (!photo) {
    return (
      <div className="flex-1 flex flex-col min-h-0 bg-[#090b0f] relative overflow-hidden">
        <div className="h-10 shrink-0 px-3 bg-cv-rail border-b border-cv-border flex items-center justify-between gap-2 text-xs z-20">
          <button
            onClick={onBackToGrid}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-cv-text font-semibold transition"
            title="Return to Grid view (Esc or Space)"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Grid</span>
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-cv-muted">
          <span>No photo selected.</span>
          <button
            onClick={onBackToGrid}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cv-accent text-white text-xs font-semibold hover:brightness-110"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Main Grid
          </button>
        </div>
      </div>
    );
  }

  const badge = flagDisplay(photo.flag);
  const fastThumbSrc = resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, true, 180);
  const hiResSrc =
    zoomLevel > 1
      ? resolvePhotoFullUrl(vaultRoot, photo, linkedFolders)
      : resolvePhotoPreviewUrl(vaultRoot, photo, linkedFolders, 1800);
  const displayFolder = formatFolderDisplayPath(photo.relPath, linkedFolders);
  const photoTagSet = new Set(photo.tags.map((t) => t.toLowerCase()));
  const quickTagCandidates = allTags
    .filter((t) => !photoTagSet.has(t.name.toLowerCase()))
    .slice(0, 8);

  return (
    <div className="flex-1 flex flex-col min-h-0 cv-darkroom-stage relative overflow-hidden select-none">
      {/* Top Bar */}
      {!distractionFree && (
        <div className="min-h-[48px] cv-pt-safe shrink-0 px-3 py-1.5 bg-cv-rail/95 border-b border-cv-border flex items-center justify-between gap-2 text-xs z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={onBackToGrid}
              className="cv-press inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1 rounded-xl bg-cv-elevated border border-cv-border hover:border-cv-accent text-cv-text font-semibold transition shrink-0"
              title="Return (Esc or Space)"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{t('act.back')}</span>
              <kbd className="text-[9px] font-mono px-1 rounded bg-cv-bg border border-cv-border text-cv-muted hidden sm:inline">
                Esc
              </kbd>
            </button>

            {scopeLabel && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-cv-accent/15 border border-cv-accent/40 text-[11px] text-cv-accent truncate">
                <span className="truncate font-medium">
                  {scopeLabel} ({total})
                </span>
                {onClearScope && (
                  <button
                    onClick={onClearScope}
                    className="text-[10px] underline hover:text-cv-text shrink-0"
                    title="Cycle through all visible dates instead of only this date"
                  >
                    Show all
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {badge.text && (
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${badge.cls}`}>
                {badge.text}
              </span>
            )}
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-emerald-600/80 text-white text-[10px] font-bold">
              {isVideo ? 'VIDEO' : zoomLevel > 1 ? 'FULL ORIGINAL' : 'SCREEN-FIT'}
            </span>
            {!isVideo && typeof photo.sharpness === 'number' && (
              <span className="px-2 py-0.5 rounded-md bg-cv-bg border border-cv-border text-cv-muted text-[10px] font-mono hidden lg:inline">
                Sharp {Math.round(photo.sharpness)}
              </span>
            )}

            {/* Slideshow (photos only) */}
            {!isVideo && total > 1 && (
              <div className="hidden sm:flex items-center rounded-md bg-cv-elevated border border-cv-border overflow-hidden">
                <button
                  onClick={() => setSlideshowPlaying((p) => !p)}
                  className={`px-2 py-0.5 text-[10px] inline-flex items-center gap-1 ${
                    slideshowPlaying ? 'bg-cv-accent text-white font-semibold' : 'text-cv-text hover:bg-cv-bg'
                  }`}
                  title={slideshowPlaying ? 'Pause slideshow' : 'Start slideshow'}
                >
                  {slideshowPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span className="hidden md:inline">{slideshowPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  onClick={() => setSlideshowSec((s) => (s === 3 ? 5 : 3))}
                  className="px-1.5 py-0.5 text-[10px] font-mono text-cv-muted border-l border-cv-border hover:text-cv-text"
                  title="Toggle slideshow interval"
                >
                  {slideshowSec}s
                </button>
              </div>
            )}

            {onCompareWithNext && total > 1 && (
              <button
                onClick={onCompareWithNext}
                className="px-2 py-0.5 rounded-md bg-cv-elevated hover:border-sky-400 border border-cv-border text-[10px] text-sky-300 flex items-center gap-1"
                title="Compare this shot side-by-side with the next (C)"
              >
                <Columns2 className="w-3 h-3" />
                <span className="hidden md:inline">Compare</span>
              </button>
            )}

            {onOpenInExplorer && (
              <button
                onClick={() => onOpenInExplorer(photo.relPath)}
                className="px-1.5 py-0.5 rounded-md bg-cv-elevated hover:border-cv-accent border border-cv-border text-[10px] text-cv-muted hover:text-cv-text"
                title="Reveal file in Explorer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              onClick={() => setShowInfo((v) => !v)}
              className={`px-1.5 py-0.5 rounded-md border text-[10px] ${
                showInfo
                  ? 'bg-cv-accent/20 border-cv-accent text-cv-accent'
                  : 'bg-cv-elevated border-cv-border text-cv-muted hover:text-cv-text'
              }`}
              title="Toggle Info / EXIF Overlay (I)"
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setDistractionFree(true)}
              className="px-1.5 py-0.5 rounded-md bg-cv-elevated border border-cv-border text-cv-muted hover:text-cv-text"
              title="Distraction-free view (Tab)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {isVideo && onOpenExternal && (
              <button
                onClick={() => onOpenExternal(photo.relPath)}
                className="px-2 py-0.5 rounded-md bg-cv-elevated hover:border-cyan-400 border border-cv-border text-[10px] text-cyan-300 font-semibold flex items-center gap-1"
                title="Open video in system default media player"
              >
                <ExternalLink className="w-3 h-3" />
                <span className="hidden sm:inline">Player</span>
              </button>
            )}

            {!isVideo && (
              <div className="flex items-center rounded-md bg-cv-elevated border border-cv-border overflow-hidden text-[10px]">
                <button
                  onClick={() => applyZoom(zoomLevel - 0.5)}
                  disabled={zoomLevel <= 1}
                  className="px-1.5 py-0.5 hover:bg-cv-bg disabled:opacity-35"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3 h-3" />
                </button>
                <button
                  onClick={() => applyZoom(zoomLevel > 1 ? 1 : 2)}
                  className="px-1.5 py-0.5 font-mono border-x border-cv-border hover:bg-cv-bg min-w-[38px]"
                  title="Toggle Fit / 200% (Z)"
                >
                  {zoomLevel <= 1 ? 'Fit' : `${Math.round(zoomLevel * 100)}%`}
                </button>
                <button
                  onClick={() => applyZoom(zoomLevel + 0.5)}
                  disabled={zoomLevel >= 3}
                  className="px-1.5 py-0.5 hover:bg-cv-bg disabled:opacity-35"
                  title="Zoom in (loads full original)"
                >
                  <ZoomIn className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Media Stage */}
      <div
        ref={stageBackdropRef}
        className={`flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden relative transition-colors ${
          !isVideo && zoomLevel > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        onWheel={(e) => {
          if (isVideo) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.35 : -0.35;
          applyZoom(zoomLevel + delta);
        }}
        onMouseDown={(e) => {
          if (isVideo || zoomLevel <= 1 || e.button !== 0) return;
          setDragging(true);
          dragStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
        }}
        onMouseMove={(e) => {
          if (!dragging || !dragStartRef.current) return;
          const dx = e.clientX - dragStartRef.current.mx;
          const dy = e.clientY - dragStartRef.current.my;
          setPan({ x: dragStartRef.current.px + dx, y: dragStartRef.current.py + dy });
        }}
        onMouseUp={() => {
          setDragging(false);
          dragStartRef.current = null;
        }}
        onMouseLeave={() => {
          setDragging(false);
          dragStartRef.current = null;
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2 && !isVideo) {
            touchSwipeRef.current = null;
            const d = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY,
            );
            pinchRef.current = { dist: Math.max(10, d), startZoom: zoomLevel };
            return;
          }
          if (e.touches.length !== 1) {
            touchSwipeRef.current = null;
            pinchRef.current = null;
            return;
          }
          pinchRef.current = null;
          const t = e.touches[0];
          const now = Date.now();
          if (!isVideo && now - lastTapRef.current < 280) {
            lastTapRef.current = 0;
            hapticTick();
            applyZoom(zoomLevel > 1 ? 1 : 2);
            return;
          }
          lastTapRef.current = now;
          if (stageContentRef.current) {
            stageContentRef.current.style.transition = 'none';
          }
          touchSwipeRef.current = {
            x: t.clientX,
            y: t.clientY,
            px: pan.x,
            py: pan.y,
            time: now,
            axis: 'none',
          };
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current && !isVideo) {
            const d = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY,
            );
            const nextZoom = Math.max(1, Math.min(3.5, pinchRef.current.startZoom * (d / pinchRef.current.dist)));
            applyZoom(Number(nextZoom.toFixed(2)));
            return;
          }
          const st = touchSwipeRef.current;
          if (!st || e.touches.length !== 1) return;
          const t = e.touches[0];
          const dx = t.clientX - st.x;
          const dy = t.clientY - st.y;
          if (!isVideo && zoomLevel > 1) {
            setPan({ x: st.px + dx, y: st.py + dy });
            return;
          }
          if (st.axis === 'none' && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
            st.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
          }
          const el = stageContentRef.current;
          const hint = swipeHintRef.current;
          if (el) {
            if (st.axis === 'x') {
              el.style.transform = `translate3d(${dx * 0.55}px, 0, 0)`;
            } else if (st.axis === 'y') {
              if (dy > 0) {
                // Interactive 1:1 swipe-down dismiss physics
                const scale = Math.max(0.84, 1 - dy / 700);
                el.style.transform = `translate3d(0, ${dy}px, 0) scale(${scale})`;
                if (stageBackdropRef.current) {
                  stageBackdropRef.current.style.opacity = String(Math.max(0.25, 1 - dy / 420));
                }
                if (hint) {
                  hint.style.opacity = dy > 50 ? '1' : '0';
                  hint.textContent = dy > 100 ? 'Release to return to grid' : 'Pull down to close';
                  hint.dataset.tone = 'neutral';
                }
              } else if (dy < 0 && !readOnly) {
                // Interactive swipe-up to Move to Trash / Restore
                const pull = Math.abs(dy);
                el.style.transform = `translate3d(0, ${dy * 0.65}px, 0) scale(${Math.max(0.9, 1 - pull / 900)})`;
                if (hint) {
                  hint.style.opacity = pull > 40 ? '1' : '0';
                  const isRej = photo.flag === 'reject';
                  hint.textContent =
                    pull > 100
                      ? isRej
                        ? 'Release to Restore to Library'
                        : 'Release to Move to Trash'
                      : isRej
                        ? 'Swipe up to Restore'
                        : 'Swipe up to Move to Trash';
                  hint.dataset.tone = isRej ? 'restore' : 'trash';
                }
              }
            }
          }
        }}
        onTouchEnd={(e) => {
          pinchRef.current = null;
          const start = touchSwipeRef.current;
          touchSwipeRef.current = null;
          const el = stageContentRef.current;
          const hint = swipeHintRef.current;
          if (hint) hint.style.opacity = '0';
          if (stageBackdropRef.current) stageBackdropRef.current.style.opacity = '1';
          if (el) {
            el.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
            el.style.transform = 'translate3d(0, 0, 0) scale(1)';
          }
          if (!start || e.changedTouches.length !== 1) return;
          if (zoomLevel > 1) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          const dt = Date.now() - start.time;
          if (dt > 900) return;
          if (start.axis === 'x' && Math.abs(dx) > 52) {
            setSlideshowPlaying(false);
            if (dx < 0 && index < total - 1) {
              hapticTick();
              onNext();
            } else if (dx > 0 && index > 0) {
              hapticTick();
              onPrev();
            }
          } else if (start.axis === 'y' && dy > 100) {
            setSlideshowPlaying(false);
            hapticTick();
            onBackToGrid();
          } else if (start.axis === 'y' && dy < -100 && !readOnly) {
            setSlideshowPlaying(false);
            if (photo.flag === 'reject') {
              hapticSuccess();
              onCurate(photo.id, { flag: 'unflagged' });
            } else {
              hapticWarning();
              onCurate(photo.id, { flag: 'reject' });
            }
          }
        }}
      >
        {/* Floating Swipe Gesture Hint Pill (0 React re-renders during drag) */}
        <div
          ref={swipeHintRef}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/80 border border-white/20 text-white text-xs font-bold shadow-xl transition-opacity duration-100 whitespace-nowrap data-[tone=restore]:bg-emerald-600/95 data-[tone=trash]:bg-rose-600/95"
        />
        {distractionFree && (
          <button
            onClick={() => setDistractionFree(false)}
            className="absolute top-3 right-3 z-30 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/70 border border-white/20 text-[11px] text-white/90 hover:bg-black"
            title="Show controls (Tab)"
          >
            <Minimize2 className="w-3 h-3" /> Show UI
          </button>
        )}

        <button
          onClick={() => {
            setSlideshowPlaying(false);
            onPrev();
          }}
          disabled={index <= 0}
          className="absolute left-3 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/55 hover:bg-black/80 text-white disabled:opacity-20 border border-white/10"
          title="Previous item (←)"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {isVideo ? (
          <div className="w-full h-full min-h-0 flex items-center justify-center">
            <StudioVideoPlayer
              key={photo.id}
              src={resolveVideoStreamUrl(vaultRoot, photo, linkedFolders)}
              fileName={photo.fileName}
              autoPlay
              onOpenExternal={onOpenExternal ? () => onOpenExternal(photo.relPath) : undefined}
            />
          </div>
        ) : (
          <div
            ref={stageContentRef}
            className="relative w-full h-full flex items-center justify-center will-change-transform"
            onDoubleClick={() => applyZoom(zoomLevel > 1 ? 1 : 2)}
          >
            {/* Stage 1: Instant 400px thumb placeholder underneath */}
            {!hiResLoaded && (
              <img
                src={fastThumbSrc}
                alt=""
                aria-hidden="true"
                draggable={false}
                className={`max-w-full max-h-full object-contain rounded-md absolute pointer-events-none ${
                  photo.flag === 'reject' ? 'opacity-75' : 'opacity-90'
                }`}
              />
            )}
            {/* Stage 2: Screen-fit 1800px preview, smoothly upgraded to full original when zoomed > 1x */}
            <img
              key={photo.id}
              src={hiResSrc}
              alt={photo.fileName}
              decoding="async"
              draggable={false}
              onLoad={() => setHiResLoaded(true)}
              onError={(e) => {
                const img = e.currentTarget;
                const previewUrl = resolvePhotoPreviewUrl(vaultRoot, photo, linkedFolders, 1800);
                if (img.dataset.fallbackStage !== 'preview' && img.src !== previewUrl) {
                  img.dataset.fallbackStage = 'preview';
                  img.src = previewUrl;
                  return;
                }
                handleImgFallback(e);
              }}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomLevel})`,
                transformOrigin: 'center center',
              }}
              className={`max-w-full max-h-full object-contain rounded-md shadow-2xl transition-opacity duration-150 ${
                hiResLoaded ? 'opacity-100' : 'opacity-0'
              } ${photo.flag === 'reject' ? 'opacity-85' : ''}`}
            />
          </div>
        )}

        {/* Info / EXIF Overlay Corner Pill (I) */}
        {showInfo && (
          <div className="absolute top-3 left-3 z-20 max-w-xs p-3 rounded-xl bg-black/82 border border-white/15 text-[11px] text-white/90 space-y-1 shadow-xl">
            <div className="font-semibold truncate">{photo.fileName}</div>
            <div className="text-[10px] text-white/65 truncate" title={displayFolder}>
              {displayFolder}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 text-[10px] font-mono text-white/80">
              <span>Date:</span>
              <span className="text-right">{photo.takenAt ? photo.takenAt.slice(0, 16).replace('T', ' ') : '—'}</span>
              <span>Size:</span>
              <span className="text-right">{fmtSize(photo.sizeBytes)}</span>
              <span>Dims:</span>
              <span className="text-right">{photo.width && photo.height ? `${photo.width}×${photo.height}` : '—'}</span>
              <span>Type:</span>
              <span className="text-right uppercase">{photo.autoCategory}</span>
              {typeof photo.sharpness === 'number' && (
                <>
                  <span>Sharpness:</span>
                  <span className="text-right">{Math.round(photo.sharpness)}</span>
                </>
              )}
            </div>
            {photo.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1.5 border-t border-white/15">
                {photo.tags.map((t) => (
                  <span key={t} className="px-1.5 py-0.2 rounded-full bg-white/15 text-[10px]">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          onClick={() => {
            setSlideshowPlaying(false);
            onNext();
          }}
          disabled={index >= total - 1}
          className="absolute right-3 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/55 hover:bg-black/80 text-white disabled:opacity-20 border border-white/10"
          title="Next item (→)"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Inline Quick-Tag Strip (T) */}
      {!distractionFree && showTagBar && onAddTag && (
        <div className="shrink-0 px-4 py-2 bg-cv-panel border-t border-cv-border flex flex-wrap items-center gap-2 text-xs z-20">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-cv-accent">
            <Tag className="w-3.5 h-3.5" /> Tags
          </span>
          {photo.tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-accent/20 border border-cv-accent/40 text-cv-accent text-[11px]"
            >
              {t}
              {!readOnly && onRemoveTag && (
                <button
                  onClick={() => onRemoveTag(photo.id, t)}
                  className="hover:text-white rounded-full"
                  title={`Remove tag "${t}"`}
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </span>
          ))}
          {!readOnly && (
            <div className="w-48">
              <TagInput
                allTags={allTags}
                excludeTags={photo.tags}
                compact
                dropUp
                autoFocus
                placeholder="Add tag..."
                onSubmit={(tag) => onAddTag(photo.id, tag)}
                onCancel={() => setShowTagBar(false)}
              />
            </div>
          )}
          {!readOnly && quickTagCandidates.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pl-2 border-l border-cv-border">
              {quickTagCandidates.map((t) => (
                <button
                  key={t.id}
                  onClick={() => onAddTag(photo.id, t.name)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-bg border border-cv-border hover:border-cv-accent text-[10px] text-cv-muted hover:text-cv-text transition"
                >
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: t.colorHex }} />+{t.name}
                </button>
              ))}
            </div>
          )}
          <button
            onClick={() => setShowTagBar(false)}
            className="ml-auto p-1 rounded text-cv-muted hover:text-cv-text"
            title="Close tag bar (T)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bottom culling HUD */}
      {!distractionFree && (
        <div className="min-h-[56px] cv-pb-safe shrink-0 px-3 py-1.5 bg-cv-rail/95 border-t border-cv-border flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0 truncate">
            <span className="text-cv-muted font-mono mr-2">#{index + 1}/{total}</span>
            <span className="font-semibold text-cv-text">{photo.fileName}</span>
            {photo.width && photo.height && (
              <span className="text-cv-muted ml-2 hidden sm:inline">
                {photo.width}×{photo.height} · {fmtSize(photo.sizeBytes)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onAddTag && (
              <button
                onClick={() => setShowTagBar((v) => !v)}
                className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border inline-flex items-center gap-1 transition ${
                  showTagBar
                    ? 'bg-cv-accent/20 border-cv-accent text-cv-accent font-semibold'
                    : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
                }`}
                title="Quick Tag bar (T)"
              >
                <Tag className="w-4 h-4" />
                <span className="hidden sm:inline">{photo.tags.length > 0 ? photo.tags.length : 'Tag'}</span>
              </button>
            )}

            {/* Flag buttons (Restore to Library / Move to Trash) */}
            <button
              disabled={readOnly}
              onClick={() => {
                if (photo.flag === 'reject') hapticSuccess();
                else hapticWarning();
                onCurate(photo.id, { flag: photo.flag === 'reject' ? 'unflagged' : 'reject' });
              }}
              className={`cv-press min-h-[40px] px-3 py-1.5 rounded-xl border transition inline-flex items-center gap-1.5 font-semibold ${
                photo.flag === 'reject'
                  ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white shadow-sm'
                  : 'bg-cv-bg border-cv-border text-cv-muted hover:text-rose-400 hover:border-rose-500/50'
              }`}
              title={photo.flag === 'reject' ? 'Restore to Library (U)' : 'Move to Trash (X)'}
            >
              {photo.flag === 'reject' ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>{t('act.restore')}</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('act.trash')}</span>
                </>
              )}
            </button>

            {/* Favorite toggle */}
            <button
              disabled={readOnly}
              onClick={() => {
                hapticTap();
                onCurate(photo.id, { rating: photo.rating > 0 ? 0 : 5 });
              }}
              className={`cv-press min-h-[40px] px-3 py-1.5 rounded-xl border inline-flex items-center gap-1.5 transition font-semibold ${
                photo.rating > 0
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                  : 'bg-cv-bg border-cv-border text-cv-muted hover:text-rose-400'
              }`}
              title="Toggle Favorite (F)"
            >
              <Heart className={`w-4 h-4 ${photo.rating > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span className="hidden sm:inline">{photo.rating > 0 ? 'Fav' : 'Fav'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
