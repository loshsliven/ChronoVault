import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CopyCheck,
  Flag,
  Folder,
  FolderOpen,
  FolderTree,
  HardDrive,
  Heart,
  Layers,
  Link2,
  ShieldCheck,
  Sparkles,
  Tag,
  Unlink,
  Unplug,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { CvLogo } from './ui/StudioControls';

interface OnboardingWalkthroughModalProps {
  open: boolean;
  onClose: () => void;
  onLinkFirstFolder: () => void;
}

const TOTAL_STEPS = 5;

const STEP_LABELS = ['Welcome', 'Link Folders', 'Cull & Pick', 'Tag & Search', 'Export & Eject'];

export function OnboardingWalkthroughModal({
  open,
  onClose,
  onLinkFirstFolder,
}: OnboardingWalkthroughModalProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStep((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isFirst = step === 0;
  const isLast = step === TOTAL_STEPS - 1;
  const pct = ((step + 1) / TOTAL_STEPS) * 100;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ChronoVault Welcome Walkthrough"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Progress */}
        <div className="bg-cv-rail border-b border-cv-border">
          <div className="px-5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CvLogo size={28} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-cv-text truncate">Quick Tour · ChronoVault</div>
                <div className="text-[10px] text-cv-muted">
                  Step {step + 1} of {TOTAL_STEPS} · Optional — skip anytime or replay in Settings
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Skip tutorial (Esc)"
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Step pills */}
          <div className="px-5 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
            {STEP_LABELS.map((label, idx) => {
              const active = idx === step;
              const done = idx < step;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setStep(idx)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-semibold whitespace-nowrap transition border ${
                    active
                      ? 'bg-cv-accent text-white border-cv-accent'
                      : done
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                        : 'bg-cv-panel text-cv-muted border-cv-border hover:text-cv-text'
                  }`}
                >
                  {idx + 1}. {label}
                </button>
              );
            })}
          </div>

          <div className="h-0.5 w-full bg-cv-bg">
            <div className="h-full bg-cv-accent transition-all duration-200" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {/* Slide Body */}
        <div className="p-6 overflow-y-auto text-xs space-y-4">
          {step === 0 && (
            <div className="space-y-5">
              <div className="p-5 rounded-2xl bg-cv-bg border border-cv-accent/35 text-center space-y-2.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  0 files copied, moved, or deleted
                </div>
                <h2 className="text-xl font-bold text-cv-text">Welcome to ChronoVault</h2>
                <p className="text-xs text-cv-muted max-w-md mx-auto leading-relaxed">
                  A lightweight, ultra-fast photo indexer for browsing, tagging, culling, and exporting — built for portable drives and low-RAM PCs.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-1.5">
                  <Link2 className="w-4 h-4 text-sky-400" />
                  <div className="font-semibold text-cv-text">Link In Place</div>
                  <p className="text-[11px] text-cv-muted leading-snug">
                    Indexes photos right where they sit. Your originals are never touched or duplicated.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-1.5">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <div className="font-semibold text-cv-text">Fast 400px Cache</div>
                  <p className="text-[11px] text-cv-muted leading-snug">
                    Tiny SQLite thumbnails keep scrolling smooth and RAM low. Loupe always opens full originals.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-1.5">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  <div className="font-semibold text-cv-text">Portable Ready</div>
                  <p className="text-[11px] text-cv-muted leading-snug">
                    Keep one main folder with subfolders on your USB drive — stays linked across <code className="text-cv-text">E:\ → G:\</code>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-cv-text">Link &amp; Unlink Folders Anytime</h2>
                <p className="text-xs text-cv-muted mt-1 leading-relaxed">
                  Click <strong className="text-cv-text">Link Folders</strong> in the top bar (or drag a folder onto the window). Linking one main folder automatically indexes every nested subfolder inside it.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-cv-bg border border-cv-border grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-accent text-white text-[11px] font-semibold">
                    <Link2 className="w-3.5 h-3.5" /> Link Folders
                  </div>
                  <div className="rounded-lg bg-cv-panel border border-cv-border p-2.5 space-y-1.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between text-sky-300 font-semibold">
                      <span className="flex items-center gap-1.5">
                        <Link2 className="w-3 h-3" /> AllPhotos
                      </span>
                      <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35">
                        <Unlink className="w-2.5 h-2.5" /> Unlink
                      </span>
                    </div>
                    <div className="pl-4 flex items-center gap-1.5 text-cv-text">
                      <Folder className="w-3 h-3 text-amber-300" /> 2024 / Greece
                    </div>
                    <div className="pl-4 flex items-center gap-1.5 text-cv-text">
                      <Folder className="w-3 h-3 text-amber-300" /> 2025 / Family
                    </div>
                    <div className="pl-4 flex items-center gap-1.5 text-cv-muted">
                      <FolderOpen className="w-3 h-3" /> ...all subfolders auto-indexed
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 text-[11px] text-cv-muted leading-relaxed">
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-cv-text">
                    <strong className="text-emerald-300">Drive-Letter Independent:</strong> Same-drive links use portable relative paths (<code className="font-mono">../AllPhotos</code>), so plugging into another PC just works.
                  </div>
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-cv-text">
                    <strong className="text-rose-300">Safe Unlink:</strong> Unlinking asks for a quick 2-click confirmation and only removes the folder from the app&apos;s index. Original files are never deleted.
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-cv-text">Fast Culling, Peeking &amp; Smart Buckets</h2>
                <p className="text-xs text-cv-muted mt-1 leading-relaxed">
                  Review thousands of shots smoothly with keyboard shortcuts. Automatic buckets separate Photos, Videos, Screenshots, WhatsApp/Chat, Documents, and Blurry/Dark frames.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  { key: 'Space', label: 'Peek / Play', desc: 'Inspect photo or play/pause video', icon: Zap, tone: 'text-amber-400' },
                  { key: 'F', label: 'Favorite', desc: 'Highlight your best shots', icon: Heart, tone: 'text-rose-400' },
                  { key: 'X', label: 'Mark Rejected', desc: 'Review & delete in Rejected tab', icon: X, tone: 'text-rose-400' },
                  { key: 'U', label: 'Restore', desc: 'Unreject back to library', icon: Flag, tone: 'text-emerald-400' },
                  { key: 'Ctrl+H', label: 'Action History', desc: 'Inspect & undo specific steps', icon: Sparkles, tone: 'text-sky-400' },
                  { key: 'Ctrl+Z', label: 'Instant Undo', desc: 'Revert last mark or tag', icon: Layers, tone: 'text-cv-accent' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.key} className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <kbd className="px-2 py-0.5 rounded bg-cv-panel border border-cv-border font-mono text-[10px] font-bold text-cv-accent">
                          {item.key}
                        </kbd>
                        <Icon className={`w-3.5 h-3.5 ${item.tone}`} />
                      </div>
                      <div className="font-semibold text-cv-text text-[11px]">{item.label}</div>
                      <div className="text-[10px] text-cv-muted">{item.desc}</div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-start gap-2 text-[11px] text-cv-text">
                <CopyCheck className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                <span>
                  <strong>Duplicate Review:</strong> Use <em>Duplicates</em> in the top bar to spot exact &amp; similar burst shots, keep one or more favorites, and mark extras as Rejected — then delete them cleanly from the Rejected tab when ready.
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-cv-text">Multi-Tag, Collections &amp; Search Studio</h2>
                <p className="text-xs text-cv-muted mt-1 leading-relaxed">
                  Organize virtually without touching a single file on disk. Combine multiple tags, Favorites, media types, and calendar dates in real time.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cv-accent text-white text-[10px] font-semibold">
                    <Tag className="w-3 h-3" /> +Greece
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-semibold">
                    <Heart className="w-3 h-3 fill-rose-500 text-rose-500" /> Favorites
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] line-through">
                    -Screenshot
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cv-panel border border-cv-border text-sky-300 text-[10px]">
                    <Calendar className="w-3 h-3" /> Jul 2026
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-cv-panel border border-cv-border space-y-1">
                    <div className="font-semibold text-cv-text flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-cv-accent" /> Drag to Tag
                    </div>
                    <p className="text-[10px] text-cv-muted">Select photos and drag them onto any sidebar Tag or Collection.</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-cv-panel border border-cv-border space-y-1">
                    <div className="font-semibold text-cv-text flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-amber-300" /> Auto-Tag Rules
                    </div>
                    <p className="text-[10px] text-cv-muted">Automatically tag screenshots, receipts, chats &amp; blurry shots.</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-cv-panel border border-cv-border space-y-1">
                    <div className="font-semibold text-cv-text flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-sky-300" /> Search Studio
                    </div>
                    <p className="text-[10px] text-cv-muted">Live match counts with AND/OR/NOT logic and saved Smart Views.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-cv-text">Share-Ready Export &amp; Safe Eject</h2>
                <p className="text-xs text-cv-muted mt-1 leading-relaxed">
                  When you want copies to share or back up, <strong className="text-cv-text">Export</strong> copies your exact selection, tags, Favorites, or date range into any folder — originals always stay untouched.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { title: 'Single Folder', ex: 'Export/IMG_01.jpg', icon: Folder },
                  { title: 'By Tag', ex: 'Export/Greece/', icon: Tag },
                  { title: 'By Date', ex: 'Export/2026/07/', icon: Calendar },
                  { title: 'Tag → Date', ex: 'Greece/2026-07/', icon: FolderTree },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <div key={opt.title} className="p-2.5 rounded-xl bg-cv-bg border border-emerald-500/35 space-y-1">
                      <Icon className="w-3.5 h-3.5 text-emerald-400" />
                      <div className="font-semibold text-cv-text text-[11px]">{opt.title}</div>
                      <div className="text-[9px] font-mono text-cv-muted truncate">{opt.ex}</div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-start gap-2.5 text-[11px] text-cv-text">
                <Unplug className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-emerald-300">Before Unplugging Your Portable Drive</div>
                  <p className="text-cv-muted mt-0.5 leading-snug">
                    Click <strong className="text-cv-text">Safe Eject</strong> in the top bar (or bottom-left sidebar) to flush SQLite journals cleanly and close open handles.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-5 py-3.5 border-t border-cv-border bg-cv-rail flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
          >
            {isLast ? 'Finish' : 'Skip Tutorial'}
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-xs font-medium text-cv-text"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={onLinkFirstFolder}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cv-accent text-white text-xs font-semibold hover:brightness-110 shadow-sm"
              >
                <Link2 className="w-3.5 h-3.5" /> Link My First Folder →
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cv-accent text-white text-xs font-semibold hover:brightness-110 shadow-sm"
              >
                <span>{isFirst ? 'Start Quick Tour' : 'Next'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
