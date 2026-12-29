import type {
  DuplicateCluster,
  DuplicateGroupsReport,
  LinkedFolder,
  PhotoRecord,
} from '@chronovault/contracts';
import {
  Check,
  Columns2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoThumbUrl,
} from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { formatBytesCompact } from './DashboardView';
import { GifAsset } from './GifAsset';
import { SharpnessHelpTrigger } from './ui/StudioControls';
import { VideoPoster } from './VideoPoster';

interface DedupeModalProps {
  report: DuplicateGroupsReport;
  threshold: number;
  readOnly: boolean;
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  useFastThumbnails: boolean;
  onThresholdChange: (next: number) => void;
  onMarkDuplicates: (keepIds: number[], extraIds: number[], label: string) => void;
  onCompareCluster: (photos: PhotoRecord[]) => void;
  onClose: () => void;
}

export function DedupeModal({
  report,
  threshold,
  readOnly,
  vaultRoot,
  linkedFolders,
  useFastThumbnails,
  onThresholdChange,
  onMarkDuplicates,
  onCompareCluster,
  onClose,
}: DedupeModalProps) {
  // Multi-keep toggle sets per cluster so users can keep 1, 2, or more similar photos!
  const [keepSets, setKeepSets] = useState<Record<string, Set<number>>>({});

  const getKeepSet = (c: DuplicateCluster): Set<number> => {
    const existing = keepSets[c.clusterId];
    if (existing) return existing;
    return new Set([c.recommendedKeepId]);
  };

  const toggleKeepPhoto = (c: DuplicateCluster, photoId: number) => {
    setKeepSets((prev) => {
      const current = new Set(prev[c.clusterId] ?? [c.recommendedKeepId]);
      if (current.has(photoId)) {
        // Allow toggling off as long as at least 1 keeper remains (or keep users safe)
        if (current.size > 1) current.delete(photoId);
      } else {
        current.add(photoId);
      }
      return { ...prev, [c.clusterId]: current };
    });
  };

  const { allExactKeeps, allExactExtras, allNearKeeps, allNearExtras, allCombinedKeeps, allCombinedExtras } = useMemo(() => {
    const exactK = new Set<number>();
    const exactE = new Set<number>();
    for (const c of report.exactClusters) {
      const ks = keepSets[c.clusterId] ?? new Set([c.recommendedKeepId]);
      for (const p of c.photos) {
        if (ks.has(p.id)) exactK.add(p.id);
        else exactE.add(p.id);
      }
    }
    const nearK = new Set<number>();
    const nearE = new Set<number>();
    for (const c of report.nearClusters) {
      const ks = keepSets[c.clusterId] ?? new Set([c.recommendedKeepId]);
      for (const p of c.photos) {
        if (ks.has(p.id)) nearK.add(p.id);
        else nearE.add(p.id);
      }
    }
    const combinedK = new Set<number>([...exactK, ...nearK]);
    const combinedE = new Set<number>([...exactE, ...nearE]);
    // Never reject any photo marked KEEP in any cluster
    for (const id of combinedK) combinedE.delete(id);
    for (const id of exactK) exactE.delete(id);
    for (const id of nearK) nearE.delete(id);
    return {
      allExactKeeps: Array.from(exactK),
      allExactExtras: Array.from(exactE),
      allNearKeeps: Array.from(nearK),
      allNearExtras: Array.from(nearE),
      allCombinedKeeps: Array.from(combinedK),
      allCombinedExtras: Array.from(combinedE),
    };
  }, [report, keepSets]);

  const renderClusterCard = (c: DuplicateCluster, isExact: boolean) => {
    const ks = getKeepSet(c);
    const keepIds = c.photos.filter((p) => ks.has(p.id)).map((p) => p.id);
    const extras = c.photos.filter((p) => !ks.has(p.id)).map((p) => p.id);

    return (
      <div
        key={c.clusterId}
        className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                isExact
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                  : 'bg-sky-500/15 border border-sky-500/40 text-sky-300'
              }`}
            >
              {isExact ? 'EXACT' : `SIMILAR ≤ ${c.maxHammingDistance}`}
            </span>
            <span className="font-mono text-[10px] text-cv-muted truncate">
              {c.photos.length} photos · {keepIds.length} kept · {extras.length} extra
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onCompareCluster(c.photos)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-sky-400 text-sky-300 text-[10px] font-medium"
              title="Open all photos in this group side-by-side"
            >
              <Columns2 className="w-3 h-3" />
              Compare
            </button>
            <button
              disabled={readOnly || extras.length === 0}
              onClick={() =>
                onMarkDuplicates(keepIds, extras, isExact ? 'exact duplicate group' : 'similar group')
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/45 text-amber-200 hover:bg-amber-500/30 font-semibold text-[10px] disabled:opacity-40"
            >
              Reject {extras.length} Extra{extras.length === 1 ? '' : 's'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {c.photos.map((p) => {
            const isKeep = ks.has(p.id);
            const isVideo = isVideoPhoto(p);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleKeepPhoto(c, p.id)}
                title="Click to toggle KEEP / EXTRA (you can keep multiple photos!)"
                className={`group text-left rounded-lg overflow-hidden border-2 transition bg-cv-panel flex flex-col ${
                  isKeep
                    ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                    : 'border-cv-border hover:border-amber-400/70'
                }`}
              >
                <div className="relative aspect-[4/3] bg-black/40 overflow-hidden w-full">
                  {isVideo ? (
                    <VideoPoster photo={p} compact />
                  ) : (
                    <img
                      src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, useFastThumbnails, 180)}
                      alt={p.fileName}
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.fallbackStage !== 'full') {
                          img.dataset.fallbackStage = 'full';
                          img.src = resolvePhotoFullUrl(vaultRoot, p, linkedFolders);
                          return;
                        }
                        if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
                      }}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <span
                    className={`absolute top-1 left-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold shadow ${
                      isKeep
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-black'
                    }`}
                  >
                    {isKeep ? <Check className="w-2.5 h-2.5" /> : null}
                    {isKeep ? 'KEEP' : 'EXTRA'}
                  </span>
                  {p.isBlurry && (
                    <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-rose-600/90 text-white text-[8px] font-bold">
                      BLUR
                    </span>
                  )}
                </div>
                <div className="p-1.5 space-y-0.5">
                  <div className="text-[10px] font-medium text-cv-text truncate" title={p.relPath}>
                    {p.fileName}
                  </div>
                  <div className="flex items-center justify-between text-[9px] text-cv-muted font-mono">
                    <span>
                      {p.width && p.height ? `${p.width}×${p.height}` : formatBytesCompact(p.sizeBytes)}
                    </span>
                    <span>{formatBytesCompact(p.sizeBytes)}</span>
                  </div>
                  {p.sharpness !== undefined && (
                    <div className="text-[9px] text-cv-muted flex items-center gap-1">
                      <span>Sharpness: <strong className="text-cv-text">{Math.round(p.sharpness)}</strong></span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 cv-backdrop-fade flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-cv-panel border border-cv-border rounded-2xl overflow-hidden cv-surface-sheen cv-float-studio-in flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-cv-border flex flex-wrap items-center justify-between gap-3 bg-cv-rail shrink-0">
          <div className="flex items-center gap-3">
            <GifAsset
              src={ASSETS.dedupeSweep}
              alt="Deduplication sweep"
              className="w-11 h-11 rounded-lg object-cover border border-cv-border shrink-0"
            />
            <div>
              <h2 className="text-sm font-semibold text-cv-text flex items-center gap-1.5">
                Duplicate &amp; Similar Photo Review
                <SharpnessHelpTrigger align="left" />
              </h2>
              <div className="text-[11px] text-cv-muted">
                Exact extras: <strong className="text-cv-text">{allExactExtras.length}</strong> ·
                Similar extras: <strong className="text-cv-text">{allNearExtras.length}</strong>
                <span className="ml-2 hidden sm:inline">· Click photos to toggle <strong>KEEP</strong> (multiple allowed!)</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[11px] text-cv-muted">
              <span className="whitespace-nowrap">Similarity ≤ {threshold}</span>
              <input
                type="range"
                min={2}
                max={16}
                value={threshold}
                onChange={(e) => onThresholdChange(Number(e.target.value))}
                className="w-24"
              />
            </label>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 1-Click Global Action Bar */}
        {allCombinedExtras.length > 0 && (
          <div className="px-5 py-3 border-b border-cv-border bg-cv-elevated/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-start gap-2 text-[11px] text-cv-text max-w-md">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Marks only <strong>EXTRA</strong> copies as <strong>Rejected (X)</strong>. Review them in the <strong>Rejected</strong> sidebar tab before permanently deleting from disk.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {allExactExtras.length > 0 && (
                <button
                  disabled={readOnly}
                  onClick={() => onMarkDuplicates(allExactKeeps, allExactExtras, 'exact duplicates')}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25 text-[11px] font-semibold disabled:opacity-40"
                >
                  Reject Exact Extras ({allExactExtras.length})
                </button>
              )}
              {allNearExtras.length > 0 && (
                <button
                  disabled={readOnly}
                  onClick={() => onMarkDuplicates(allNearKeeps, allNearExtras, 'similar photos')}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/45 text-sky-300 hover:bg-sky-500/25 text-[11px] font-semibold disabled:opacity-40"
                >
                  Reject Similar Extras ({allNearExtras.length})
                </button>
              )}
              <button
                disabled={readOnly}
                onClick={() => onMarkDuplicates(allCombinedKeeps, allCombinedExtras, 'all duplicates')}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:brightness-110 text-black text-[11px] font-bold disabled:opacity-40"
              >
                Reject All Extras ({allCombinedExtras.length})
              </button>
            </div>
          </div>
        )}

        {/* Clusters list */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {report.exactClusters.length === 0 && report.nearClusters.length === 0 ? (
            <div className="p-10 text-center text-cv-muted space-y-2">
              <Sparkles className="w-7 h-7 mx-auto text-emerald-400" />
              <div className="text-sm font-semibold text-cv-text">Zero duplicates detected!</div>
              <p className="text-[11px]">
                Every indexed photo is unique at similarity threshold ≤ {threshold}.
              </p>
            </div>
          ) : (
            <>
              {report.exactClusters.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                    Exact Byte-for-Byte Duplicates ({report.exactClusters.length} group{report.exactClusters.length === 1 ? '' : 's'})
                  </div>
                  {report.exactClusters.map((c) => renderClusterCard(c, true))}
                </div>
              )}

              {report.nearClusters.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                    Near-Duplicates &amp; Burst Shots ({report.nearClusters.length} group{report.nearClusters.length === 1 ? '' : 's'})
                  </div>
                  {report.nearClusters.map((c) => renderClusterCard(c, false))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
