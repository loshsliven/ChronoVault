import type {
  AutoCategory,
  LinkedFolder,
  PhotoRecord,
  QuarantineGroupsReport,
} from '@chronovault/contracts';
import {
  ArrowLeftRight,
  Camera,
  Check,
  Columns2,
  FileText,
  Film,
  FolderOpen,
  Layers,
  MessageSquare,
  Monitor,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  isVideoPhoto,
  resolvePhotoFullUrl,
  resolvePhotoThumbUrl,
} from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { formatBytesCompact } from './DashboardView';
import { VideoPoster } from './VideoPoster';

export const QUARANTINE_CATEGORY_META: Array<{
  category: AutoCategory;
  label: string;
  shortLabel: string;
}> = [
  { category: 'messaging', label: 'WhatsApp / Telegram / Viber images', shortLabel: 'WhatsApp / Chat' },
  { category: 'screenshot', label: 'Screenshots', shortLabel: 'Screenshots' },
  { category: 'document', label: 'Documents & Scans', shortLabel: 'Documents' },
  { category: 'video', label: 'Videos', shortLabel: 'Videos' },
  { category: 'photo', label: 'Camera Photos', shortLabel: 'Camera Photos' },
];

export function getQuarantineCategoryLabel(cat: AutoCategory): string {
  return QUARANTINE_CATEGORY_META.find((m) => m.category === cat)?.label ?? cat;
}

function catIcon(cat: AutoCategory, cls = 'w-3.5 h-3.5') {
  if (cat === 'messaging') return <MessageSquare className={`${cls} text-purple-300`} />;
  if (cat === 'screenshot') return <Monitor className={`${cls} text-indigo-300`} />;
  if (cat === 'document') return <FileText className={`${cls} text-amber-300`} />;
  if (cat === 'video') return <Film className={`${cls} text-cyan-400`} />;
  return <Camera className={`${cls} text-sky-300`} />;
}

interface QuarantineGroupsViewProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  useFastThumbnails: boolean;
  report: QuarantineGroupsReport | null;
  categoryFilter: AutoCategory | 'all';
  readOnly: boolean;
  onSwapOriginal: (restoreId: number, quarantineId: number) => void;
  onKeepBoth: (photoIds: number[]) => void;
  onDeleteCategory: (category: AutoCategory) => void;
  onCompareGroup: (photos: PhotoRecord[]) => void;
  onOpenLoupePhoto: (photo: PhotoRecord, groupPhotos: PhotoRecord[]) => void;
  onOpenInExplorer: (relPath: string) => void;
}

