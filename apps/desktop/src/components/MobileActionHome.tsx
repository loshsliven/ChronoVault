import type { MonthBucket, VaultStatus } from '@chronovault/contracts';
import {
  ArrowDownWideNarrow,
  CalendarDays,
  CopyCheck,
  FolderPlus,
  Heart,
  Images,
  Loader2,
  MessageSquare,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { hapticTap } from '../utils/haptics';
import { useI18n } from '../utils/i18n';
import { formatBytesCompact } from './DashboardView';

interface MobileActionHomeProps {
  status: VaultStatus | null;
  months: MonthBucket[];
  scanning: boolean;
  onScan: () => void;
  onOpenLinkFolders: () => void;
  onOpenDedupe: () => void;
  onOpenLargest: () => void;
  onStartQuickClean: (month: string) => void;
  onOpenMonthPicker: () => void;
  onBrowseGrid: () => void;
  onOpenTrash: () => void;
  onOpenFavorites: () => void;
  onOpenScreenshots: () => void;
  onOpenMessaging: () => void;
}

function formatMonthShort(ym: string, lang: 'en' | 'bg'): string {
  const dt = new Date(`${ym}-15T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return ym;
  return new Intl.DateTimeFormat(lang === 'bg' ? 'bg-BG' : 'en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function MobileActionHome({
  status,
  months,
  scanning,
  onScan,
  onOpenLinkFolders,
  onOpenDedupe,
  onOpenLargest,
  onStartQuickClean,
  onOpenMonthPicker,
  onBrowseGrid,
  onOpenTrash,
  onOpenFavorites,
  onOpenScreenshots,
  onOpenMessaging,
}: MobileActionHomeProps) {
  const { lang, t } = useI18n();
  const totalPhotos = status?.totalPhotos ?? 0;
  const totalBytes = status?.totalBytes ?? 0;
  const reclaimableBytes = status?.reclaimableBytes ?? 0;
  const exactDups = status?.buckets?.exactDuplicates ?? 0;
  const videosCount = status?.buckets?.videos ?? 0;
  const rejectedCount = status?.rejectedCount ?? 0;
  const favCount = status?.ratedCount ?? 0;
  const screenshotsCount = status?.buckets?.screenshots ?? 0;
  const messagingCount = status?.buckets?.messaging ?? 0;

  const latestMonth = months.find((m) => m.count > m.rejectedCount) ?? months[0] ?? null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-3 pb-24 bg-cv-bg space-y-3.5 cv-no-scrollbar">
      {/* Compact Library Summary Header */}
      <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border shadow-sm flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cv-muted">
            {t('home.title')}
          </div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl font-bold text-cv-text cv-tabular">
              {totalPhotos.toLocaleString()}
            </span>
            <span className="text-xs text-cv-muted font-mono">
              · {formatBytesCompact(totalBytes)}
            </span>
          </div>
          {reclaimableBytes > 0 && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-[11px] font-semibold">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>
                {formatBytesCompact(reclaimableBytes)} {t('home.reclaimable')}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            hapticTap();
            onScan();
          }}
          disabled={scanning}
          className="cv-press min-h-[48px] px-3.5 rounded-2xl bg-cv-bg border border-cv-border hover:border-cv-accent text-xs font-semibold text-cv-text inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
        >
          {scanning ? (
            <Loader2 className="w-4 h-4 animate-spin text-cv-accent" />
          ) : (
            <RefreshCw className="w-4 h-4 text-cv-accent" />
          )}
          <span>{t('home.scanNow')}</span>
        </button>
      </div>

      {/* Empty State CTA when no folders are linked yet */}
      {totalPhotos === 0 && (
        <div className="p-5 rounded-2xl border-2 border-dashed border-cv-accent/45 bg-cv-accent/10 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-cv-accent/20 text-cv-accent flex items-center justify-center mx-auto">
            <FolderPlus className="w-6 h-6" />
          </div>
          <div>
            <div className="text-sm font-bold text-cv-text">{t('home.addFoldersTitle')}</div>
            <p className="text-xs text-cv-muted mt-1">{t('home.addFoldersDesc')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenLinkFolders();
            }}
            className="cv-press min-h-[48px] w-full rounded-2xl bg-cv-accent text-white text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2"
          >
            <FolderPlus className="w-4 h-4" />
            <span>{t('home.addFoldersCta')}</span>
          </button>
        </div>
      )}

      {/* 2x2 Primary 1-Tap Action Cards */}
      <div className="grid grid-cols-2 gap-3">
        {/* 1. Duplicates */}
        <button
          type="button"
          onClick={() => {
            hapticTap();
            onOpenDedupe();
          }}
          className="cv-press min-h-[132px] p-4 rounded-2xl bg-cv-panel border border-sky-500/35 hover:border-sky-400 text-left flex flex-col justify-between gap-2 shadow-sm transition"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center shrink-0">
              <CopyCheck className="w-5 h-5" />
            </div>
            {exactDups > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[11px] font-mono font-bold">
                {exactDups}
              </span>
            )}
          </div>
          <div>
            <div className="text-sm font-bold text-cv-text">{t('home.cardDuplicates')}</div>
            <div className="text-[11px] text-cv-muted mt-0.5 leading-snug">
              {exactDups > 0
                ? `${exactDups} ${t('home.cardDuplicatesSub')}`
                : t('home.cardDuplicatesClean')}
            </div>
          </div>
        </button>

        {/* 2. Largest Files */}
        <button
          type="button"
          onClick={() => {
            hapticTap();
            onOpenLargest();
          }}
          className="cv-press min-h-[132px] p-4 rounded-2xl bg-cv-panel border border-amber-500/35 hover:border-amber-400 text-left flex flex-col justify-between gap-2 shadow-sm transition"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <ArrowDownWideNarrow className="w-5 h-5" />
            </div>
            {videosCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-mono font-bold">
                {videosCount}
              </span>
            )}
          </div>
          <div>
            <div className="text-sm font-bold text-cv-text">{t('home.cardLargest')}</div>
            <div className="text-[11px] text-cv-muted mt-0.5 leading-snug">
              {t('home.cardLargestSub')}
            </div>
          </div>
        </button>

        {/* 3. Quick Clean (Month-by-Month Swipe) */}
        <div className="min-h-[132px] p-4 rounded-2xl bg-cv-panel border border-emerald-500/35 flex flex-col justify-between gap-2 shadow-sm">
          <button
            type="button"
            onClick={() => {
              hapticTap();
              if (latestMonth) onStartQuickClean(latestMonth.month);
              else onOpenMonthPicker();
            }}
            className="cv-press text-left space-y-2 w-full"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5" />
              </div>
              {latestMonth && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold">
                  {formatBytesCompact(latestMonth.totalBytes)}
                </span>
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-cv-text">{t('home.cardQuickClean')}</div>
              <div className="text-[11px] text-emerald-400 font-semibold mt-0.5 truncate">
                {latestMonth
                  ? `${t('home.cleanPrefix')} ${formatMonthShort(latestMonth.month, lang)}`
                  : t('home.cardQuickCleanEmpty')}
              </div>
            </div>
          </button>
          {months.length > 0 && (
            <button
              type="button"
              onClick={() => {
                hapticTap();
                onOpenMonthPicker();
              }}
              className="text-[11px] font-semibold text-cv-muted hover:text-cv-accent underline text-left pt-0.5"
            >
              {t('home.pickMonth')} ({months.length}) →
            </button>
          )}
        </div>

        {/* 4. Browse Grid */}
        <button
          type="button"
          onClick={() => {
            hapticTap();
            onBrowseGrid();
          }}
          className="cv-press min-h-[132px] p-4 rounded-2xl bg-cv-panel border border-cv-accent/35 hover:border-cv-accent text-left flex flex-col justify-between gap-2 shadow-sm transition"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-cv-accent/15 border border-cv-accent/30 text-cv-accent flex items-center justify-center shrink-0">
              <Images className="w-5 h-5" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-cv-accent/15 text-cv-accent text-[11px] font-mono font-bold">
              {totalPhotos}
            </span>
          </div>
          <div>
            <div className="text-sm font-bold text-cv-text">{t('home.cardBrowse')}</div>
            <div className="text-[11px] text-cv-muted mt-0.5 leading-snug">
              {t('home.cardBrowseSub')}
            </div>
          </div>
        </button>
      </div>

      {/* Quick Access Strip */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-cv-muted px-1">
          {t('home.quickAccess')}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenTrash();
            }}
            className="cv-press min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-cv-panel border border-cv-border flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Trash2 className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="text-xs font-semibold text-cv-text truncate">{t('nav.trash')}</span>
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold ${
              rejectedCount > 0 ? 'bg-rose-500/20 text-rose-400' : 'bg-cv-elevated text-cv-muted'
            }`}>
              {rejectedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenFavorites();
            }}
            className="cv-press min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-cv-panel border border-cv-border flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Heart className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="text-xs font-semibold text-cv-text truncate">{t('sidebar.favorites')}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-cv-elevated text-cv-muted text-[11px] font-mono font-bold">
              {favCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenScreenshots();
            }}
            className="cv-press min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-cv-panel border border-cv-border flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Monitor className="w-4 h-4 text-indigo-300 shrink-0" />
              <span className="text-xs font-semibold text-cv-text truncate">{t('sidebar.screenshots')}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-cv-elevated text-cv-muted text-[11px] font-mono font-bold">
              {screenshotsCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenMessaging();
            }}
            className="cv-press min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-cv-panel border border-cv-border flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <MessageSquare className="w-4 h-4 text-purple-300 shrink-0" />
              <span className="text-xs font-semibold text-cv-text truncate">{t('sidebar.whatsappChat')}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-cv-elevated text-cv-muted text-[11px] font-mono font-bold">
              {messagingCount}
            </span>
          </button>
        </div>
      </div>

      {/* Offline & Safe Trash Guarantee Footer */}
      <div className="flex items-center justify-center gap-1.5 text-[11px] text-cv-muted pt-1">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>{t('home.offlineSafe')}</span>
      </div>
    </div>
  );
}
