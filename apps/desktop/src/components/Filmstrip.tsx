import type { LinkedFolder, PhotoRecord } from '@chronovault/contracts';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Film } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { isVideoPhoto, resolvePhotoFullUrl, resolvePhotoThumbUrl } from '../api/client';
import { ASSETS, handleImgFallback } from '../assets/assetMap';
import { getColorHex } from '../utils/curationMeta';

interface FilmstripProps {
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  photos: PhotoRecord[];
  activeId: number | null;
  selectedIds: Set<number>;
  useFastThumbnails?: boolean;
  onSelect: (id: number, toggle: boolean) => void;
}

export function Filmstrip({
  vaultRoot,
  linkedFolders,
  photos,
  activeId,
  selectedIds,
  useFastThumbnails = true,
  onSelect,
}: FilmstripProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    horizontal: true,
    count: photos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 94,
    overscan: 2,
  });

  useEffect(() => {
    if (activeId === null) return;
    const idx = photos.findIndex((p) => p.id === activeId);
    if (idx >= 0) {
      rowVirtualizer.scrollToIndex(idx, { align: 'center' });
    }
  }, [activeId, photos, rowVirtualizer]);

  if (photos.length === 0) return null;

  return (
    <div
      ref={scrollRef}
      className="h-[88px] shrink-0 bg-cv-rail border-t border-cv-border px-2 py-1.5 overflow-x-auto overflow-y-hidden"
    >
      <div
        style={{
          width: `${rowVirtualizer.getTotalSize()}px`,
          height: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((vItem) => {
          const p = photos[vItem.index];
          if (!p) return null;
          const isActive = p.id === activeId;
          const isSelected = selectedIds.has(p.id);
          const colorHex = getColorHex(p.colorLabel);
          const isVideo = isVideoPhoto(p);
          return (
            <button
              key={p.id}
              onClick={(e) => onSelect(p.id, e.ctrlKey || e.metaKey)}
              title={`#${vItem.index + 1} ${p.fileName}`}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '88px',
                height: '70px',
                transform: `translateX(${vItem.start}px)`,
              }}
              className={`rounded-md overflow-hidden border-2 transition ${
                isActive
                  ? 'border-cv-accent ring-1 ring-cv-accent/50'
                  : isSelected
                    ? 'border-sky-400/70'
                    : 'border-cv-border hover:border-cv-muted'
              } ${p.flag === 'reject' ? 'opacity-40' : ''}`}
            >
              {isVideo ? (
                <div className="w-full h-full bg-slate-900 flex flex-col items-center justify-center gap-0.5 text-cyan-300">
                  <Film className="w-5 h-5" />
                  <span className="text-[8px] font-mono uppercase opacity-80">{p.ext}</span>
                </div>
              ) : (
                <img
                  src={resolvePhotoThumbUrl(vaultRoot, p, linkedFolders, useFastThumbnails)}
                  alt={p.fileName}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (useFastThumbnails && img.dataset.fallbackStage !== 'full') {
                      img.dataset.fallbackStage = 'full';
                      img.src = resolvePhotoFullUrl(vaultRoot, p, linkedFolders);
                      return;
                    }
                    if (img.src !== ASSETS.placeholderFallback) handleImgFallback(e);
                  }}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              )}
              <span className="absolute top-0.5 left-1 text-[9px] font-mono text-white drop-shadow">
                {vItem.index + 1}
              </span>
              {p.flag === 'pick' && (
                <span className="absolute top-0.5 right-1 w-2 h-2 rounded-full bg-emerald-400 shadow" />
              )}
              {p.flag === 'reject' && (
                <span className="absolute top-0.5 right-1 text-[9px] font-bold text-rose-400 drop-shadow">
                  ✕
                </span>
              )}
              {p.rating > 0 && (
                <span className="absolute bottom-1 left-1 px-1 rounded bg-black/70 text-[8px] text-rose-400 font-semibold">
                  ❤️
                </span>
              )}
              {colorHex && (
                <span
                  className="absolute bottom-0 inset-x-0 h-1"
                  style={{ backgroundColor: colorHex }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
