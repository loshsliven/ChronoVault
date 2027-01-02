import type { AutoCategory, VaultAnalytics, VaultStatus } from '@chronovault/contracts';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowLeftRight,
  CalendarDays,
  Camera,
  CopyCheck,
  Download,
  FileText,
  Film,
  Flag,
  Folder,
  Grid3X3,
  HardDrive,
  Heart,
  Link2,
  MessageSquare,
  Monitor,
  Tag,
} from 'lucide-react';
import { formatFolderDisplayPath } from '../utils/curationMeta';

interface DashboardViewProps {
  analytics: VaultAnalytics | null;
  status: VaultStatus | null;
  onBrowseGrid: () => void;
  onJumpCategory: (category: AutoCategory, label: string) => void;
  onJumpLargest?: () => void;
  onJumpBlurryDark: () => void;
  onJumpPicked?: () => void;
  onJumpFavorites?: () => void;
  onJumpRejected: () => void;
  onJumpUntagged: () => void;
  onJumpYear: (year: number) => void;
  onJumpTag: (tagName: string) => void;
  onJumpFolder: (folderPath: string) => void;
  onOpenDedupe: () => void;
  onOpenLinkFolders: () => void;
  onOpenExport: () => void;
  onOpenSync: () => void;
}

export function formatBytesCompact(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const CAT_META: Record<string, { label: string; color: string; bar: string; icon: typeof Camera }> = {
  photo: { label: 'Camera Photos', color: 'text-sky-300', bar: 'bg-sky-500', icon: Camera },
  video: { label: 'Videos', color: 'text-cyan-400', bar: 'bg-cyan-500', icon: Film },
  screenshot: { label: 'Screenshots', color: 'text-indigo-300', bar: 'bg-indigo-500', icon: Monitor },
  messaging: { label: 'WhatsApp / Chat', color: 'text-purple-300', bar: 'bg-purple-500', icon: MessageSquare },
  document: { label: 'Documents / Scans', color: 'text-amber-300', bar: 'bg-amber-500', icon: FileText },
};

export function DashboardView({
  analytics,
  status,
  onBrowseGrid,
  onJumpCategory,
  onJumpLargest,
  onJumpBlurryDark,
  onJumpPicked,
  onJumpFavorites,
  onJumpRejected,
  onJumpUntagged,
  onJumpYear,
  onJumpTag,
  onJumpFolder,
  onOpenDedupe,
  onOpenLinkFolders,
  onOpenExport,
  onOpenSync,
}: DashboardViewProps) {
  if (!analytics) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-cv-muted">
        Loading vault insights...
      </div>
    );
  }

  const totalActive = Math.max(1, analytics.activePhotos);
  const pickPct = (analytics.pickedCount / totalActive) * 100;
  const rejPct = (analytics.rejectedCount / totalActive) * 100;
  const unrevPct = Math.max(0, 100 - pickPct - rejPct);
  const taggedPct = Math.round((analytics.taggedCount / totalActive) * 100);
  const maxYearCount = Math.max(1, ...analytics.byYear.map((y) => y.count));
  const maxTagCount = Math.max(1, ...analytics.topTags.map((t) => t.count));
  const maxFolderBytes = Math.max(1, ...analytics.topFolders.map((f) => f.bytes));
  const totalBytesSafe = Math.max(1, analytics.totalBytes);
  const linkedList = status?.linkedFolders ?? [];
  const onlineLinkedCount = linkedList.filter((l) => l.available).length;

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-cv-bg space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-cv-text">Vault Dashboard</h2>
          <p className="text-[11px] text-cv-muted">
            {analytics.earliestDate && analytics.latestDate
              ? `${analytics.earliestDate} → ${analytics.latestDate}`
              : 'Link folders to see timeline, tags & storage breakdown'}
            {status?.portable ? ' · Portable Link-Only Index' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={onBrowseGrid}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border hover:border-cv-accent"
          >
            <Grid3X3 className="w-3.5 h-3.5" /> Browse Grid
          </button>
          <button
            onClick={onOpenDedupe}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border hover:border-amber-400 text-amber-300"
          >
            <CopyCheck className="w-3.5 h-3.5" /> Duplicates
          </button>
          {onJumpLargest && (
            <button
              onClick={onJumpLargest}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border hover:border-cyan-400 text-cyan-300"
            >
              <ArrowDownWideNarrow className="w-3.5 h-3.5" /> Largest Files
            </button>
          )}
          <button
            onClick={onOpenLinkFolders}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-accent text-white font-semibold hover:brightness-110"
          >
            <Link2 className="w-3.5 h-3.5" /> Link Folders
          </button>
          <button
            onClick={onOpenSync}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/50 text-sky-200 hover:bg-sky-500/25 font-medium"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Sync Vault
          </button>
          <button
            onClick={onOpenExport}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/90 text-white font-semibold hover:brightness-110"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-1">
          <div className="flex items-center justify-between text-cv-muted text-[11px]">
            <span>Total Library</span>
            <HardDrive className="w-4 h-4 text-cv-accent" />
          </div>
          <div className="text-2xl font-bold text-cv-text">{analytics.totalPhotos.toLocaleString()}</div>
          <div className="text-[11px] text-cv-muted">
            <strong className="text-cv-text">{formatBytesCompact(analytics.totalBytes)}</strong> across {analytics.activePhotos} indexed item(s)
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-2">
          <div className="flex items-center justify-between text-cv-muted text-[11px]">
            <span>Favorites &amp; Review</span>
            <Heart className="w-4 h-4 text-rose-400" />
          </div>
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-cv-elevated">
            <div
              style={{ width: `${((status?.ratedCount ?? 0) / totalActive) * 100}%` }}
              className="bg-rose-500 transition-all"
              title={`Favorites: ${status?.ratedCount ?? 0}`}
            />
            <div style={{ width: `${rejPct}%` }} className="bg-amber-500 transition-all" title={`Rejected: ${analytics.rejectedCount}`} />
            <div style={{ width: `${Math.max(0, 100 - rejPct - ((status?.ratedCount ?? 0) / totalActive) * 100)}%` }} className="bg-slate-500/35" title="Standard active items" />
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <button
              onClick={onJumpFavorites ?? onJumpPicked}
              className="text-rose-400 hover:underline font-medium"
            >
              {status?.ratedCount ?? 0} Favorites
            </button>
            <button onClick={onJumpRejected} className="text-amber-400 hover:underline">
              {analytics.rejectedCount} Rejected
            </button>
            <span className="text-cv-muted">{analytics.activePhotos} Active</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-1.5">
          <div className="flex items-center justify-between text-cv-muted text-[11px]">
            <span>Tag Coverage</span>
            <Tag className="w-4 h-4 text-sky-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-cv-text">{taggedPct}%</span>
            <span className="text-[11px] text-cv-muted">tagged</span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-sky-300">{analytics.taggedCount} tagged</span>
            <button onClick={onJumpUntagged} className="text-amber-300 hover:underline">
              {analytics.untaggedCount} untagged →
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLinkFolders}
          className="p-4 rounded-2xl bg-cv-panel border border-sky-500/35 hover:border-sky-400 space-y-1.5 text-left transition"
        >
          <div className="flex items-center justify-between text-sky-300 text-[11px]">
            <span>Linked Folders</span>
            <Link2 className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold text-cv-text">
            {linkedList.length}
          </div>
          <div className="flex items-center justify-between text-[10px] text-cv-muted">
            <span>{onlineLinkedCount} online · 0 files copied</span>
            <span className="text-sky-300 font-semibold">Manage →</span>
          </div>
        </button>
      </div>

      {/* Auto-Categories Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {analytics.byCategory.map((c) => {
          const meta = CAT_META[c.category] ?? CAT_META.photo;
          const Icon = meta.icon;
          return (
            <button
              key={c.category}
              onClick={() => onJumpCategory(c.category as AutoCategory, meta.label)}
              className="p-3 rounded-xl bg-cv-panel border border-cv-border hover:border-cv-accent text-left transition flex items-center gap-2.5"
            >
              <div className="p-2 rounded-lg bg-cv-bg border border-cv-border shrink-0">
                <Icon className={`w-4 h-4 ${meta.color}`} />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-cv-muted truncate">{meta.label}</div>
                <div className="text-sm font-bold text-cv-text">{c.count}</div>
                <div className="text-[10px] text-cv-muted">{formatBytesCompact(c.bytes)}</div>
              </div>
            </button>
          );
        })}
        <button
          onClick={onJumpBlurryDark}
          className="p-3 rounded-xl bg-cv-panel border border-rose-500/30 hover:border-rose-400 text-left transition flex items-center gap-2.5"
        >
          <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] text-rose-300 truncate">Blurry / Dark</div>
            <div className="text-sm font-bold text-cv-text">{analytics.blurryDarkCount}</div>
            <div className="text-[10px] text-cv-muted">{formatBytesCompact(analytics.blurryDarkBytes)}</div>
          </div>
        </button>
      </div>

      {/* Middle Row: Timeline by Year + File Formats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-cv-text">
              <CalendarDays className="w-4 h-4 text-cv-accent" /> Photos by Year
            </div>
            <span className="text-[10px] text-cv-muted">Click a year to filter Grid</span>
          </div>
          {analytics.byYear.length === 0 ? (
            <div className="h-36 flex items-center justify-center text-cv-muted">No dated photos yet</div>
          ) : (
            <div className="h-40 flex items-end gap-2 px-1 pt-4">
              {analytics.byYear.map((y) => {
                const h = Math.max(8, Math.round((y.count / maxYearCount) * 100));
                const numericYear = Number(y.year);
                const clickable = Number.isFinite(numericYear) && numericYear >= 1970;
                return (
                  <button
                    key={y.year}
                    disabled={!clickable}
                    onClick={() => clickable && onJumpYear(numericYear)}
                    title={`${y.year}: ${y.count} photo(s) · ${formatBytesCompact(y.bytes)}`}
                    className="flex-1 min-w-[28px] h-full flex flex-col items-center justify-end gap-1 group"
                  >
                    <span className="text-[10px] font-mono text-cv-muted group-hover:text-cv-text">
                      {y.count}
                    </span>
                    <div
                      style={{ height: `${h}%` }}
                      className="w-full max-w-[44px] rounded-t-md bg-cv-accent/75 group-hover:bg-cv-accent transition-all"
                    />
                    <span className="text-[10px] text-cv-muted group-hover:text-cv-text truncate max-w-full">
                      {y.year}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-3">
          <div className="font-semibold text-cv-text">File Formats &amp; Size</div>
          <div className="space-y-2.5">
            {analytics.byExtension.length === 0 ? (
              <div className="text-cv-muted">No files yet</div>
            ) : (
              analytics.byExtension.map((e) => {
                const pct = Math.max(2, Math.round((e.bytes / totalBytesSafe) * 100));
                return (
                  <div key={e.ext} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono font-semibold text-cv-text">{e.ext}</span>
                      <span className="text-cv-muted">
                        {e.count} · {formatBytesCompact(e.bytes)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-cv-elevated overflow-hidden">
                      <div style={{ width: `${pct}%` }} className="h-full bg-cv-accent rounded-full" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Top Tags + Largest Folders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-cv-text">
              <Tag className="w-4 h-4 text-sky-400" /> Top Tags
            </div>
            <span className="text-[10px] text-cv-muted">Click to open in Grid</span>
          </div>
          {analytics.topTags.length === 0 ? (
            <div className="text-cv-muted">No tags created yet</div>
          ) : (
            <div className="space-y-1.5">
              {analytics.topTags.map((t) => {
                const pct = Math.max(4, Math.round((t.count / maxTagCount) * 100));
                return (
                  <button
                    key={t.id}
                    onClick={() => onJumpTag(t.name)}
                    className="w-full text-left group space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 min-w-0 truncate group-hover:text-cv-accent">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.colorHex }} />
                        <span className="truncate">{t.name}</span>
                      </span>
                      <span className="text-cv-muted shrink-0 ml-2">
                        {t.count} · {formatBytesCompact(t.bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-cv-elevated overflow-hidden">
                      <div style={{ width: `${pct}%`, backgroundColor: t.colorHex }} className="h-full rounded-full opacity-80 group-hover:opacity-100" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-cv-panel border border-cv-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-cv-text">
              <Folder className="w-4 h-4 text-amber-300" /> Largest Folders
            </div>
            <span className="text-[10px] text-cv-muted">Click to browse</span>
          </div>
          {analytics.topFolders.length === 0 ? (
            <div className="text-cv-muted">No folders yet</div>
          ) : (
            <div className="space-y-1.5">
              {analytics.topFolders.map((f) => {
                const pct = Math.max(4, Math.round((f.bytes / maxFolderBytes) * 100));
                return (
                  <button
                    key={f.path}
                    onClick={() => onJumpFolder(f.path)}
                    className="w-full text-left group space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-[11px] gap-2">
                      <span className="font-mono truncate text-cv-text group-hover:text-cv-accent">
                        {formatFolderDisplayPath(f.path, linkedList)}
                      </span>
                      <span className="text-cv-muted shrink-0">
                        {f.count} · {formatBytesCompact(f.bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-cv-elevated overflow-hidden">
                      <div style={{ width: `${pct}%` }} className="h-full bg-amber-400/80 rounded-full group-hover:bg-amber-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
