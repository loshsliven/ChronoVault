import { getCurrentWindow } from '@tauri-apps/api/window';
import { Copy, History, Loader2, Minus, Moon, Settings, Square, Sun, Unplug, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isTauriRuntime } from '../api/client';
import { isMacPlatform, isMobilePlatform } from '../utils/hotkeys';
import type { ThemeMode } from '../utils/settings';
import { CvLogo } from './ui/StudioControls';

interface TitleBarProps {
  vaultName: string;
  readOnly: boolean;
  hasVault: boolean;
  ejecting?: boolean;
  theme?: ThemeMode;
  historyCount?: number;
  historyDate?: string;
  onToggleTheme?: () => void;
  onOpenHistory?: () => void;
  onSafeEject?: () => void;
  onOpenSettings: () => void;
}

export function TitleBar({
  vaultName,
  readOnly,
  hasVault,
  ejecting,
  theme = 'light',
  historyCount = 0,
  historyDate,
  onToggleTheme,
  onOpenHistory,
  onSafeEject,
  onOpenSettings,
}: TitleBarProps) {
  const isTauri = isTauriRuntime();
  const isMac = isMacPlatform();
  const isMobile = isMobilePlatform();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri || isMobile) return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setIsMaximized).catch(() => {});
    let unlisten: (() => void) | undefined;
    void win
      .onResized(() => {
        void win.isMaximized().then(setIsMaximized).catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [isTauri]);

  const handleMinimize = () => {
    if (isTauri) void getCurrentWindow().minimize();
  };
  const handleToggleMax = () => {
    if (isTauri) void getCurrentWindow().toggleMaximize();
  };
  const handleClose = () => {
    if (isTauri) void getCurrentWindow().close();
  };

  return (
    <div
      data-tauri-drag-region={!isMobile ? '' : undefined}
      onDoubleClick={isMobile ? undefined : handleToggleMax}
      className="min-h-9 shrink-0 bg-cv-rail border-b border-cv-border flex items-center justify-between pl-3 pr-1 text-[11px] text-cv-muted select-none pt-[env(safe-area-inset-top)]"
    >
      {/* Left: macOS traffic lights (on macOS) + Brand emblem + Vault Pill */}
      <div data-tauri-drag-region className="flex items-center gap-2 min-w-0">
        {isTauri && isMac && (
          <div className="flex items-center gap-1.5 mr-1.5 group">
            <button
              type="button"
              onClick={handleClose}
              title="Close"
              aria-label="Close window"
              className="w-3 h-3 rounded-full bg-[#ff5f57] border border-[#e0443e] flex items-center justify-center text-[8px] font-bold text-[#4d0000]/0 group-hover:text-[#4d0000]/90 transition"
            >
              ×
            </button>
            <button
              type="button"
              onClick={handleMinimize}
              title="Minimize"
              aria-label="Minimize window"
              className="w-3 h-3 rounded-full bg-[#febc2e] border border-[#d89e24] flex items-center justify-center text-[8px] font-bold text-[#995700]/0 group-hover:text-[#995700]/90 transition"
            >
              −
            </button>
            <button
              type="button"
              onClick={handleToggleMax}
              title={isMaximized ? 'Restore' : 'Zoom'}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              className="w-3 h-3 rounded-full bg-[#28c840] border border-[#1aab29] flex items-center justify-center text-[8px] font-bold text-[#006500]/0 group-hover:text-[#006500]/90 transition"
            >
              +
            </button>
          </div>
        )}
        <div className="pointer-events-none flex items-center gap-2 min-w-0">
          <CvLogo size={18} />
          <span className="font-semibold tracking-tight text-cv-text text-[12px]">ChronoVault</span>
        </div>
        <div className="pointer-events-none hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-cv-panel border border-cv-border text-[10px] min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              !hasVault ? 'bg-cv-muted' : readOnly ? 'bg-amber-400' : 'bg-emerald-500'
            }`}
          />
          <span className="truncate font-mono text-cv-text/85 max-w-[160px]">{vaultName}</span>
          {readOnly && (
            <span className="text-[9px] font-semibold text-amber-400 ml-0.5">RO</span>
          )}
        </div>
      </div>

      {/* Right: Eject + History + Theme + Settings + Window Controls */}
      <div className="flex items-center h-full">
        {hasVault && onSafeEject && (
          <button
            type="button"
            onClick={onSafeEject}
            disabled={ejecting}
            title="Flush database & safely unmount vault before unplugging your drive"
            className="my-1.5 mr-1 px-2 py-0.5 flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/25 font-semibold text-[10px] transition disabled:opacity-60 shrink-0"
          >
            {ejecting ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Unplug className="w-3 h-3" />
            )}
            <span className="hidden lg:inline">{ejecting ? 'Flushing…' : 'Eject'}</span>
          </button>
        )}

        {onOpenHistory && (
          <button
            type="button"
            onClick={onOpenHistory}
            title={`Action History · ${historyDate || 'Today'} (${isMac ? '⌘H' : 'Ctrl+H'})`}
            className="h-full px-2.5 flex items-center gap-1.5 text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition relative"
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            {historyDate && (
              <span className="text-[10px] font-mono text-cv-text/80 whitespace-nowrap">
                {historyDate}
              </span>
            )}
            {historyCount > 0 && (
              <span className="px-1.5 rounded-full bg-cv-accent/15 text-cv-accent text-[9px] font-mono font-semibold">
                {historyCount}
              </span>
            )}
          </button>
        )}

        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Switch to Obsidian Darkroom' : 'Switch to Gallery Paper (Light)'}
            className="h-full w-8 flex items-center justify-center text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          title={`Settings, Themes & Guide (${isMac ? '⌘,' : 'Ctrl+,'})`}
          className="h-full w-8 flex items-center justify-center text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {isTauri && !isMac && !isMobile && (
          <div className="flex items-center h-full ml-1 border-l border-cv-border/60">
            <button
              type="button"
              onClick={handleMinimize}
              title="Minimize"
              className="h-full w-10 flex items-center justify-center text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleMax}
              title={isMaximized ? 'Restore' : 'Maximize'}
              className="h-full w-10 flex items-center justify-center text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
            >
              {isMaximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={handleClose}
              title="Close"
              className="h-full w-10 flex items-center justify-center text-cv-muted hover:text-white hover:bg-rose-600 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
