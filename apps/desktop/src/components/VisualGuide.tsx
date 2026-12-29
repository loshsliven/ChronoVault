import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Calendar,
  Camera,
  Check,
  Columns2,
  Download,
  EyeOff,
  Fingerprint,
  Flag,
  Folder,
  FolderPlus,
  HardDrive,
  Heart,
  Inbox,
  Layers,
  Monitor,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Unplug,
  ShieldCheck,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';

interface GuideCardProps {
  title: string;
  where: string;
  summary: string;
  steps: string[];
  children: React.ReactNode;
}

function GuideCard({ title, where, summary, steps, children }: GuideCardProps) {
  return (
    <div className="rounded-xl bg-cv-bg border border-cv-border p-3 flex flex-col gap-2">
      <div className="h-[78px] rounded-lg bg-cv-panel border border-cv-border/80 relative overflow-hidden flex items-center justify-center">
        {children}
      </div>
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <span className="text-xs font-semibold text-cv-text leading-tight">{title}</span>
          <span className="px-1.5 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[9px] text-cv-accent shrink-0 whitespace-nowrap">
            {where}
          </span>
        </div>
        <p className="text-[11px] text-cv-muted leading-snug">{summary}</p>
        <div className="flex flex-wrap gap-1 pt-0.5">
          {steps.map((s, i) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cv-panel border border-cv-border text-[9px] text-cv-text"
            >
              <span className="font-bold text-cv-accent">{i + 1}</span>
              <span>{s}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const WORKFLOW: Array<{ n: string; title: string; sub: string }> = [
  { n: '1', title: 'Link Folders', sub: 'Index in place · 0 files copied' },
  { n: '2', title: 'Auto-Buckets & Cull', sub: 'Space peek · P Keep · X Reject' },
  { n: '3', title: 'Tag & Auto-Tag', sub: 'Drag to sidebar or Auto-Tag' },
  { n: '4', title: 'Browse & Export', sub: 'Search Studio · ❤️ Export · Sync' },
];

const KEY_STRIP: Array<[string, string]> = [
  ['Space', 'Instant full-res peek'],
  ['D', 'Vault Dashboard'],
  ['P / X / U', 'Keep / Reject / Clear'],
  ['F', 'Toggle ❤️ Favorite'],
  ['Esc', 'Close Studio / Back / Clear'],
  ['6–9', 'Color labels'],
  ['G / E / C / N', 'Grid / Loupe / Compare / Survey'],
  ['Ctrl+Z', 'Undo tag, flag, or move'],
  ['Ctrl+A', 'Select Day (2nd = All)'],
  ['Ctrl+Wheel', 'Resize grid thumbnails'],
  ['Ctrl+K', 'Quick Menu (Title Bar)'],
  ['[ / ]', 'Toggle side panels'],
];

export function VisualGuide({ onOpenSync }: { onOpenSync?: () => void } = {}) {
  const [paused, setPaused] = useState(false);

  return (
    <div className={`space-y-3.5 ${paused ? 'cv-guide-paused' : ''}`}>
      {/* Header + Play/Pause */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div>
          <div className="text-xs font-semibold text-cv-text">Interactive Visual Guide</div>
          <div className="text-[11px] text-cv-muted">Every feature in plain steps — animated demos show how each action behaves.</div>
        </div>
        <button
          onClick={() => setPaused((p) => !p)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px] text-cv-text shrink-0"
        >
          {paused ? <Play className="w-3 h-3 text-emerald-400" /> : <Pause className="w-3 h-3 text-amber-400" />}
          {paused ? 'Play Demos' : 'Pause Demos'}
        </button>
      </div>

      {/* 4-Step End-to-End Flow */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {WORKFLOW.map((w) => (
          <div key={w.n} className="p-2.5 rounded-xl bg-cv-bg border border-cv-accent/30 flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-cv-accent text-white text-[10px] font-bold flex items-center justify-center shrink-0">
              {w.n}
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-cv-text leading-tight">{w.title}</div>
              <div className="text-[10px] text-cv-muted leading-tight mt-0.5">{w.sub}</div>
            </div>
          </div>
        ))}
      </div>

      {/* 12 Illustrated Feature Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* 1. Link & Unlink Folders */}
        <GuideCard
          title="Link & Unlink Folders (0 Copies)"
          where="Top Bar / Rail"
          summary="Link one main folder to automatically index every nested subfolder right where it sits. Unlink anytime without deleting files."
          steps={['Click Link Folders', 'Pick main folder', 'Unlink safely anytime']}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-9 rounded-md bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
              <FolderPlus className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="relative w-12 flex items-center">
              <div className="w-full h-0.5 bg-cv-border rounded" />
              <div className="cv-g-slide absolute left-0 w-3 h-3 rounded bg-cv-accent shadow" />
            </div>
            <div className="px-2 py-1 rounded-md bg-cv-elevated border border-cv-border flex flex-col items-center">
              <Inbox className="w-3.5 h-3.5 text-cv-accent" />
              <span className="text-[7px] font-bold text-cv-text">Inbox</span>
            </div>
          </div>
        </GuideCard>

        {/* 2. Auto-Sorted Buckets & Reject All */}
        <GuideCard
          title="Auto-Sorted Buckets & Bulk Clean"
          where="Left Rail"
          summary="On scan, ChronoVault automatically separates Camera Photos, Screenshots, WhatsApp/Chat, Documents & Blurry/Dark shots."
          steps={['Open a bucket', 'Click Mark All Rejected', 'Press P on keepers']}
        >
          <div className="flex items-center gap-2">
            <div className="px-2 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center gap-1 text-[9px] text-rose-300 cv-g-pulse">
              <AlertTriangle className="w-3 h-3" /> Blurry
            </div>
            <ArrowRight className="w-3 h-3 text-cv-muted" />
            <div className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[9px] font-semibold">
              Reject All
            </div>
            <ArrowRight className="w-3 h-3 text-cv-muted" />
            <div className="px-2 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-[9px] text-emerald-300 font-semibold">
              P Keep
            </div>
          </div>
        </GuideCard>

        {/* 3. Fast Thumbnails -> Full Original Peek */}
        <GuideCard
          title="Fast Thumbnails → Full-Res Peek"
          where="Space / E"
          summary="Grid uses tiny 400px cached thumbnails for instant scrolling on USB/SSD drives. Loupe & Compare ALWAYS show the crisp original."
          steps={['Toggle Fast Thumb', 'Press Space to inspect', 'Press Space to return']}
        >
          <div className="flex items-center gap-3">
            <div className="px-2.5 py-1.5 rounded-md bg-amber-500/15 border border-amber-400/40 flex flex-col items-center gap-0.5">
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              <span className="text-[7px] font-bold text-amber-300">Grid 400px</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-cv-muted" />
            <div className="cv-g-zoom px-2.5 py-1.5 rounded-md bg-emerald-500/15 border border-emerald-400/50 flex flex-col items-center gap-0.5">
              <Camera className="w-3.5 h-3.5 text-emerald-300" />
              <span className="text-[7px] font-bold text-emerald-300">FULL ORIG</span>
            </div>
          </div>
        </GuideCard>

        {/* 4. Box-Select + Right-Click */}
        <GuideCard
          title="Box-Select & Right-Click Bulk Menu"
          where="Drag + RMB"
          summary="Select dozens of photos at once by holding left-click and dragging a box over them, then right-click to tag, rate, or color together."
          steps={['Hold left-click & drag', 'Right-click selection', 'Tag / Rate / Color']}
        >
          <div className="relative w-36 h-12 flex items-center justify-center gap-2.5">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-8 h-10 rounded bg-cv-elevated border border-cv-border flex items-end justify-center pb-1"
              >
                <Check className="w-2.5 h-2.5 text-cv-accent" />
              </div>
            ))}
            <div className="cv-g-marquee absolute top-0.5 left-2 border border-cv-accent bg-cv-accent/20 rounded-sm pointer-events-none" />
            <MousePointer2 className="w-3.5 h-3.5 text-cv-text drop-shadow absolute bottom-0.5 right-3 cv-g-pulse" />
          </div>
        </GuideCard>

        {/* 5. Drag Photos onto Sidebar */}
        <GuideCard
          title="Drag Photos to Tags & Collections"
          where="Drag → Rail"
          summary="Drag selected photos (or a card's grip icon) onto any sidebar Tag to label or Collection to group virtually — files never move."
          steps={['Select photos', 'Drag onto sidebar row', 'Drop to apply']}
        >
          <div className="flex items-center justify-between w-44">
            <div className="space-y-1">
              <div className="px-2 py-0.5 rounded bg-cv-accent/20 border border-cv-accent/50 text-[9px] flex items-center gap-1 text-cv-accent">
                <Tag className="w-2.5 h-2.5" /> Greece
              </div>
              <div className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[9px] flex items-center gap-1 text-sky-300">
                <Layers className="w-2.5 h-2.5" /> Print Picks
              </div>
            </div>
            <div className="cv-g-drag w-10 h-8 rounded-md bg-cv-accent border border-white/40 shadow flex items-center justify-center text-[9px] font-bold text-white">
              ×3
            </div>
          </div>
        </GuideCard>

        {/* 6. Burst & Duplicate Stacks */}
        <GuideCard
          title="Burst Stacks: Home Grid & Quarantine"
          where="×N Badge"
          summary="Similar shots collapse into ×N stacks in both Home Grid & Quarantine. Click Compare for full-res review, or Best to keep the sharpest."
          steps={['See ×N stack badge', 'Click Compare or Best', 'Swap Original in Quarantine']}
        >
          <div className="flex items-center gap-4">
            <div className="relative w-12 h-9">
              <div
                style={{ '--tx': '-10px', '--ty': '2px', '--rot': '-8deg' } as React.CSSProperties}
                className="cv-g-fan absolute inset-0 rounded bg-rose-500/20 border border-rose-400/40 flex items-center justify-center"
              >
                <X className="w-3 h-3 text-rose-300" />
              </div>
              <div
                style={{ '--tx': '10px', '--ty': '-2px', '--rot': '8deg' } as React.CSSProperties}
                className="cv-g-fan absolute inset-0 rounded bg-emerald-500/25 border border-emerald-400 flex items-center justify-center"
              >
                <Sparkles className="w-3 h-3 text-emerald-300" />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <span className="px-1.5 py-0.5 rounded bg-cv-elevated border border-cv-border text-[9px] flex items-center gap-1">
                <Columns2 className="w-2.5 h-2.5 text-sky-300" /> Compare
              </span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] flex items-center gap-1 text-emerald-300">
                <Flag className="w-2.5 h-2.5" /> Sharpest
              </span>
            </div>
          </div>
        </GuideCard>

        {/* 7. Auto-Tag Rules */}
        <GuideCard
          title="Auto-Tag Rules (Conditions → Marks)"
          where="Top: Auto-Tag"
          summary="Build automatic IF/THEN rules (filename, folder, date, category, blurry) that assign multiple tags, colors, Favorites & Keep/Reject flags."
          steps={['Click Auto-Tag', 'Pick preset or build rule', 'Preview & Apply']}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/40 cv-g-pulse">
              <Wand2 className="w-4 h-4 text-amber-300" />
            </div>
            <ArrowRight className="w-3 h-3 text-cv-muted" />
            <div className="space-y-1 text-[9px]">
              <div className="flex gap-1">
                <span className="px-1.5 py-0.5 rounded bg-cv-accent/20 text-cv-accent">+Tag</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Keep</span>
              </div>
              <div className="px-1.5 py-0.5 rounded bg-cv-elevated text-cv-muted text-center">2026 / Trips</div>
            </div>
          </div>
        </GuideCard>

        {/* 8. Non-Destructive Tag & Undo */}
        <GuideCard
          title="Instant Undo (Tags, Flags & Marks)"
          where="Ctrl+Z"
          summary="Every tag, Favorite, Keep/Reject flag, color label, and duplicate mark can be undone instantly with Ctrl+Z — zero file moves."
          steps={['Tag or mark photos', 'Press Ctrl+Z to undo', 'Originals untouched']}
        >
          <div className="flex items-center gap-3 w-40 justify-center">
            <div className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/50 flex items-center justify-center shrink-0">
              <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
            </div>
            <div className="relative w-20 h-6 flex items-center">
              <div className="w-full h-0.5 bg-cv-border" />
              <div className="cv-g-undo absolute left-0 px-1.5 py-0.5 rounded bg-cv-accent/25 border border-cv-accent flex items-center gap-1 text-[8px] text-cv-accent">
                <Folder className="w-2.5 h-2.5" /> 2026
              </div>
            </div>
          </div>
        </GuideCard>

        {/* 9. Folder Icons & Hideable Menus */}
        <GuideCard
          title="Folder Icons & Hideable Menus"
          where="RMB Folder"
          summary="Give folders custom app-only icons (never changes Windows folders), and hide unused sidebar menus to leave room for your folder tree."
          steps={['Right-click a folder', 'Pick an icon', 'Click eye icon to hide']}
        >
          <div className="flex items-center gap-2.5">
            <div className="cv-g-iconpop p-1.5 rounded-lg bg-rose-500/15 border border-rose-400/30">
              <Heart className="w-3.5 h-3.5 text-rose-300" />
            </div>
            <div className="cv-g-iconpop p-1.5 rounded-lg bg-amber-500/15 border border-amber-400/30" style={{ animationDelay: '0.4s' }}>
              <Sun className="w-3.5 h-3.5 text-amber-300" />
            </div>
            <div className="cv-g-iconpop p-1.5 rounded-lg bg-sky-500/15 border border-sky-400/30" style={{ animationDelay: '0.8s' }}>
              <Camera className="w-3.5 h-3.5 text-sky-300" />
            </div>
            <div className="h-5 w-px bg-cv-border" />
            <div className="p-1.5 rounded-lg bg-cv-elevated border border-cv-border">
              <EyeOff className="w-3.5 h-3.5 text-cv-muted" />
            </div>
          </div>
        </GuideCard>

        {/* 10. Tag Rename/Merge & Color Meanings */}
        <GuideCard
          title="Tag Management & Color Meanings"
          where="RMB Tag"
          summary="Fix typo tags (Rename), combine duplicates (Merge), or remove tags safely without deleting photos. Name colors in Settings."
          steps={['Right-click a tag', 'Rename / Merge / Delete', 'Name colors in Prefs']}
        >
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-1.5 text-[9px]">
              <span className="cv-g-tagcycle px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 line-through">Grece</span>
              <ArrowRight className="w-3 h-3 text-cv-muted" />
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">Greece</span>
            </div>
            <div className="flex items-center gap-1.5">
              {['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'].map((hex, i) => (
                <span
                  key={hex}
                  className="w-3 h-3 rounded-full cv-g-pulse"
                  style={{ backgroundColor: hex, animationDelay: `${i * 0.25}s` }}
                />
              ))}
            </div>
          </div>
        </GuideCard>

        {/* 11. Duplicate Review (Non-Destructive) */}
        <GuideCard
          title="Duplicate Review (Mark Only)"
          where="Top: Duplicates"
          summary="Find exact & similar burst duplicates, pick which original to keep, and mark extras as Rejected (X) — files are never moved or deleted."
          steps={['Open Duplicates', 'Click best original', 'Mark extras Rejected']}
        >
          <div className="flex items-center gap-3">
            <div className="relative w-20 flex items-center">
              <div className="w-7 h-7 rounded bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
                <Flag className="w-3.5 h-3.5 text-emerald-300" />
              </div>
              <div className="cv-g-export absolute left-0 w-4 h-4 rounded bg-emerald-500 flex items-center justify-center shadow">
                <Download className="w-2.5 h-2.5 text-white" />
              </div>
            </div>
            <div className="h-5 w-px bg-cv-border" />
            <div className="p-1.5 rounded-lg bg-rose-500/15 border border-rose-400/40 cv-g-pulse">
              <Trash2 className="w-3.5 h-3.5 text-rose-300" />
            </div>
          </div>
        </GuideCard>

        {/* 12. Sync Vaults (PC -> SSD / HDD) */}
        <GuideCard
          title="Sync Vaults (PC → SanDisk / LaCie)"
          where="Top: Sync Vault"
          summary="Sort on your PC and pull all tags, favorites, colors & collections onto your external drive via SHA-256 hash — image files stay untouched."
          steps={['Click Sync Vault', 'Pick PC catalog.sqlite', 'Preview & Apply']}
        >
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-2 w-44 justify-between">
              <Monitor className="w-4 h-4 text-sky-300 shrink-0" />
              <div className="relative flex-1 h-5 flex items-center justify-center">
                <div className="w-full h-0.5 bg-cv-border" />
                <div className="relative p-1 rounded-full bg-cv-panel border border-emerald-400/70">
                  <Fingerprint className="w-3 h-3 text-emerald-300 cv-g-pulse" />
                </div>
                <span className="cv-sync-packet absolute top-1/2 w-2 h-2 rounded-full bg-cv-accent" />
              </div>
              <HardDrive className="w-4 h-4 text-emerald-300 shrink-0" />
            </div>
            <span className="inline-flex items-center gap-1 text-[8px] text-emerald-300 font-medium">
              <ShieldCheck className="w-2.5 h-2.5" /> 0 bytes changed on actual photos
            </span>
          </div>
        </GuideCard>

        {/* 13. Interactive Search Studio */}
        <GuideCard
          title="Search Studio (Multi-Tag Builder)"
          where="Top: Search Studio"
          summary="Click tags to include (2nd click excludes), drag tag chips to reorder 'By Tag' view, combine with ❤️ Favorites & Calendar Period, and save as a Smart View."
          steps={['Click Search Studio', 'Pick tags & dates', 'Save Smart View']}
        >
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-1">
              <span className="px-2 py-0.5 rounded-full bg-cv-accent text-white text-[8px] font-bold">+Greece</span>
              <span className="px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/50 text-rose-300 text-[8px] font-bold">❤️ Fav</span>
              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[8px] line-through">-Screen</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[8px] text-cv-muted">
              <BookmarkPlus className="w-2.5 h-2.5 text-cv-accent" /> Live match counts dim 0-result tags
            </span>
          </div>
        </GuideCard>

        {/* 14. Calendar Export Wizard */}
        <GuideCard
          title="Export by Tags, Favs & Calendar"
          where="Top: Export"
          summary="Copy selected tags, ❤️ Favorites, or any calendar date range to a share-ready folder (Single Folder default) — originals stay safe."
          steps={['Pick tags / Favorites', 'Optional Calendar Range', 'Copy to folder']}
        >
          <div className="flex items-center gap-2 text-[9px]">
            <div className="px-2 py-1.5 rounded-lg bg-cv-bg border border-cv-border flex items-center gap-1">
              <Calendar className="w-3 h-3 text-sky-300" /> Jul 2026
            </div>
            <ArrowRight className="w-3 h-3 text-cv-muted" />
            <div className="px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 font-semibold">
              Single Folder
            </div>
          </div>
        </GuideCard>

        {/* 15. Review Rejected & Cancel Anytime */}
        <GuideCard
          title="Review Rejected & Cancel Anytime"
          where="Rejected / Progress"
          summary="Filter Rejected items in the sidebar, unreject any photo in 1 click, or click Cancel on any running scan, thumbnail build, or export."
          steps={['Open Rejected', 'Unreject if needed', 'Cancel stops cleanly']}
        >
          <div className="flex items-center gap-2 text-[8px] font-semibold">
            <span className="px-2 py-1 rounded-lg bg-rose-600 text-white inline-flex items-center gap-1">
              <Trash2 className="w-2.5 h-2.5" /> Delete All
            </span>
            <span className="px-2 py-1 rounded-lg bg-cv-panel border border-rose-400/50 text-rose-300 inline-flex items-center gap-1">
              <X className="w-2.5 h-2.5" /> Cancel
            </span>
          </div>
        </GuideCard>

        {/* 16. Portable Single-Folder Links & Safe Eject */}
        <GuideCard
          title="Portable Links & Safe Eject"
          where="Top Bar / Sidebar"
          summary='Keep one main photo folder beside ChronoVault on your USB drive — all subfolders index automatically and stay linked across drive letters. Click "Safe Eject" before unplugging.'
          steps={['Link 1 main folder', 'Subfolders auto-index', 'Safe Eject to unplug']}
        >
          <div className="flex items-center gap-2 text-[8px] font-semibold">
            <span className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 inline-flex items-center gap-1">
              <Unplug className="w-2.5 h-2.5" /> Safe Eject
            </span>
            <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-amber-300 inline-flex items-center gap-1">
              <Zap className="w-2.5 h-2.5" /> Low-Power
            </span>
          </div>
        </GuideCard>
      </div>

      {onOpenSync && (
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/35 text-[11px]">
          <span className="text-cv-text">
            Want to pull tags from another ChronoVault right now?
          </span>
          <button
            onClick={onOpenSync}
            className="px-3 py-1 rounded-lg bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30 font-semibold shrink-0"
          >
            Open Sync Vault
          </button>
        </div>
      )}

      {/* Keyboard & Mouse Cheat Sheet */}
      <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2">
        <div className="text-[11px] font-semibold text-cv-text">Quick Keyboard &amp; Mouse Shortcuts</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {KEY_STRIP.map(([k, label]) => (
            <div
              key={k}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-cv-panel border border-cv-border text-[10px]"
            >
              <kbd className="font-mono font-semibold text-cv-accent shrink-0">{k}</kbd>
              <span className="text-cv-muted truncate">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