export function QuarantineGroupsView({
  vaultRoot,
  linkedFolders,
  useFastThumbnails,
  report,
  categoryFilter,
  readOnly,
  onSwapOriginal,
  onKeepBoth,
  onDeleteCategory,
  onCompareGroup,
  onOpenLoupePhoto,
  onOpenInExplorer,
}: QuarantineGroupsViewProps) {
  const renderThumb = (photo: PhotoRecord) => {
    const isVideo = isVideoPhoto(photo);
    if (isVideo) {
      return <VideoPoster photo={photo} compact />;
    }
    return (
      <img
        src={resolvePhotoThumbUrl(vaultRoot, photo, linkedFolders, useFastThumbnails)}
        alt={photo.fileName}
        onError={(e) => {
          const img = e.currentTarget;
          if (useFastThumbnails && img.dataset.fallbackStage !== 'full') {
            img.dataset.fallbackStage = 'full';
            img.src = resolvePhotoFullUrl(vaultRoot, photo, linkedFolders);
            return;
          }
          if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
        }}
        loading="lazy"
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  };

  if (!report || (report.groups.length === 0 && report.unmatched.length === 0)) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <ShieldCheck className="w-12 h-12 text-emerald-400/80 mb-3" />
        <h3 className="text-sm font-semibold text-cv-text">Quarantine is clean</h3>
        <p className="text-xs text-cv-muted mt-1 max-w-sm">
          Exact duplicates, similar burst extras, Screenshots, or WhatsApp / Telegram / Viber images moved here stay safely segregated by type.
        </p>
      </div>
    );
  }

  const visibleGroups =
    categoryFilter === 'all'
      ? report.groups
      : report.groups.filter((g) => g.duplicates.some((d) => d.autoCategory === categoryFilter));

  const visibleUnmatched =
    categoryFilter === 'all'
      ? report.unmatched
      : report.unmatched.filter((p) => p.autoCategory === categoryFilter);

  const unmatchedByCategory = QUARANTINE_CATEGORY_META.map((meta) => ({
    ...meta,
    items: visibleUnmatched.filter((p) => p.autoCategory === meta.category),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-4 pb-20 min-h-0">
      <div className="px-3.5 py-2.5 rounded-xl bg-cv-panel border border-cv-border flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm">
        <div className="flex items-center gap-2 text-cv-text">
          <Layers className="w-4 h-4 text-cv-accent shrink-0" />
          <span>
            Items are always segregated by type (<strong>Camera Photos</strong>, <strong>WhatsApp / Telegram / Viber</strong>, <strong>Screenshots</strong>, <strong>Documents</strong>, <strong>Videos</strong>) so you never accidentally delete everything at once.
          </span>
        </div>
        <span className="text-[11px] font-mono text-cv-muted shrink-0">
          {visibleGroups.length} stack(s) · {visibleUnmatched.length} standalone
        </span>
      </div>

      {/* Matched Original-vs-Duplicates Burst Stacks */}
      {visibleGroups.map((g) => {
        const filteredDups =
          categoryFilter === 'all'
            ? g.duplicates
            : g.duplicates.filter((d) => d.autoCategory === categoryFilter);
        const allInGroup = [g.keptOriginal, ...filteredDups];
        const dupIds = filteredDups.map((d) => d.id);
        return (
          <section
            key={g.groupId}
            className="rounded-2xl border border-cv-border bg-cv-panel overflow-hidden shadow-sm"
          >
            {/* Stack Header */}
            <div className="px-3.5 py-2.5 bg-cv-rail border-b border-cv-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                    g.kind === 'exact'
                      ? 'bg-emerald-500/15 border border-emerald-500/45 text-emerald-300'
                      : 'bg-sky-500/15 border border-sky-500/45 text-sky-300'
                  }`}
                >
                  {g.kind === 'exact' ? 'Exact Duplicate Stack' : 'Similar Burst Stack'}
                </span>
                <span className="text-xs text-cv-text font-medium truncate">
                  1 kept · {filteredDups.length} in Quarantine
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => onCompareGroup(allInGroup)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-sky-400 text-[11px] font-medium text-sky-300"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  Compare All ({allInGroup.length})
                </button>
                {!readOnly && (
                  <button
                    onClick={() => onKeepBoth(dupIds)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/45 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Keep All ({allInGroup.length})
                  </button>
                )}
              </div>
            </div>

            {/* Cards Grid: Original Kept + Quarantined Duplicates */}
            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {/* Kept Original */}
              <div
                onDoubleClick={() => onOpenLoupePhoto(g.keptOriginal, allInGroup)}
                className="group rounded-xl overflow-hidden border-2 border-emerald-500/80 bg-cv-bg flex flex-col cursor-pointer shadow-sm cv-card-lift"
                title="Double-click to inspect full original resolution"
              >
                <div className="relative aspect-[4/3] bg-black/40 overflow-hidden">
                  {renderThumb(g.keptOriginal)}
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shadow">
                    <Check className="w-3 h-3" /> ORIGINAL KEPT
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInExplorer(g.keptOriginal.relPath);
                    }}
                    title="Open folder in File Explorer"
                    className="absolute top-2 right-2 p-1 rounded-md bg-black/65 backdrop-blur-sm text-white hover:bg-black/90"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-semibold text-cv-text truncate" title={g.keptOriginal.relPath}>
                      {g.keptOriginal.fileName}
                    </div>
                    <div className="text-[10px] text-cv-muted truncate font-mono" title={g.keptOriginal.relPath}>
                      {g.keptOriginal.relPath}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-cv-muted font-mono pt-1 border-t border-cv-border">
                    <span>
                      {g.keptOriginal.width && g.keptOriginal.height
                        ? `${g.keptOriginal.width}×${g.keptOriginal.height}`
                        : '—'}
                    </span>
                    <span>
                      {g.keptOriginal.sharpness !== undefined ? `Sharp ${Math.round(g.keptOriginal.sharpness)} · ` : ''}
                      {formatBytesCompact(g.keptOriginal.sizeBytes)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quarantined Duplicates */}
              {filteredDups.map((dup) => (
                <div
                  key={dup.id}
                  onDoubleClick={() => onOpenLoupePhoto(dup, allInGroup)}
                  className="group rounded-xl overflow-hidden border-2 border-amber-500/55 bg-cv-bg flex flex-col cursor-pointer hover:border-amber-400 transition cv-card-lift"
                  title="Double-click to inspect full resolution"
                >
                  <div className="relative aspect-[4/3] bg-black/40 overflow-hidden">
                    {renderThumb(dup)}
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-amber-500 text-black text-[10px] font-bold shadow">
                      {g.kind === 'exact' ? 'EXACT DUP' : 'SIMILAR'}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInExplorer(dup.relPath);
                      }}
                      title="Open in File Explorer"
                      className="absolute top-2 right-2 p-1 rounded-md bg-black/65 backdrop-blur-sm text-white hover:bg-black/90"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    {dup.isBlurry && (
                      <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[9px] font-bold">
                        BLUR
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-medium text-cv-text truncate" title={dup.relPath}>
                        {dup.fileName}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-cv-muted font-mono">
                        <span>{dup.width && dup.height ? `${dup.width}×${dup.height}` : '—'}</span>
                        <span>
                          {dup.sharpness !== undefined ? `Sharp ${Math.round(dup.sharpness)} · ` : ''}
                          {formatBytesCompact(dup.sizeBytes)}
                        </span>
                      </div>
                    </div>

                    {!readOnly && (
                      <div
                        className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-cv-border"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => onSwapOriginal(dup.id, g.keptOriginal.id)}
                          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-cv-accent text-white text-[10px] font-semibold hover:brightness-110 transition"
                        >
                          <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          <span className="truncate">Make Original</span>
                        </button>
                        <button
                          onClick={() => onKeepBoth([dup.id])}
                          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 text-[10px] font-semibold hover:bg-emerald-500/25 transition"
                        >
                          <RotateCcw className="w-3 h-3 shrink-0" />
                          <span className="truncate">Keep Both</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {/* Segregated Standalone Quarantined Items by Category */}
      {unmatchedByCategory.map((section) => {
        const sectionBytes = section.items.reduce((a, p) => a + p.sizeBytes, 0);
        return (
          <section
            key={section.category}
            className="rounded-2xl border border-cv-border bg-cv-panel overflow-hidden shadow-sm"
          >
            <div className="px-3.5 py-2.5 bg-cv-rail border-b border-cv-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {catIcon(section.category, 'w-4 h-4')}
                <h3 className="text-xs font-semibold text-cv-text">{section.label}</h3>
                <span className="px-2 py-0.5 rounded-full bg-cv-elevated border border-cv-border text-[10px] font-mono text-cv-muted">
                  {section.items.length} file(s) · {formatBytesCompact(sectionBytes)}
                </span>
              </div>
              {!readOnly && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onKeepBoth(section.items.map((p) => p.id))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 text-[10px] font-semibold hover:bg-emerald-500/25"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore {section.shortLabel} ({section.items.length})
                  </button>
                  <button
                    onClick={() => onDeleteCategory(section.category)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:brightness-110 text-white text-[10px] font-semibold"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete Only {section.shortLabel} ({section.items.length})
                  </button>
                </div>
              )}
            </div>

            <div className="p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {section.items.map((item) => (
                <div
                  key={item.id}
                  onDoubleClick={() => onOpenLoupePhoto(item, section.items)}
                  className="group rounded-xl overflow-hidden border border-cv-border bg-cv-bg flex flex-col cursor-pointer hover:border-cv-accent transition cv-card-lift"
                >
                  <div className="relative aspect-[4/3] bg-black/40 overflow-hidden">
                    {renderThumb(item)}
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/90 text-black text-[9px] font-bold">
                      {section.shortLabel}
                    </span>
                  </div>
                  <div className="p-2 space-y-1.5">
                    <div className="text-[11px] font-medium text-cv-text truncate" title={item.relPath}>
                      {item.fileName}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-cv-muted font-mono">
                      <span>{formatBytesCompact(item.sizeBytes)}</span>
                      {!readOnly && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onKeepBoth([item.id]);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 font-semibold hover:bg-emerald-500/25"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Restore
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
