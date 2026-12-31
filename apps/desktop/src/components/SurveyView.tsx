import type { LinkedFolder, PhotoFlag, PhotoRecord, TagInfo } from '@chronovault/contracts';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  RotateCcw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../utils/i18n';
import { isVideoPhoto, resolvePhotoPreviewUrl, resolvePhotoThumbUrl } from '../api/client';
import { handleImgFallback } from '../assets/assetMap';
import { flagDisplay } from '../utils/curationMeta';
import { formatBytesCompact } from './DashboardView';
import { TagInput } from './TagInput';
import { SharpnessHelpTrigger } from './ui/StudioControls';
import { VideoPoster } from './VideoPoster';

interface SurveyViewProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photos: PhotoRecord[];
  allTags?: TagInfo[];
  readOnly: boolean;
  batchStart?: number;
  batchTotal?: number;
  onPrevBatch?: () => void;
  onNextBatch?: () => void;
  onBackToGrid: () => void;
  onCurate: (id: number, patch: { flag?: PhotoFlag; rating?: number }) => void;
  onTagBatch?: (ids: number[], tag: string) => void;
  onKeepOnly?: (winnerId: number, allPhotos: PhotoRecord[]) => void;
  onOpenLoupe: (id: number) => void;
}

function SurveyImage({
  vaultRoot,
  linkedFolders,
  photo,
  onDoubleClick,
}: {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photo: PhotoRecord;
  onDoubleClick: () => void;
}) {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
  }, [photo.id]);

  const thumbSrc = resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, true, 180);
  const previewSrc = resolvePhotoPreviewUrl(vaultRoot, photo, linkedFolders, 1800);

  return (
    <div className="w-full h-full flex items-center justify-center relative">
      {!loaded && (
        <img
          src={thumbSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="max-w-full max-h-full object-contain absolute opacity-90 pointer-events-none"
        />
      )}
      <img
        src={previewSrc}
        alt={photo.fileName}
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={handleImgFallback}
        onDoubleClick={onDoubleClick}
        className={`max-w-full max-h-full object-contain cursor-pointer transition-opacity duration-150 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}

export function SurveyView({
  vaultRoot,
  linkedFolders,
  photos,
  allTags = [],
  readOnly,
  batchStart = 0,
  batchTotal,
  onPrevBatch,
  onNextBatch,
  onBackToGrid,
  onCurate,
  onTagBatch,
  onKeepOnly,
  onOpenLoupe,
}: SurveyViewProps) {
  const { t } = useI18n();
  const [knockoutMode, setKnockoutMode] = useState(true);
  const [eliminatedIds, setEliminatedIds] = useState<Set<number>>(new Set());
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [taggingOpen, setTaggingOpen] = useState(false);

  const photosKey = photos.map((p) => p.id).join(',');
  useEffect(() => {
    setEliminatedIds(new Set());
    setFocusedIndex(0);
  }, [photosKey]);

  const visiblePhotos = useMemo(
    () => (knockoutMode ? photos.filter((p) => !eliminatedIds.has(p.id)) : photos),
    [photos, knockoutMode, eliminatedIds],
  );

  const eliminatePhoto = (photo: PhotoRecord) => {
    if (!readOnly) {
      onCurate(photo.id, { flag: 'reject' });
    }
    if (knockoutMode && visiblePhotos.length > 1) {
      setEliminatedIds((prev) => {
        const next = new Set(prev);
        next.add(photo.id);
        return next;
      });
    }
  };

  useEffect(() => {
    if (visiblePhotos.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (idx < visiblePhotos.length) {
          e.stopPropagation();
          setFocusedIndex(idx);
        }
        return;
      }
      const active = visiblePhotos[Math.min(focusedIndex, visiblePhotos.length - 1)];
      if (!active) return;
      const k = e.key.toLowerCase();
      if (k === 'x' && !readOnly) {
        e.stopPropagation();
        eliminatePhoto(active);
      } else if (k === 'f' && !readOnly) {
        e.stopPropagation();
        onCurate(active.id, { rating: active.rating > 0 ? 0 : 5 });
      } else if (e.key === 'Enter') {
        e.stopPropagation();
        onOpenLoupe(active.id);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [visiblePhotos, focusedIndex, readOnly, knockoutMode]);

  if (photos.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-cv-muted gap-3">
        <div className="text-sm font-semibold text-cv-text">Survey View</div>
        <p>Select 2–9 photos to compare them together and narrow down the best shot.</p>
        <button
          onClick={onBackToGrid}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-accent text-white font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Grid
        </button>
      </div>
    );
  }

  const cols =
    visiblePhotos.length <= 1
      ? 'grid-cols-1'
      : visiblePhotos.length <= 4
        ? 'grid-cols-2'
        : visiblePhotos.length <= 6
          ? 'grid-cols-3'
          : 'grid-cols-3 grid-rows-3';

  const sharpest = [...visiblePhotos].sort((a, b) => {
    const sa = (a.isBlurry ? -10000 : 0) + (a.sharpness ?? 0);
    const sb = (b.isBlurry ? -10000 : 0) + (b.sharpness ?? 0);
    return sb - sa || (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0);
  })[0];
  const showSharpBadge = visiblePhotos.length > 1 && typeof sharpest?.sharpness === 'number';
  const safeFocused = Math.min(focusedIndex, Math.max(0, visiblePhotos.length - 1));
  const showBatchNav = typeof batchTotal === 'number' && batchTotal > photos.length && (onPrevBatch || onNextBatch);

  return (
    <div className="flex-1 min-h-0 flex flex-col cv-darkroom-stage overflow-hidden select-none">
      <div className="min-h-[2.5rem] shrink-0 px-3 py-1.5 bg-cv-rail/95 border-b border-cv-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={onBackToGrid}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent text-cv-text font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {t('act.back')}
            <kbd className="text-[9px] font-mono px-1 rounded bg-cv-bg border border-cv-border text-cv-muted hidden sm:inline">Esc</kbd>
          </button>

          {showBatchNav && (
            <div className="inline-flex items-center gap-1 bg-cv-panel border border-cv-border rounded-lg p-0.5 text-[11px]">
              <button
                type="button"
                disabled={batchStart <= 0}
                onClick={onPrevBatch}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-cv-elevated disabled:opacity-35 text-cv-text"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev 6
              </button>
              <span className="px-1.5 font-mono text-[10px] text-cv-muted">
                {batchStart + 1}–{Math.min(batchTotal!, batchStart + photos.length)} of {batchTotal}
              </span>
              <button
                type="button"
                disabled={batchStart + photos.length >= batchTotal!}
                onClick={onNextBatch}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-cv-elevated disabled:opacity-35 text-cv-text"
              >
                Next 6 <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <span className="text-[11px] text-cv-muted hidden lg:inline">
            {visiblePhotos.length === 1 && eliminatedIds.size > 0
              ? 'Winner remaining!'
              : `Keys 1–${visiblePhotos.length}, F fav, X eliminate, Enter zoom`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 relative">
          <SharpnessHelpTrigger align="right" />
          <button
            onClick={() => setKnockoutMode((v) => !v)}
            className={`px-2 py-1 rounded-lg border text-[11px] transition ${
              knockoutMode
                ? 'bg-cv-accent/15 border-cv-accent/50 text-cv-accent font-semibold'
                : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text'
            }`}
            title="Elimination mode: rejecting hides the shot so remaining photos enlarge"
          >
            {knockoutMode ? t('survey.knockoutOn') : t('survey.knockoutOff')}
          </button>

          {eliminatedIds.size > 0 && (
            <button
              onClick={() => setEliminatedIds(new Set())}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-500/45 text-amber-300 text-[11px] font-semibold"
              title="Bring back eliminated shots to Survey"
            >
              <RotateCcw className="w-3 h-3" /> Reset ({eliminatedIds.size})
            </button>
          )}

          {!readOnly && onTagBatch && visiblePhotos.length > 0 && (
            <div className="relative">
              <button
                onClick={() => setTaggingOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent text-cv-text text-[11px]"
              >
                <Tag className="w-3 h-3 text-cv-accent" /> Tag Survivors ({visiblePhotos.length})
              </button>
              {taggingOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setTaggingOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-30 w-64 rounded-xl bg-cv-panel border border-cv-accent/50 cv-surface-sheen p-2.5 space-y-2">
                    <div className="text-[10px] font-semibold text-cv-muted uppercase">
                      Tag {visiblePhotos.length} visible photo(s)
                    </div>
                    <TagInput
                      autoFocus
                      compact
                      allTags={allTags}
                      placeholder="Tag name..."
                      submitLabel="Apply"
                      onSubmit={(tag) => {
                        onTagBatch(
                          visiblePhotos.map((p) => p.id),
                          tag,
                        );
                        setTaggingOpen(false);
                      }}
                      onCancel={() => setTaggingOpen(false)}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={`flex-1 min-h-0 p-3 grid ${cols} gap-3 overflow-hidden`}>
        {visiblePhotos.map((p, idx) => {
          const badge = flagDisplay(p.flag);
          const isSharpest = showSharpBadge && p.id === sharpest.id;
          const isFocused = idx === safeFocused;
          const timeLabel = p.takenAt && p.takenAt.length >= 19 ? p.takenAt.slice(11, 19) : null;
          return (
            <div
              key={p.id}
              onClick={() => setFocusedIndex(idx)}
              className={`relative rounded-xl border-2 bg-cv-panel overflow-hidden flex flex-col min-h-0 transition-colors ${
                isFocused
                  ? 'border-cv-accent ring-1 ring-cv-accent/40'
                  : isSharpest
                    ? 'border-emerald-500/70'
                    : 'border-cv-border'
              } ${p.flag === 'reject' && !knockoutMode ? 'opacity-40' : ''}`}
            >
              <div className="flex-1 min-h-0 flex items-center justify-center p-2 bg-black/50 relative">
                {isVideoPhoto(p) ? (
                  <div
                    onDoubleClick={() => onOpenLoupe(p.id)}
                    className="w-full h-full cursor-pointer"
                  >
                    <VideoPoster photo={p} onPlayClick={() => onOpenLoupe(p.id)} />
                  </div>
                ) : (
                  <SurveyImage
                    vaultRoot={vaultRoot}
                    linkedFolders={linkedFolders}
                    photo={p}
                    onDoubleClick={() => onOpenLoupe(p.id)}
                  />
                )}
                <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-black/75 border border-white/15 text-white font-mono text-[10px] font-bold">
                    {idx + 1}
                  </span>
                  {badge.text && (
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${badge.cls}`}>
                      {badge.text}
                    </span>
                  )}
                  {isSharpest && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[8px] font-bold">
                      <Sparkles className="w-2.5 h-2.5" /> SHARPEST
                    </span>
                  )}
                  {p.isBlurry && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[8px] font-bold">
                      BLUR
                    </span>
                  )}
                  {p.isDark && !p.isBlurry && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-amber-300 text-[8px] font-bold">
                      DARK
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenLoupe(p.id);
                  }}
                  title="Open full-screen to inspect & zoom"
                  className="cv-press absolute bottom-2 right-2 min-h-[36px] px-2.5 py-1 rounded-xl bg-black/75 hover:bg-black border border-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow-lg z-10"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{t('act.open')}</span>
                </button>
                {!readOnly && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      eliminatePhoto(p);
                    }}
                    title={knockoutMode ? 'Eliminate & reject (X)' : 'Reject photo (X)'}
                    className="absolute top-2 right-2 p-1 rounded-full bg-black/75 hover:bg-rose-600 text-white transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="px-2.5 py-1.5 bg-cv-rail border-t border-cv-border flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0 flex flex-col">
                  <span className="truncate font-medium text-cv-text">{p.fileName}</span>
                  <div className="flex items-center gap-2 text-[9px] font-mono text-cv-muted truncate">
                    {p.width && p.height && <span>{p.width}×{p.height}</span>}
                    <span>{formatBytesCompact(p.sizeBytes)}</span>
                    {timeLabel && <span>{timeLabel}</span>}
                    {typeof p.sharpness === 'number' && <span>S:{Math.round(p.sharpness)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!readOnly && onKeepOnly && visiblePhotos.length >= 2 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onKeepOnly(p.id, photos);
                      }}
                      title="Keep this shot & reject all others in this batch"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600/90 hover:brightness-110 text-white text-[9px] font-semibold"
                    >
                      <Check className="w-2.5 h-2.5" /> Best
                    </button>
                  )}
                  <button
                    disabled={readOnly}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCurate(p.id, { rating: p.rating > 0 ? 0 : 5 });
                    }}
                    title={p.rating > 0 ? 'Remove Favorite (F)' : 'Add to Favorites (F)'}
                    className={`p-0.5 rounded ${p.rating > 0 ? 'text-rose-500' : 'text-cv-muted hover:text-rose-400'}`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${p.rating > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
