import { Keyboard, SlidersHorizontal, X } from 'lucide-react';
import {
  DEFAULT_HOTKEYS,
  HOTKEY_GROUPS,
  HOTKEY_META,
  formatHotkeyParts,
  isMacPlatform,
  type HotkeyMap,
} from '../utils/hotkeys';

interface ShortcutsHudModalProps {
  open: boolean;
  hotkeys?: HotkeyMap;
  onCustomize?: () => void;
  onClose: () => void;
}

export function ShortcutsHudModal({
  open,
  hotkeys = DEFAULT_HOTKEYS,
  onCustomize,
  onClose,
}: ShortcutsHudModalProps) {
  if (!open) return null;
  const mac = isMacPlatform();

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        className="w-full max-w-[700px] rounded-2xl bg-cv-panel/95 cv-studio-frost border border-cv-border shadow-2xl overflow-hidden cv-center-toast-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-cv-border">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-cv-accent/15 border border-cv-accent/35 text-cv-accent flex items-center justify-center">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-bold text-cv-text leading-tight">Keyboard Shortcuts</h2>
              <p className="text-[11px] text-cv-muted">
                Press {formatHotkeyParts(hotkeys.shortcutsHud, mac).join('+')} or Esc anytime to dismiss
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onCustomize && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCustomize();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-elevated hover:bg-cv-border/60 border border-cv-border text-[11px] font-semibold text-cv-text transition"
              >
                <SlidersHorizontal className="w-3 h-3 text-cv-accent" />
                Customize
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shortcuts"
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[75vh] overflow-y-auto">
          {HOTKEY_GROUPS.map((group) => {
            const items = HOTKEY_META.filter((m) => m.group === group);
            const isWide = group === 'Power & History';
            return (
              <div key={group} className={isWide ? 'md:col-span-2' : ''}>
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-cv-muted mb-2.5">
                  {group}
                </div>
                <div className={isWide ? 'grid grid-cols-1 md:grid-cols-2 gap-2' : 'space-y-2'}>
                  {items.map((it) => {
                    const binding = hotkeys[it.id] || DEFAULT_HOTKEYS[it.id];
                    const parts = formatHotkeyParts(binding, mac);
                    return (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-cv-bg/80 border border-cv-border/70 text-[12px]"
                      >
                        <span className="text-cv-muted">{it.desc}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {parts.map((k, idx) => (
                            <kbd
                              key={`${k}-${idx}`}
                              className="px-1.5 py-0.5 rounded-md bg-cv-elevated border border-cv-border text-[10.5px] font-mono font-semibold text-cv-text"
                            >
                              {k}
                            </kbd>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
