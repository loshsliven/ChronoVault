import type { LinkedFolder, MonthBucket, PhotoFlag, PhotoRecord } from '@chronovault/contracts';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Heart,
  Loader2,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cvClient,
  isVideoPhoto,
  resolvePhotoPreviewUrl,
  resolvePhotoThumbUrl,
  resolveVideoStreamUrl,
} from '../api/client';
import { handleImgFallback } from '../assets/assetMap';
import { hapticSuccess, hapticTap, hapticTick, hapticWarning } from '../utils/haptics';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';
import { StudioVideoPlayer } from './ui/StudioVideoPlayer';

interface MonthSwipeCleanProps {
  open: boolean;
  initialMonth: string | null;
  months: MonthBucket[];
  vaultRoot: string;
  linkedFolders: LinkedFolder[];
  readOnly: boolean;
  onCurate: (ids: number[], patch: { flag?: PhotoFlag; rating?: number }) => Promise<void> | void;
  onOpenTrash: () => void;
  onClose: () => void;
}

interface SessionDecision {
  index: number;
  photo: PhotoRecord;
  action: 'keep' | 'trash' | 'fav' | 'skip';
  prevFlag: PhotoFlag;
  prevRating: number;
}

function formatMonthLong(ym: string, lang: 'en' | 'bg'): string {
  const dt = new Date(`${ym}-15T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return ym;
  return new Intl.DateTimeFormat(lang === 'bg' ? 'bg-BG' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function monthRange(ym: string): { from: string; to: string } {
  return { from: `${ym}-01`, to: `${ym}-31` };
}

export function MonthSwipeClean({
  open,
  initialMonth,
  months,
  vaultRoot,
  linkedFolders,
  readOnly,
  onCurate,
  onOpenTrash,
  onClose,
}: MonthSwipeCleanProps) {
  const { lang, t } = useI18n();
  const [selectedMonth, setSelectedMonth] = useState<string | null>(initialMonth);
  const [loading, setLoading] = useState(false);
  const [deck, setDeck] = useState<PhotoRecord[]>([]);
  const [cursor, setCursor] = useState(0);
  const [history, setHistory] = useState<SessionDecision[]>([]);
  const [hiResLoaded, setHiResLoaded] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const touchRef = useRef<{ x: number; y: number; time: number } | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedMonth(initialMonth);
      setCursor(0);
      setHistory([]);
    }
  }, [open, initialMonth]);

  useEffect(() => {
    if (!open || !selectedMonth) {
      setDeck([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setCursor(0);
    setHistory([]);
    const { from, to } = monthRange(selectedMonth);
    void cvClient
      .searchPhotos({
        includeTags: [],
        excludeTags: [],
        status: 'active',
        dateFrom: from,
        dateTo: to,
        sortBy: 'date_desc',
        limit: 2000,
      })
      .then((page) => {
        if (cancelled) return;
        const unreviewed = page.items.filter((p) => p.flag !== 'reject');
        setDeck(unreviewed);
      })
      .catch(() => {
        if (!cancelled) setDeck([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedMonth]);

  const currentPhoto = cursor < deck.length ? deck[cursor] : null;
  const isFinished = Boolean(selectedMonth && !loading && deck.length > 0 && cursor >= deck.length);

  useEffect(() => {
    setHiResLoaded(false);
  }, [currentPhoto?.id]);

  // Memory-safe preload of next 2 screen-fit 1800px previews
  useEffect(() => {
    if (!open || !currentPhoto) return;
    const preloads: HTMLImageElement[] = [];
    for (const candidate of [deck[cursor + 1], deck[cursor + 2]]) {
      if (!candidate || isVideoPhoto(candidate) || candidate.phash === 'corrupt') continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = resolvePhotoPreviewUrl(vaultRoot, candidate, linkedFolders, 1800);
      img.decode?.().catch(() => {});
      preloads.push(img);
    }
    return () => {
      for (const img of preloads) img.src = '';
    };
  }, [open, currentPhoto, cursor, deck, vaultRoot, linkedFolders]);

  const stats = useMemo(() => {
    let kept = 0;
    let trashed = 0;
    let trashedBytes = 0;
    let favorited = 0;
    for (const d of history) {
      if (d.action === 'keep') kept += 1;
      else if (d.action === 'trash') {
        trashed += 1;
        trashedBytes += d.photo.sizeBytes;
      } else if (d.action === 'fav') {
        favorited += 1;
      }
    }
    return { kept, trashed, trashedBytes, favorited };
  }, [history]);

  const nextMonthCandidate = useMemo(() => {
    if (!selectedMonth || months.length <= 1) return null;
    const idx = months.findIndex((m) => m.month === selectedMonth);
    if (idx >= 0 && idx + 1 < months.length) return months[idx + 1];
    return months.find((m) => m.month !== selectedMonth) ?? null;
  }, [months, selectedMonth]);

  const decide = useCallback(
    (action: SessionDecision['action']) => {
      if (!currentPhoto) return;
      if (action === 'trash' && readOnly) return;
      if (action === 'fav' && readOnly) return;

      const decision: SessionDecision = {
        index: cursor,
        photo: currentPhoto,
        action,
        prevFlag: currentPhoto.flag,
        prevRating: currentPhoto.rating,
      };
      setHistory((prev) => [...prev, decision]);
      setCursor((c) => c + 1);

      if (action === 'trash') {
        hapticWarning();
        void onCurate([currentPhoto.id], { flag: 'reject' });
      } else if (action === 'fav') {
        hapticSuccess();
        void onCurate([currentPhoto.id], { rating: 5, flag: 'unflagged' });
      } else if (action === 'keep') {
        hapticTap();
      } else {
        hapticTick();
      }
    },
    [currentPhoto, cursor, onCurate, readOnly],
  );

  const undoLast = useCallback(() => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setCursor(last.index);
    hapticTick();
    if (last.action === 'trash' || last.action === 'fav') {
      void onCurate([last.photo.id], {
        flag: last.prevFlag,
        rating: last.prevRating,
      });
    }
  }, [history, onCurate]);

  // Desktop keyboard shortcuts inside Quick Clean
  useEffect(() => {
    if (!open || !selectedMonth || isFinished || !currentPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'x') {
        e.preventDefault();
        decide('trash');
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        decide('keep');
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        decide('fav');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        decide('skip');
      } else if (e.key.toLowerCase() === 'u' || e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, selectedMonth, isFinished, currentPhoto, decide, undoLast, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col cv-darkroom-stage text-cv-text select-none"
      role="dialog"
      aria-modal="true"
      aria-label={t('quickClean.title')}
    >
      {/* Top Bar */}
      <header className="min-h-[54px] cv-pt-safe shrink-0 px-3 py-2 bg-cv-rail/95 border-b border-cv-border flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="cv-press min-h-[42px] px-3 rounded-xl bg-cv-elevated border border-cv-border text-xs font-semibold text-cv-text inline-flex items-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('act.back')}</span>
          </button>
          <div className="min-w-0">
            <div className="text-xs font-bold text-cv-text truncate">
              {selectedMonth ? formatMonthLong(selectedMonth, lang) : t('quickClean.pickMonth')}
            </div>
            {selectedMonth && deck.length > 0 && !isFinished && (
              <div className="text-[10px] text-cv-muted font-mono">
                {cursor + 1} / {deck.length}
                {stats.trashed > 0 ? ` · ${formatBytesCompact(stats.trashedBytes)} ${t('quickClean.queuedTrash')}` : ''}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedMonth && months.length > 1 && (
            <button
              type="button"
              onClick={() => setSelectedMonth(null)}
              className="cv-press min-h-[40px] px-3 rounded-xl bg-cv-bg border border-cv-border text-xs font-semibold text-cv-text inline-flex items-center gap-1.5"
            >
              <CalendarDays className="w-3.5 h-3.5 text-cv-accent" />
              <span>{t('home.pickMonth')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('act.close')}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Progress Bar */}
      {selectedMonth && deck.length > 0 && (
        <div className="h-1 w-full bg-cv-elevated shrink-0">
          <div
            className="h-full bg-cv-accent transition-all duration-200"
            style={{ width: `${Math.min(100, Math.round((cursor / deck.length) * 100))}%` }}
          />
        </div>
      )}

      {/* Body */}
      {!selectedMonth ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5 bg-cv-bg">
          <div className="max-w-lg mx-auto space-y-3">
            <p className="text-xs text-cv-muted">{t('quickClean.subtitle')}</p>
            {months.length === 0 ? (
              <div className="p-6 rounded-2xl bg-cv-panel border border-cv-border text-center text-xs text-cv-muted">
                {t('quickClean.noMonths')}
              </div>
            ) : (
              <div className="space-y-2">
                {months.map((m) => (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setSelectedMonth(m.month);
                    }}
                    className="cv-press w-full min-h-[62px] px-4 py-3 rounded-2xl bg-cv-panel border border-cv-border hover:border-cv-accent flex items-center justify-between gap-3 text-left transition"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-cv-text truncate">
                        {formatMonthLong(m.month, lang)}
                      </div>
                      <div className="text-[11px] text-cv-muted font-mono mt-0.5">
                        {m.count} · {formatBytesCompact(m.totalBytes)}
                        {m.rejectedCount > 0 ? ` · ${m.rejectedCount} ${t('quickClean.inTrash')}` : ''}
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-cv-muted shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-xs text-white/80">
          <Loader2 className="w-7 h-7 animate-spin text-cv-accent" />
          <span>{t('quickClean.loading')}</span>
        </div>
      ) : deck.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center">
            <Check className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white">{t('quickClean.nothingLeft')}</h3>
            <p className="text-xs text-white/65">{t('quickClean.safeNote')}</p>
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            {nextMonthCandidate && (
              <button
                type="button"
                onClick={() => setSelectedMonth(nextMonthCandidate.month)}
                className="min-h-[46px] px-4 rounded-2xl bg-cv-accent text-white text-xs font-bold"
              >
                {t('quickClean.nextMonth')}: {formatMonthLong(nextMonthCandidate.month, lang)}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] px-4 rounded-2xl bg-white/10 border border-white/20 text-white text-xs font-semibold"
            >
              {t('settings.done')}
            </button>
          </div>
        </div>
      ) : isFinished ? (
        <div className="flex-1 flex items-center justify-center p-5">
          <div className="w-full max-w-md rounded-3xl bg-cv-panel border border-cv-border p-6 space-y-5 text-center shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
              <Sparkles className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-cv-text">{t('quickClean.doneTitle')}</h3>
              <p className="text-xs text-cv-muted mt-1">{t('quickClean.doneSub')}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-3 rounded-2xl bg-cv-bg border border-cv-border">
                <div className="text-lg font-bold text-emerald-400">{stats.kept}</div>
                <div className="text-[10px] text-cv-muted">{t('quickClean.statKept')}</div>
              </div>
              <div className="p-3 rounded-2xl bg-cv-bg border border-cv-border">
                <div className="text-lg font-bold text-rose-400">{stats.trashed}</div>
                <div className="text-[10px] text-cv-muted">
                  {t('quickClean.statTrashed')} ({formatBytesCompact(stats.trashedBytes)})
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-cv-bg border border-cv-border">
                <div className="text-lg font-bold text-amber-400">{stats.favorited}</div>
                <div className="text-[10px] text-cv-muted">{t('quickClean.statFav')}</div>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {stats.trashed > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTrash();
                  }}
                  className="cv-press min-h-[48px] w-full rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t('quickClean.reviewTrash')} ({stats.trashed})</span>
                </button>
              )}
              {nextMonthCandidate && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth(nextMonthCandidate.month)}
                  className="cv-press min-h-[48px] w-full rounded-2xl bg-cv-accent text-white text-xs font-bold"
                >
                  {t('quickClean.nextMonth')}: {formatMonthLong(nextMonthCandidate.month, lang)}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="cv-press min-h-[46px] w-full rounded-2xl bg-cv-elevated border border-cv-border text-cv-text text-xs font-semibold"
              >
                {t('settings.done')}
              </button>
            </div>
          </div>
        </div>
      ) : currentPhoto ? (
        <>
          {/* Swipe Stage */}
          <div
            className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden relative"
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const touch = e.touches[0];
              touchRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
              if (cardRef.current) cardRef.current.style.transition = 'none';
            }}
            onTouchMove={(e) => {
              const st = touchRef.current;
              if (!st || e.touches.length !== 1) return;
              const touch = e.touches[0];
              const dx = touch.clientX - st.x;
              const dy = touch.clientY - st.y;
              const el = cardRef.current;
              const hint = hintRef.current;
              if (el) {
                const rot = Math.max(-12, Math.min(12, dx * 0.04));
                el.style.transform = `translate3d(${dx}px, ${dy * 0.55}px, 0) rotate(${rot}deg)`;
              }
              if (hint) {
                if (dx < -45 && Math.abs(dx) > Math.abs(dy)) {
                  hint.style.opacity = '1';
                  hint.textContent = t('quickClean.swipeLeftTrash');
                  hint.dataset.tone = 'trash';
                } else if (dx > 45 && Math.abs(dx) > Math.abs(dy)) {
                  hint.style.opacity = '1';
                  hint.textContent = t('quickClean.swipeRightKeep');
                  hint.dataset.tone = 'keep';
                } else if (dy < -45 && Math.abs(dy) >= Math.abs(dx)) {
                  hint.style.opacity = '1';
                  hint.textContent = t('quickClean.swipeUpFav');
                  hint.dataset.tone = 'fav';
                } else {
                  hint.style.opacity = '0';
                }
              }
            }}
            onTouchEnd={(e) => {
              const st = touchRef.current;
              touchRef.current = null;
              const el = cardRef.current;
              const hint = hintRef.current;
              if (hint) hint.style.opacity = '0';
              if (el) {
                el.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
                el.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
              }
              if (!st || e.changedTouches.length !== 1) return;
              const touch = e.changedTouches[0];
              const dx = touch.clientX - st.x;
              const dy = touch.clientY - st.y;
              const dt = Date.now() - st.time;
              if (dt > 1200) return;

              if (Math.abs(dx) > Math.abs(dy) && dx < -85) {
                decide('trash');
              } else if (Math.abs(dx) > Math.abs(dy) && dx > 85) {
                decide('keep');
              } else if (dy < -85 && Math.abs(dy) >= Math.abs(dx)) {
                decide('fav');
              } else if (dy > 120 && Math.abs(dy) > Math.abs(dx)) {
                onClose();
              }
            }}
          >
            {/* Floating Swipe Hint Pill */}
            <div
              ref={hintRef}
              style={{ opacity: 0 }}
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/85 border border-white/20 text-white text-xs font-bold shadow-xl transition-opacity duration-100 whitespace-nowrap data-[tone=trash]:bg-rose-600/95 data-[tone=keep]:bg-emerald-600/95 data-[tone=fav]:bg-amber-500/95 data-[tone=fav]:text-black"
            />

            <div
              ref={cardRef}
              className="relative w-full h-full max-w-2xl flex items-center justify-center will-change-transform"
            >
              {isVideoPhoto(currentPhoto) ? (
                <div className="w-full h-full flex items-center justify-center">
                  <StudioVideoPlayer
                    key={currentPhoto.id}
                    src={resolveVideoStreamUrl(vaultRoot, currentPhoto, linkedFolders)}
                    fileName={currentPhoto.fileName}
                    autoPlay={false}
                  />
                </div>
              ) : (
                <>
                  {!hiResLoaded && (
                    <img
                      src={resolvePhotoThumbUrl(vaultRoot, currentPhoto, linkedFolders, true, 180)}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="max-w-full max-h-full object-contain rounded-2xl absolute pointer-events-none opacity-90"
                    />
                  )}
                  <img
                    key={currentPhoto.id}
                    src={resolvePhotoPreviewUrl(vaultRoot, currentPhoto, linkedFolders, 1800)}
                    alt={currentPhoto.fileName}
                    decoding="async"
                    draggable={false}
                    onLoad={() => setHiResLoaded(true)}
                    onError={handleImgFallback}
                    className={`max-w-full max-h-full object-contain rounded-2xl shadow-2xl transition-opacity duration-150 ${
                      hiResLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </>
              )}
              {/* Bottom-left metadata pill */}
              <div className="pointer-events-none absolute bottom-3 left-3 px-3 py-1.5 rounded-xl bg-black/75 border border-white/15 text-[11px] text-white/90 font-mono flex items-center gap-2 max-w-[90%]">
                <span className="truncate font-sans font-semibold">{currentPhoto.fileName}</span>
                <span className="shrink-0 text-amber-300">{formatBytesCompact(currentPhoto.sizeBytes)}</span>
              </div>
            </div>
          </div>

          {/* 1-Hand Bottom Action Bar */}
          <div className="shrink-0 px-3 pt-2 pb-3 cv-pb-safe bg-cv-rail/95 border-t border-cv-border space-y-2 z-20">
            <div className="max-w-xl mx-auto grid grid-cols-5 gap-1.5">
              <button
                type="button"
                disabled={history.length === 0}
                onClick={undoLast}
                className="cv-press min-h-[52px] rounded-2xl bg-cv-bg border border-cv-border text-cv-muted hover:text-cv-text disabled:opacity-35 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t('quickClean.btnUndo')}</span>
              </button>

              <button
                type="button"
                disabled={readOnly}
                onClick={() => decide('trash')}
                className="cv-press min-h-[52px] rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-400 hover:bg-rose-500/25 disabled:opacity-40 flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t('quickClean.btnTrash')}</span>
              </button>

              <button
                type="button"
                onClick={() => decide('skip')}
                className="cv-press min-h-[52px] rounded-2xl bg-cv-bg border border-cv-border text-cv-muted hover:text-cv-text flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
              >
                <SkipForward className="w-4 h-4" />
                <span>{t('quickClean.btnSkip')}</span>
              </button>

              <button
                type="button"
                onClick={() => decide('keep')}
                className="cv-press min-h-[52px] rounded-2xl bg-emerald-500/15 border border-emerald-500/45 text-emerald-400 hover:bg-emerald-500/25 flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold"
              >
                <Check className="w-4 h-4" />
                <span>{t('quickClean.btnKeep')}</span>
              </button>

              <button
                type="button"
                disabled={readOnly}
                onClick={() => decide('fav')}
                className="cv-press min-h-[52px] rounded-2xl bg-amber-500/15 border border-amber-500/45 text-amber-300 hover:bg-amber-500/25 disabled:opacity-40 flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold"
              >
                <Heart className="w-4 h-4" />
                <span>{t('quickClean.btnFav')}</span>
              </button>
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[10px] text-cv-muted">
              <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>{t('quickClean.safeNote')}</span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
