import type { ColorLabel, LinkedFolder, PhotoFlag, PhotoRecord, TagInfo } from '@chronovault/contracts';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  FolderOpen,
  Heart,
  Link2,
  Maximize2,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../utils/i18n';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoPreviewUrl,
  resolvePhotoThumbUrl,
  resolveVideoStreamUrl,
} from '../api/client';
import { handleImgFallback } from '../assets/assetMap';
import { COLOR_LABEL_META, flagDisplay, getColorLabelName } from '../utils/curationMeta';
import type { ColorLabelNames } from '../utils/settings';
import { TagInput } from './TagInput';
import { SharpnessHelpTrigger } from './ui/StudioControls';
import { StudioVideoPlayer } from './ui/StudioVideoPlayer';

interface CompareViewProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  left: PhotoRecord | null;
  right: PhotoRecord | null;
  candidates?: PhotoRecord[];
  allTags?: TagInfo[];
  colorLabelNames?: ColorLabelNames;
  readOnly: boolean;
  onBackToGrid: () => void;
  onOpenLoupe?: (id: number) => void;
  onAddTag?: (id: number, tag: string) => void;
  onOpenInExplorer?: (relPath: string) => void;
  onCurate: (id: number, patch: { flag?: PhotoFlag; rating?: number; colorLabel?: ColorLabel }) => void;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function CompareImage({
  vaultRoot,
  linkedFolders,
  photo,
  zoom,
  pan,
  onWheel,
  onMouseDown,
}: {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photo: PhotoRecord;
  zoom: number;
  pan: { x: number; y: number };
  onWheel: (e: React.WheelEvent) => void;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
  }, [photo.id, zoom > 1]);

  const thumbSrc = resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, true, 180);
  const targetSrc =
    zoom > 1
      ? resolvePhotoFullUrl(vaultRoot, photo, linkedFolders)
      : resolvePhotoPreviewUrl(vaultRoot, photo, linkedFolders, 1800);

  return (
    <div
      className={`w-full h-full flex items-center justify-center relative overflow-hidden ${
        zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
      onWheel={onWheel}
      onMouseDown={onMouseDown}
    >
      {!loaded && (
        <img
          src={thumbSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="max-w-full max-h-full object-contain rounded absolute opacity-90 pointer-events-none"
        />
      )}
      <img
        key={photo.id}
        src={targetSrc}
        alt={photo.fileName}
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(true)}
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
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transformOrigin: 'center center',
        }}
        className={`max-w-full max-h-full object-contain rounded transition-opacity duration-150 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${photo.flag === 'reject' ? 'opacity-45' : ''}`}
      />
    </div>
  );
}

export function CompareView({
  vaultRoot,
  linkedFolders,
  left,
  right,
  candidates = [],
  allTags = [],
  colorLabelNames,
  readOnly,
  onBackToGrid,
  onOpenLoupe,
  onAddTag,
  onOpenInExplorer,
  onCurate,
}: CompareViewProps) {
  const { t } = useI18n();
  const [championId, setChampionId] = useState<number | null>(left?.id ?? null);
  const [challengerIdx, setChallengerIdx] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [syncZoom, setSyncZoom] = useState(true);
  const [activeTagPane, setActiveTagPane] = useState<number | null>(null);
  const [paneZoom, setPaneZoom] = useState<Record<number, { zoom: number; pan: { x: number; y: number } }>>({});

  const dragRef = useRef<{ paneId: number; mx: number; my: number; px: number; py: number } | null>(null);

  const pool = useMemo(() => {
    if (candidates.length >= 2) return candidates;
    const arr: PhotoRecord[] = [];
    if (left) arr.push(left);
    if (right && right.id !== left?.id) arr.push(right);
    return arr;
  }, [candidates, left, right]);

  useEffect(() => {
    setChampionId(left?.id ?? pool[0]?.id ?? null);
    setChallengerIdx(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPaneZoom({});
  }, [left?.id, right?.id]);

  const champion = pool.find((p) => p.id === championId) ?? left ?? pool[0] ?? null;
  const challengers = useMemo(
    () => pool.filter((p) => p.id !== champion?.id),
    [pool, champion?.id],
  );
  const safeIdx = challengers.length > 0 ? Math.max(0, Math.min(challengerIdx, challengers.length - 1)) : 0;
  const candidate = challengers[safeIdx] ?? right ?? null;

  // Step candidate with Left/Right arrows inside CompareView
  useEffect(() => {
    if (challengers.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        e.stopPropagation();
        setChallengerIdx((i) => Math.min(challengers.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.stopPropagation();
        setChallengerIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [challengers.length]);

  const setViewZoom = (next: number) => {
    const clamped = Math.max(1, Math.min(3, Number(next.toFixed(2))));
    setZoom(clamped);
    if (clamped <= 1) setPan({ x: 0, y: 0 });
    setPaneZoom({});
  };

  const getZoomFor = (photoId: number) => {
    if (syncZoom) return { zoom, pan };
    return paneZoom[photoId] ?? { zoom: 1, pan: { x: 0, y: 0 } };
  };

  const handleWheelOnPane = (photoId: number, e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    if (syncZoom) {
      setViewZoom(zoom + delta);
    } else {
      setPaneZoom((prev) => {
        const cur = prev[photoId] ?? { zoom: 1, pan: { x: 0, y: 0 } };
        const nz = Math.max(1, Math.min(3, Number((cur.zoom + delta).toFixed(2))));
        return { ...prev, [photoId]: { zoom: nz, pan: nz <= 1 ? { x: 0, y: 0 } : cur.pan } };
      });
    }
  };

  const handleMouseDownPane = (photoId: number, e: React.MouseEvent) => {
    const cur = getZoomFor(photoId);
    if (cur.zoom <= 1 || e.button !== 0) return;
    dragRef.current = { paneId: photoId, mx: e.clientX, my: e.clientY, px: cur.pan.x, py: cur.pan.y };
  };

  const handleMouseMoveStage = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.mx;
    const dy = e.clientY - dragRef.current.my;
    const nextPan = { x: dragRef.current.px + dx, y: dragRef.current.py + dy };
    if (syncZoom) {
      setPan(nextPan);
    } else {
      const pid = dragRef.current.paneId;
      setPaneZoom((prev) => ({
        ...prev,
        [pid]: { zoom: prev[pid]?.zoom ?? 1, pan: nextPan },
      }));
    }
  };

  const handleMouseUpStage = () => {
    dragRef.current = null;
  };

  if (!champion || !candidate) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-cv-muted gap-3">
        <div className="text-sm font-semibold text-cv-text">Side-by-Side Compare</div>
        <p>Select at least 2 photos in the grid (or make sure the current view has 2+ items).</p>
        <button
          onClick={onBackToGrid}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-accent text-white font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Grid
        </button>
      </div>
    );
  }

  const sharpnessScore = (p: PhotoRecord) =>
    (p.isBlurry ? -10000 : 0) + (p.sharpness ?? 0);
  const sharpestId =
    (champion.sharpness !== undefined || candidate.sharpness !== undefined) &&
    champion.sharpness !== candidate.sharpness
      ? sharpnessScore(champion) >= sharpnessScore(candidate)
        ? champion.id
        : candidate.id
      : null;
  const champPixels = (champion.width ?? 0) * (champion.height ?? 0);
  const candPixels = (candidate.width ?? 0) * (candidate.height ?? 0);
  const higherResId = champPixels !== candPixels ? (champPixels > candPixels ? champion.id : candidate.id) : null;

  const renderPane = (photo: PhotoRecord, other: PhotoRecord, role: 'champion' | 'candidate') => {
    const badge = flagDisplay(photo.flag);
    const isSharpest = sharpestId === photo.id;
    const isHigherRes = higherResId === photo.id;
    const zp = getZoomFor(photo.id);
    const tagging = activeTagPane === photo.id;

    return (
      <div className="flex-1 min-w-0 flex flex-col cv-darkroom-stage border border-cv-border rounded-xl overflow-hidden">
        <div className="px-3 py-2 bg-cv-rail border-b border-cv-border flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0 truncate flex items-center gap-1.5">
            {role === 'champion' ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold shrink-0">
                <Crown className="w-2.5 h-2.5" /> CHAMPION
              </span>
            ) : (
              <span className="text-[10px] uppercase tracking-wider text-cv-muted shrink-0">
                Candidate {challengers.length > 1 ? `${safeIdx + 1}/${challengers.length}` : ''}
              </span>
            )}
            <span className="font-semibold truncate">{photo.fileName}</span>
            {isSharpest && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold shrink-0">
                <Sparkles className="w-2.5 h-2.5" /> SHARPEST
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-cv-muted shrink-0">
            {typeof photo.sharpness === 'number' && (
              <span className={`font-mono inline-flex items-center gap-0.5 ${isSharpest ? 'text-emerald-300 font-semibold' : ''}`}>
                Sharp {Math.round(photo.sharpness)}
                <SharpnessHelpTrigger align="right" />
              </span>
            )}
            <span className={isHigherRes ? 'text-sky-300 font-semibold' : ''}>
              {photo.width && photo.height ? `${photo.width}×${photo.height}` : 'RAW'}
            </span>
            <span>{fmtSize(photo.sizeBytes)}</span>
            {onOpenInExplorer && (
              <button
                onClick={() => onOpenInExplorer(photo.relPath)}
                title="Reveal in File Explorer"
                className="p-0.5 rounded hover:text-cv-accent"
              >
                <FolderOpen className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center p-2 relative overflow-hidden">
          {isVideoPhoto(photo) ? (
            <div className="w-full h-full min-h-0">
              <StudioVideoPlayer
                key={photo.id}
                src={resolveVideoStreamUrl(vaultRoot, photo, linkedFolders)}
                fileName={photo.fileName}
                autoPlay={false}
                compact
              />
            </div>
          ) : (
            <CompareImage
              vaultRoot={vaultRoot}
              linkedFolders={linkedFolders}
              photo={photo}
              zoom={zp.zoom}
              pan={zp.pan}
              onWheel={(e) => handleWheelOnPane(photo.id, e)}
              onMouseDown={(e) => handleMouseDownPane(photo.id, e)}
            />
          )}
          {badge.text && (
            <span className={`absolute top-3 left-3 px-2 py-0.5 rounded text-[10px] font-bold ${badge.cls}`}>
              {badge.text}
            </span>
          )}
          {onOpenLoupe && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLoupe(photo.id);
              }}
              title="Open full-screen to inspect & zoom"
              className="cv-press absolute top-2.5 right-2.5 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-black/75 hover:bg-black border border-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg z-10"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{t('act.inspect')}</span>
            </button>
          )}
          {role === 'candidate' && challengers.length > 1 && (
            <div className="absolute bottom-3 right-3 flex items-center gap-1">
              <button
                onClick={() => setChallengerIdx((i) => Math.max(0, i - 1))}
                disabled={safeIdx <= 0}
                className="p-1.5 rounded-full bg-black/75 border border-white/15 text-white disabled:opacity-25 hover:bg-black"
                title="Previous candidate (←)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setChallengerIdx((i) => Math.min(challengers.length - 1, i + 1))}
                disabled={safeIdx >= challengers.length - 1}
                className="p-1.5 rounded-full bg-black/75 border border-white/15 text-white disabled:opacity-25 hover:bg-black"
                title="Next candidate (→)"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {tagging && onAddTag && !readOnly && (
          <div className="px-3 py-1.5 bg-cv-panel border-t border-cv-border flex items-center gap-2 text-xs">
            <div className="flex-1 min-w-0">
              <TagInput
                allTags={allTags}
                excludeTags={photo.tags}
                compact
                dropUp
                autoFocus
                placeholder="Add tag..."
                onSubmit={(tag) => {
                  onAddTag(photo.id, tag);
                  setActiveTagPane(null);
                }}
                onCancel={() => setActiveTagPane(null)}
              />
            </div>
            <button onClick={() => setActiveTagPane(null)} className="text-cv-muted hover:text-cv-text">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="px-3 py-2 bg-cv-rail border-t border-cv-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              disabled={readOnly}
              onClick={() => onCurate(photo.id, { rating: photo.rating > 0 ? 0 : 5 })}
              className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition ${
                photo.rating > 0
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 font-semibold'
                  : 'bg-cv-bg border-cv-border text-cv-muted hover:text-rose-400'
              }`}
              title="Toggle Favorite (F)"
            >
              <Heart className={`w-3.5 h-3.5 ${photo.rating > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
            {onAddTag && !readOnly && (
              <button
                onClick={() => setActiveTagPane(tagging ? null : photo.id)}
                className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition ${
                  tagging
                    ? 'bg-cv-accent/20 border-cv-accent text-cv-accent'
                    : 'bg-cv-bg border-cv-border text-cv-muted hover:text-cv-text'
                }`}
                title="Add tag"
              >
                <Tag className="w-3 h-3" />
                {photo.tags.length > 0 && <span className="text-[10px]">{photo.tags.length}</span>}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {role === 'candidate' && (
              <button
                onClick={() => {
                  setChampionId(photo.id);
                  setChallengerIdx(0);
                }}
                className="px-2 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-amber-400 text-amber-300 text-[11px] font-medium inline-flex items-center gap-1"
                title="Lock this shot on the left as the new Champion"
              >
                <Crown className="w-3 h-3" /> Promote
              </button>
            )}
            <button
              disabled={readOnly}
              onClick={() => {
                onCurate(photo.id, { flag: 'pick' });
                onCurate(other.id, { flag: 'reject' });
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:brightness-110 text-white font-semibold flex items-center gap-1 disabled:opacity-40 text-[11px]"
            >
              <Check className="w-3.5 h-3.5" /> Keep This
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 bg-cv-bg select-none"
      onMouseMove={handleMouseMoveStage}
      onMouseUp={handleMouseUpStage}
      onMouseLeave={handleMouseUpStage}
    >
      <div className="flex flex-wrap items-center justify-between text-xs px-1 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBackToGrid}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent text-[11px] font-semibold shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Grid
          </button>
          <span className="text-cv-muted truncate hidden sm:inline">
            {challengers.length > 1
              ? `Champion vs ${challengers.length} candidates — use ← / → to step`
              : 'Compare side-by-side with synchronized zoom & sharpness diff'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSyncZoom((v) => !v)}
            className={`px-2 py-1 rounded-lg border inline-flex items-center gap-1 text-[11px] transition ${
              syncZoom
                ? 'bg-cv-accent/20 border-cv-accent/50 text-cv-accent font-semibold'
                : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text'
            }`}
            title="Synchronize zoom & pan across both panes"
          >
            <Link2 className="w-3 h-3" /> Sync Zoom
          </button>

          <div className="flex items-center rounded-lg bg-cv-panel border border-cv-border overflow-hidden text-[11px]">
            <button
              onClick={() => setViewZoom(zoom - 0.5)}
              disabled={zoom <= 1}
              className="px-1.5 py-1 hover:bg-cv-elevated disabled:opacity-35"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewZoom(1)}
              className={`px-2 py-1 border-l border-cv-border ${zoom === 1 ? 'bg-cv-elevated font-semibold' : 'hover:bg-cv-elevated'}`}
            >
              Fit
            </button>
            <button
              onClick={() => setViewZoom(1.5)}
              className={`px-2 py-1 border-l border-cv-border ${zoom === 1.5 ? 'bg-cv-elevated font-semibold' : 'hover:bg-cv-elevated'}`}
            >
              150%
            </button>
            <button
              onClick={() => setViewZoom(2.5)}
              className={`px-2 py-1 border-l border-cv-border ${zoom >= 2.5 ? 'bg-cv-elevated font-semibold' : 'hover:bg-cv-elevated'}`}
            >
              250%
            </button>
            <button
              onClick={() => setViewZoom(zoom + 0.5)}
              disabled={zoom >= 3}
              className="px-1.5 py-1 border-l border-cv-border hover:bg-cv-elevated disabled:opacity-35"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => {
              setChampionId(candidate.id);
              setChallengerIdx(0);
            }}
            className="px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent flex items-center gap-1.5 text-[11px]"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Swap
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex gap-3">
        {renderPane(champion, candidate, 'champion')}
        {renderPane(candidate, champion, 'candidate')}
      </div>
    </div>
  );
}
