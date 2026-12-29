import { useEffect, useState } from 'react';
import { ASSETS } from '../assets/assetMap';

const STATIC_TWINS: Record<string, string> = {
  [ASSETS.exportDoneGif]: ASSETS.exportDonePng,
  [ASSETS.watcherPulseGif]: ASSETS.watcherPulsePng,
};

const frozenGifCache = new Map<string, string>();

function readGifAnimationsEnabled(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.gifAnimations === 'on';
}

interface GifAssetProps {
  src: string;
  alt?: string;
  className?: string;
  animated?: boolean;
}

/**
 * Renders an asset image verbatim when GIF animations are enabled, or freezes it
 * to a static PNG twin / cached frame-0 snapshot when disabled in Settings.
 * Never alters any file inside `assets/`.
 */
export function GifAsset({ src, alt = '', className = '', animated }: GifAssetProps) {
  const [globalOn, setGlobalOn] = useState<boolean>(() => readGifAnimationsEnabled());
  const isGif = /\.gif($|\?)/i.test(src);
  const shouldAnimate = animated ?? globalOn;
  const staticTwin = STATIC_TWINS[src];

  const [frozenSrc, setFrozenSrc] = useState<string | null>(() => {
    if (!isGif) return src;
    if (staticTwin) return staticTwin;
    return frozenGifCache.get(src) ?? null;
  });

  useEffect(() => {
    if (animated !== undefined) return;
    const onChange = () => setGlobalOn(readGifAnimationsEnabled());
    window.addEventListener('cv-settings-changed', onChange);
    return () => window.removeEventListener('cv-settings-changed', onChange);
  }, [animated]);

  useEffect(() => {
    if (!isGif || shouldAnimate) return;
    if (staticTwin) {
      setFrozenSrc(staticTwin);
      return;
    }
    const cached = frozenGifCache.get(src);
    if (cached) {
      setFrozenSrc(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.min(img.naturalWidth || 128, 256);
        const h = Math.max(
          1,
          Math.round(((img.naturalHeight || w) / Math.max(1, img.naturalWidth || 1)) * w),
        );
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          frozenGifCache.set(src, dataUrl);
          if (!cancelled) setFrozenSrc(dataUrl);
          return;
        }
      } catch {
        // fallback cleanly if canvas is unavailable or tainted
      }
      if (!cancelled) setFrozenSrc(ASSETS.undoShield);
    };
    img.onerror = () => {
      if (!cancelled) setFrozenSrc(ASSETS.placeholderFallback);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [isGif, shouldAnimate, src, staticTwin]);

  if (!isGif || shouldAnimate) {
    return <img src={src} alt={alt} className={className} />;
  }

  if (!frozenSrc) {
    return <span aria-hidden="true" className={`inline-block bg-cv-elevated ${className}`} />;
  }

  return <img src={frozenSrc} alt={alt} className={className} />;
}
