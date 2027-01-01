import { Coffee, PartyPopper, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../utils/i18n';
import { COFFEE_REDIRECT_BASE } from '../utils/gratitude';
import { formatBytesCompact } from './DashboardView';

interface SpaceFreedModalProps {
  open: boolean;
  freedBytes: number;
  deletedCount: number;
  lifetimeBytes: number;
  onOpenExternal: (url: string) => void;
  onDontShowAgain: () => void;
  onClose: () => void;
}

export function SpaceFreedModal({
  open,
  freedBytes,
  deletedCount,
  lifetimeBytes,
  onOpenExternal,
  onDontShowAgain,
  onClose,
}: SpaceFreedModalProps) {
  const { lang } = useI18n();
  const isBg = lang === 'bg';
  const [dontShow, setDontShow] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    if (dontShow) onDontShowAgain();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBg ? 'Освободено място' : 'Space Freed'}
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-cv-panel border border-emerald-500/45 cv-surface-sheen cv-float-studio-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-emerald-500/10 border-b border-emerald-500/25 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <PartyPopper className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-cv-text">
                {isBg
                  ? `Освободи ${formatBytesCompact(freedBytes)}!`
                  : `You just freed ${formatBytesCompact(freedBytes)}!`}
              </h2>
              <p className="text-[11px] text-cv-muted mt-0.5">
                {isBg
                  ? `${deletedCount.toLocaleString()} излишни файла изчистени — 100% офлайн.`
                  : `${deletedCount.toLocaleString()} extra file${deletedCount === 1 ? '' : 's'} cleaned — 100% offline.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {lifetimeBytes > freedBytes && (
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-cv-bg border border-cv-border">
              <span className="text-[11px] text-cv-muted">
                {isBg ? 'Общо спестено място с ChronoVault' : 'Lifetime space freed with ChronoVault'}
              </span>
              <span className="font-mono font-bold text-emerald-400 text-xs">
                {formatBytesCompact(lifetimeBytes)}
              </span>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
            <p className="text-[11.5px] text-cv-text leading-relaxed">
              {isBg
                ? 'ChronoVault е напълно безплатно и без реклами. Ако ти спести време или място, може да почерпиш Крис с едно кафе ☕'
                : 'ChronoVault is free & ad-free forever. If it saved you time or storage, you can buy Chris a coffee to support future updates ☕'}
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenExternal(`${COFFEE_REDIRECT_BASE}?src=app_space_freed`);
                handleClose();
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold inline-flex items-center justify-center gap-2 transition shadow-sm"
            >
              <Coffee className="w-4 h-4" />
              <span>{isBg ? 'Почерпи разработчика с кафе' : 'Buy the developer a coffee'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-[11px] text-cv-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShow}
                onChange={(e) => setDontShow(e.target.checked)}
                className="rounded border-cv-border accent-cv-accent"
              />
              <span>{isBg ? 'Не показвай повече' : "Don't show again"}</span>
            </label>
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-1.5 rounded-xl bg-cv-elevated border border-cv-border hover:border-cv-accent text-cv-text font-medium transition"
            >
              {isBg ? 'Готово' : 'Done'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] text-cv-muted">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              {isBg
                ? 'Показва се най-много веднъж на 30 дни при голямо почистване.'
                : 'Shown at most once every 30 days after a large cleanup.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
