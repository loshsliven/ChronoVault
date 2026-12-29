import type {
  DuplicateCluster,
  DuplicateGroupsReport,
  LinkedFolder,
  PhotoRecord,
} from '@chronovault/contracts';
import {
  Check,
  Columns2,
  Copy,
  Images,
  Info,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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

type DedupeTab = 'exact' | 'similar';

function sensitivityLabel(threshold: number): string {
  if (threshold <= 4) return 'Strict (nearly identical)';
  if (threshold <= 9) return 'Balanced (burst shots)';
  return 'Loose (similar scenes)';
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
  const [activeTab, setActiveTab] = useState<DedupeTab>(() =>
    report.exactClusters.length > 0
      ? 'exact'
      : report.nearClusters.length > 0
        ? 'similar'
        : 'exact',
  );

  // If the current tab becomes empty after rejecting items while the other still has groups, switch cleanly
  useEffect(() => {
    if (activeTab === 'exact' && report.exactClusters.length === 0 && report.nearClusters.length > 0) {
      setActiveTab('similar');
    } else if (activeTab === 'similar' && report.nearClusters.length === 0 && report.exactClusters.length > 0) {
      setActiveTab('exact');
    }
  }, [activeTab, report.exactClusters.length, report.nearClusters.length]);

  // Multi-keep toggle sets per cluster so users can keep 1, 2, or more photos in any group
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
        // Keep at least 1 photo per cluster so users never accidentally reject every copy
        if (current.size > 1) current.delete(photoId);
      } else {
        current.add(photoId);
      }
      return { ...prev, [c.clusterId]: current };
    });
  };

  const { allExactKeeps, allExactExtras, allNearKeeps, allNearExtras } = useMemo(() => {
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
    // Never reject any photo marked KEEP in any cluster
    for (const id of exactK) exactE.delete(id);
    for (const id of nearK) nearE.delete(id);
    return {
      allExactKeeps: Array.from(exactK),
      allExactExtras: Array.from(exactE),
      allNearKeeps: Array.from(nearK),
      allNearExtras: Array.from(nearE),
    };
  }, [report, keepSets]);

  const activeClusters = activeTab === 'exact' ? report.exactClusters : report.nearClusters;
  const activeTabKeeps = activeTab === 'exact' ? allExactKeeps : allNearKeeps;
  const activeTabExtras = activeTab === 'exact' ? allExactExtras : allNearExtras;

  const renderClusterCard = (c: DuplicateCluster, isExact: boolean) => {
    const ks = getKeepSet(c);
    const keepIds = c.photos.filter((p) => ks.has(p.id)).map((p) => p.id);
    const extras = c.photos.filter((p) => !ks.has(p.id)).map((p) => p.id);

    return (
      <div
        key={c.clusterId}
        className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                isExact
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                  : 'bg-sky-500/15 border border-sky-500/40 text-sky-400'
              }`}
              title={
                isExact
                  ? '100% identical files (matching SHA-256 fingerprint)'
                  : `Perceptual similarity distance ≤ ${c.maxHammingDistance} (lower = closer match)`
              }
            >
              {isExact ? 'EXACT COPY' : `SIMILAR · Δ${c.maxHammingDistance}`}
            </span>
            <span className="font-mono text-[11px] text-cv-muted truncate">
              {c.photos.length} photos · <strong className="text-emerald-400">{keepIds.length} keeping</strong> ·{' '}
              <strong className="text-amber-400">{extras.length} to reject</strong>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onCompareCluster(c.photos)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-sky-400 text-cv-text hover:text-sky-300 text-[11px] font-medium transition"
              title="Open all photos in this group full-size side-by-side to compare sharpness and details"
            >
              <Columns2 className="w-3.5 h-3.5 text-sky-400" />
              Side-by-Side Compare
            </button>
            <button
              type="button"
              disabled={readOnly || extras.length === 0}
              onClick={() =>
                onMarkDuplicates(
                  keepIds,
                  extras,
                  isExact ? 'exact duplicate group' : 'similar photo group',
                )
              }
              title={
                extras.length === 0
                  ? 'All photos in this group are marked Keep — click a photo to unmark it first'
                  : `Move only the ${extras.length} unselected photo${extras.length === 1 ? '' : 's'} to the Rejected tab. Green "Keep" photo(s) stay untouched and nothing is deleted from disk yet.`
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/45 text-rose-300 hover:bg-rose-500/25 font-semibold text-[11px] disabled:opacity-40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Reject {extras.length} Unselected
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {c.photos.map((p) => {
            const isKeep = ks.has(p.id);
            const isVideo = isVideoPhoto(p);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleKeepPhoto(c, p.id)}
                title={
                  isKeep
                    ? 'Marked KEEP — click to mark as Will Reject (at least 1 photo per group stays kept)'
                    : 'Marked WILL REJECT — click to switch to KEEP (you can keep multiple photos)'
                }
                className={`group text-left rounded-lg overflow-hidden border-2 transition bg-cv-panel flex flex-col ${
                  isKeep
                    ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                    : 'border-rose-500/35 hover:border-amber-400/80 opacity-85 hover:opacity-100'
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
                    className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold shadow ${
                      isKeep
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600/90 text-white'
                    }`}
                  >
                    {isKeep ? <Check className="w-2.5 h-2.5" /> : <X className="w-2.5 h-2.5" />}
                    {isKeep ? 'KEEP' : 'WILL REJECT'}
                  </span>
                  {p.isBlurry && (
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-600/90 text-white text-[8px] font-bold">
                      BLUR
                    </span>
                  )}
                </div>
                <div className="p-2 space-y-0.5">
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
    <div
      className="fixed inset-0 z-50 bg-black/65 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-cv-panel border border-cv-border rounded-2xl overflow-hidden cv-surface-sheen cv-float-studio-in flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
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
                Duplicates &amp; Similar Review
                <SharpnessHelpTrigger align="left" />
              </h2>
              <div className="text-[11px] text-cv-muted">
                Click any photo to toggle <strong className="text-emerald-400">KEEP</strong> vs.{' '}
                <strong className="text-rose-400">WILL REJECT</strong> — you can keep multiple shots per group.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close Duplicates & Similar Review"
            className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-Tab Split: Exact Duplicates vs Similar Shots */}
        <div className="px-5 pt-3 pb-2.5 border-b border-cv-border bg-cv-bg/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-cv-panel border border-cv-border">
            <button
              type="button"
              onClick={() => setActiveTab('exact')}
              title="100% identical byte-for-byte copies of the same picture"
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'exact'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Duplicates (Exact)</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  activeTab === 'exact' ? 'bg-white/20 text-white' : 'bg-cv-elevated text-cv-muted'
                }`}
              >
                {report.exactClusters.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('similar')}
              title="Visually close or burst photos that look similar but have small differences"
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'similar'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated'
              }`}
            >
              <Images className="w-3.5 h-3.5" />
              <span>Similar Shots</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  activeTab === 'similar' ? 'bg-white/20 text-white' : 'bg-cv-elevated text-cv-muted'
                }`}
              >
                {report.nearClusters.length}
              </span>
            </button>
          </div>

          {/* Similarity sensitivity slider — ONLY relevant on the Similar Shots tab */}
          {activeTab === 'similar' ? (
            <div
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-cv-panel border border-cv-border text-[11px]"
              title="Controls how closely two photos must match to be grouped as Similar. Lower = stricter (nearly identical); higher = looser (burst shots or slight angle changes)."
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-cv-muted whitespace-nowrap">
                Match: <strong className="text-cv-text">{sensitivityLabel(threshold)}</strong>
              </span>
              <input
                type="range"
                min={2}
                max={16}
                value={threshold}
                onChange={(e) => onThresholdChange(Number(e.target.value))}
                className="w-24 cursor-pointer"
              />
              <span className="font-mono text-[10px] text-cv-muted w-6 text-right">≤{threshold}</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-cv-muted">
              <Info className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Exact byte-for-byte copies — safe to move extras to Rejected.</span>
            </div>
          )}
        </div>

        {/* Single Clear Action Bar for the Active Tab */}
        {activeTabExtras.length > 0 && (
          <div className="px-5 py-3 border-b border-cv-border bg-cv-elevated/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2 text-[11px] text-cv-text max-w-lg">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                {activeTab === 'exact' ? (
                  <>
                    Moves <strong>{activeTabExtras.length} exact duplicate {activeTabExtras.length === 1 ? 'copy' : 'copies'}</strong> to the{' '}
                    <strong>Rejected</strong> tab. Your <strong>{activeTabKeeps.length} kept original{activeTabKeeps.length === 1 ? '' : 's'}</strong> stay untouched, and nothing is deleted from disk until you empty Rejected.
                  </>
                ) : (
                  <>
                    Marks <strong>{activeTabExtras.length} unselected similar {activeTabExtras.length === 1 ? 'shot' : 'shots'}</strong> as{' '}
                    <strong>Rejected</strong>. Your <strong>{activeTabKeeps.length} kept {activeTabKeeps.length === 1 ? 'shot' : 'shots'}</strong> stay untouched — review Rejected before deleting from disk.
                  </>
                )}
              </span>
            </div>

            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                onMarkDuplicates(
                  activeTabKeeps,
                  activeTabExtras,
                  activeTab === 'exact' ? 'exact duplicates' : 'similar shots',
                )
              }
              title={
                activeTab === 'exact'
                  ? `Move all ${activeTabExtras.length} exact duplicate copies across ${report.exactClusters.length} group(s) to the Rejected tab. Originals marked KEEP stay untouched.`
                  : `Move all ${activeTabExtras.length} unselected similar shots across ${report.nearClusters.length} group(s) to the Rejected tab. Shots marked KEEP stay untouched.`
              }
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold shadow-sm transition disabled:opacity-40 ${
                activeTab === 'exact'
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-amber-500 hover:brightness-110 text-black'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {activeTab === 'exact'
                ? `Move ${activeTabExtras.length} Exact ${activeTabExtras.length === 1 ? 'Copy' : 'Copies'} to Rejected`
                : `Mark ${activeTabExtras.length} Similar ${activeTabExtras.length === 1 ? 'Shot' : 'Shots'} as Rejected`}
            </button>
          </div>
        )}

        {/* Active Tab Cluster List */}
        <div className="p-5 overflow-y-auto space-y-3.5 text-xs flex-1">
          {activeClusters.length === 0 ? (
            <div className="p-10 text-center text-cv-muted space-y-2">
              <Sparkles className="w-7 h-7 mx-auto text-emerald-400" />
              <div className="text-sm font-semibold text-cv-text">
                {activeTab === 'exact'
                  ? 'No exact duplicates found!'
                  : 'No similar shots found!'}
              </div>
              <p className="text-[11px] max-w-md mx-auto">
                {activeTab === 'exact'
                  ? report.nearClusters.length > 0
                    ? `All active photos are unique files. Check the Similar Shots tab (${report.nearClusters.length} group${report.nearClusters.length === 1 ? '' : 's'}) to review close or burst photos.`
                    : 'Every active photo in your library is a unique file.'
                  : `No visually similar active photos found at sensitivity ≤ ${threshold}. Try dragging the Match slider right for a looser search.`}
              </p>
            </div>
          ) : (
            activeClusters.map((c) => renderClusterCard(c, activeTab === 'exact'))
          )}
        </div>
      </div>
    </div>
  );
}
