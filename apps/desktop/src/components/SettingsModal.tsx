import type { VaultStatus } from '@chronovault/contracts';
import { ArrowLeftRight, BookOpen, Download, ExternalLink, FolderOpen, HardDrive, Keyboard, Link2, Loader2, MessageSquarePlus, Moon, RefreshCw, RotateCcw, ShieldCheck, SlidersHorizontal, Sun, Trash2, X, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cvClient } from '../api/client';
import { useI18n } from '../utils/i18n';
import { COLOR_LABEL_META } from '../utils/curationMeta';
import {
  DEFAULT_HOTKEYS,
  HOTKEY_GROUPS,
  HOTKEY_META,
  eventToBinding,
  formatHotkeyLabel,
  formatHotkeyParts,
  isAndroidPlatform,
  isMacPlatform,
  type HotkeyActionId,
} from '../utils/hotkeys';
import type { UpdateProgressPayload } from '../utils/updater';
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  SIDEBAR_SECTION_META,
  THEME_PRESETS,
  WORKFLOW_COLOR_LABEL_NAMES,
  type AppSettings,
  type SidebarSectionKey,
} from '../utils/settings';
import { FeedbackChangelogTab } from './FeedbackChangelogTab';
import { VisualGuide } from './VisualGuide';
import { CvSwitch } from './ui/StudioControls';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  status: VaultStatus | null;
  buildingThumbs?: boolean;
  onChange: (next: AppSettings) => void;
  onRebuildThumbs?: () => void;
  onClearThumbs?: () => void;
  onOpenSync?: () => void;
  onCheckForUpdates?: () => void;
  checkingUpdate?: boolean;
  appVersion?: string;
  updatingApp?: boolean;
  updateProgress?: UpdateProgressPayload | null;
  onInstallUpdateFromFile?: () => void;
  onInstallUpdateFromFolder?: () => void;
  onOpenDownloadPage?: () => void;
  onReplayWalkthrough?: () => void;
  initialTab?: Tab;
  onClose: () => void;
}

export type SettingsTab = 'prefs' | 'hotkeys' | 'guide' | 'vault' | 'updates' | 'feedback';
type Tab = SettingsTab;

export function SettingsModal({
  open,
  settings,
  status,
  buildingThumbs = false,
  onChange,
  onRebuildThumbs,
  onClearThumbs,
  onOpenSync,
  onCheckForUpdates,
  checkingUpdate = false,
  appVersion,
  updatingApp = false,
  updateProgress = null,
  onInstallUpdateFromFile,
  onInstallUpdateFromFolder,
  onOpenDownloadPage,
  onReplayWalkthrough,
  initialTab,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'prefs');
  const { lang, setLang, t } = useI18n();
  const isBg = lang === 'bg';
  const [ignoredDupCount, setIgnoredDupCount] = useState<number>(0);
  const [resettingIgnored, setResettingIgnored] = useState(false);

  useEffect(() => {
    if (!open) return;
    void cvClient
      .countIgnoredDuplicatePairs()
      .then((n) => setIgnoredDupCount(n))
      .catch(() => setIgnoredDupCount(0));
  }, [open]);
  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);
  const [hotkeyNotice, setHotkeyNotice] = useState<string | null>(null);
  const mac = isMacPlatform();

  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab);
    }
    if (!open) {
      setRecordingId(null);
      setHotkeyNotice(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!recordingId) {
      delete document.body.dataset.hotkeyRecording;
      return;
    }
    document.body.dataset.hotkeyRecording = 'true';
    const onCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setHotkeyNotice('Recording cancelled.');
        return;
      }
      const nextBinding = eventToBinding(e);
      if (!nextBinding) {
        if (e.key === 'Tab') {
          setHotkeyNotice('Tab and Esc are reserved and cannot be assigned.');
        }
        return;
      }
      const current = { ...DEFAULT_HOTKEYS, ...(settings.hotkeys ?? {}) };
      const prevForTarget = current[recordingId];
      const conflictId = (Object.keys(current) as HotkeyActionId[]).find(
        (id) => id !== recordingId && current[id].toLowerCase() === nextBinding.toLowerCase(),
      );
      const updated = { ...current, [recordingId]: nextBinding };
      if (conflictId) {
        updated[conflictId] = prevForTarget;
        const conflictMeta = HOTKEY_META.find((m) => m.id === conflictId);
        const targetMeta = HOTKEY_META.find((m) => m.id === recordingId);
        setHotkeyNotice(
          `Assigned ${formatHotkeyLabel(nextBinding, mac)} to ${targetMeta?.label ?? recordingId} and swapped ${conflictMeta?.label ?? conflictId} to ${formatHotkeyLabel(prevForTarget, mac)}.`,
        );
      } else {
        const targetMeta = HOTKEY_META.find((m) => m.id === recordingId);
        setHotkeyNotice(`Assigned ${formatHotkeyLabel(nextBinding, mac)} to ${targetMeta?.label ?? recordingId}.`);
      }
      onChange({ ...settings, hotkeys: updated });
      setRecordingId(null);
    };
    window.addEventListener('keydown', onCapture, true);
    return () => {
      delete document.body.dataset.hotkeyRecording;
      window.removeEventListener('keydown', onCapture, true);
    };
  }, [recordingId, settings, onChange, mac]);

  if (!open) return null;

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    onChange({ ...settings, [key]: val });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Guide"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold">{t('settings.headerTitle')}</h2>
            <p className="text-[11px] text-cv-muted">{t('settings.headerSubtitle')}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Native Desktop Left-Sidebar Preferences Layout */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          <aside className="sm:w-48 shrink-0 bg-cv-rail border-b sm:border-b-0 sm:border-r border-cv-border p-2.5 flex sm:flex-col gap-1 text-xs overflow-x-auto sm:overflow-visible">
            <div className="hidden sm:block px-2 pt-0.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-cv-muted">
              {isBg ? 'Работно пространство' : 'Workspace'}
            </div>
            {(
              [
                { id: 'prefs', label: t('settings.tabPrefs'), icon: SlidersHorizontal },
                { id: 'hotkeys', label: t('settings.tabHotkeys'), icon: Keyboard },
                { id: 'guide', label: t('settings.tabGuide'), icon: BookOpen },
                { id: 'vault', label: t('settings.tabVault'), icon: HardDrive },
                { id: 'updates', label: t('settings.tabUpdates'), icon: RefreshCw },
                { id: 'feedback', label: lang === 'bg' ? 'Промени и Идеи' : 'Changelog & Feedback', icon: MessageSquarePlus },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border border-transparent text-left transition whitespace-nowrap ${
                    active
                      ? 'cv-nav-active'
                      : 'text-cv-muted hover:text-cv-text hover:bg-cv-elevated/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11.5px]">{item.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="flex-1 min-w-0 overflow-y-auto p-5 text-xs space-y-4 bg-cv-bg/40">
          {tab === 'prefs' && (
            <div className="space-y-3">
              {/* Language Switcher (EN / BG) right at the top of Preferences */}
              <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-2.5">
                <div>
                  <div className="font-semibold text-cv-text">{t('settings.languageTitle')}</div>
                  <div className="text-[11px] text-cv-muted">{t('settings.languageDesc')}</div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                      lang === 'en'
                        ? 'bg-cv-accent border-cv-accent text-white shadow-sm'
                        : 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent'
                    }`}
                  >
                    English (EN)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('bg')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                      lang === 'bg'
                        ? 'bg-cv-accent border-cv-accent text-white shadow-sm'
                        : 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent'
                    }`}
                  >
                    Български (BG)
                  </button>
                </div>
              </div>
              {/* Theme & Accent Color */}
              <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-3">
                {/* 1-Click Low-Power / Weak PC Mode */}
                {(() => {
                  const lowPowerOn =
                    settings.useFastThumbnails &&
                    !settings.enableGifAnimations &&
                    !settings.enableAnimations;
                  return (
                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-emerald-300">
                          {isBg ? 'Икономичен режим / Слаб компютър' : 'Low-Power / Weak PC Mode'}{' '}
                          {lowPowerOn ? (isBg ? '· АКТИВЕН' : '· ACTIVE') : ''}
                        </div>
                        <div className="text-[10px] text-cv-muted">
                          {isBg
                            ? 'Включва бързи 400px миниатюри и изключва GIF/анимациите за максимална скорост.'
                            : 'Enables Fast 400px Thumbnails & turns off GIFs/animations for maximum speed.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onChange(
                            lowPowerOn
                              ? {
                                  ...settings,
                                  enableAnimations: true,
                                }
                              : {
                                  ...settings,
                                  useFastThumbnails: true,
                                  enableGifAnimations: false,
                                  enableAnimations: false,
                                },
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border shrink-0 transition ${
                          lowPowerOn
                            ? 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent'
                            : 'bg-emerald-600 border-emerald-500 text-white hover:brightness-110'
                        }`}
                      >
                        {lowPowerOn
                          ? isBg
                            ? 'Възстанови стандартния'
                            : 'Restore Standard'
                          : isBg
                            ? 'Включи бърз режим'
                            : 'Enable Fast Mode'}
                      </button>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <div>
                    <div className="font-semibold text-cv-text">
                      {isBg ? 'Тема на интерфейса' : 'Studio Atmosphere'}
                    </div>
                    <div className="text-[11px] text-cv-muted">
                      {isBg
                        ? 'Избери между светла тема (по подразбиране) и тъмна тема (Obsidian Darkroom).'
                        : 'Choose between warm alabaster light table (default) or Obsidian Darkroom.'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {THEME_PRESETS.map((tp) => {
                      const active = settings.theme === tp.id;
                      const label = isBg
                        ? tp.isDark
                          ? 'Тъмна (Obsidian)'
                          : 'Светла (Gallery Paper)'
                        : tp.label;
                      const desc = isBg
                        ? tp.isDark
                          ? 'Неутрална тъмна тема за комфортно разглеждане'
                          : 'Светла тема по подразбиране'
                        : tp.desc;
                      return (
                        <button
                          key={tp.id}
                          type="button"
                          onClick={() => update('theme', tp.id)}
                          title={desc}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            active
                              ? 'border-cv-accent ring-2 ring-cv-accent/25 bg-cv-panel shadow-sm'
                              : 'border-cv-border bg-cv-panel/60 hover:border-cv-muted/70'
                          }`}
                        >
                          <div
                            className="h-9 rounded-lg border border-black/15 overflow-hidden flex mb-1.5"
                            style={{ backgroundColor: tp.swatches.bg }}
                          >
                            <div className="w-1/4 h-full" style={{ backgroundColor: tp.swatches.rail }} />
                            <div className="flex-1 p-1 flex flex-col justify-between">
                              <div className="h-1.5 w-3/4 rounded-full" style={{ backgroundColor: tp.swatches.text, opacity: 0.45 }} />
                              <div className="flex gap-1">
                                <div className="h-2.5 flex-1 rounded-sm" style={{ backgroundColor: tp.swatches.panel }} />
                                <div className="h-2.5 flex-1 rounded-sm" style={{ backgroundColor: tp.swatches.panel }} />
                              </div>
                            </div>
                          </div>
                          <div className="text-[11px] font-semibold text-cv-text truncate">{label}</div>
                          <div className="text-[9.5px] text-cv-muted truncate">
                            {tp.isDark ? (isBg ? 'Тъмна' : 'Dark') : isBg ? 'Светла' : 'Light'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-cv-muted">{isBg ? 'Акцентен цвят' : 'Accent Color'}</span>
                  <div className="flex items-center gap-2">
                    {ACCENT_PRESETS.map((p) => (
                      <button
                        key={p.key}
                        onClick={() => update('accentColor', p.key)}
                        title={p.label}
                        className={`w-5 h-5 rounded-full transition ${
                          settings.accentColor === p.key
                            ? 'ring-2 ring-offset-2 ring-offset-cv-bg ring-cv-text scale-110'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: p.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Automatic Smart Thumbnails */}
              <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2.5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-semibold text-cv-text flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />{' '}
                      {isBg ? 'Автоматични умни миниатюри' : 'Automatic Smart Thumbnails'}
                    </div>
                    <div className="text-[11px] text-cv-muted mt-0.5 leading-relaxed">
                      {isBg ? (
                        <>
                          Винаги оптимизирани за нисък разход на RAM, GPU и USB скорост: <strong>400px</strong> кеш за малки плочки, <strong>800px</strong> за по-големи, <strong>1800px</strong> при преглед на цял екран и пълният оригинал само при увеличение.
                        </>
                      ) : (
                        <>
                          Always optimized to protect RAM, GPU &amp; USB speed: <strong>400px</strong> cached thumbs for tiles ≤ 200px, <strong>800px</strong> crisp previews for larger tiles, <strong>1800px</strong> screen-fit in Loupe, and the full original only when you zoom in.
                        </>
                      )}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold shrink-0">
                    {isBg ? 'Авто' : 'Auto'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 text-[11px]">
                  <span className="text-cv-muted">
                    {isBg ? 'Предложи предварително кеширане над' : 'Suggest pre-build above'}
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={50}
                      max={1000}
                      step={50}
                      value={settings.thumbPromptThreshold}
                      onChange={(e) => update('thumbPromptThreshold', Number(e.target.value))}
                      className="w-28 accent-amber-500"
                    />
                    <span className="font-mono text-amber-300 w-20 text-right">
                      {settings.thumbPromptThreshold} {isBg ? 'снимки' : 'photos'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {onRebuildThumbs && (
                    <button
                      disabled={buildingThumbs || Boolean(status?.readOnly)}
                      onClick={onRebuildThumbs}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-amber-400 text-[11px] disabled:opacity-40"
                    >
                      <Zap className="w-3 h-3 text-amber-400" />
                      {buildingThumbs
                        ? isBg
                          ? 'Създаване…'
                          : 'Building...'
                        : isBg
                          ? 'Създай / Обнови кеша'
                          : 'Build / Refresh Cache'}
                    </button>
                  )}
                  {onClearThumbs && (
                    <button
                      disabled={buildingThumbs || Boolean(status?.readOnly)}
                      onClick={onClearThumbs}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-rose-400 text-[11px] text-rose-300 disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" /> {isBg ? 'Изчисти кеша' : 'Clear Cache'}
                    </button>
                  )}
                </div>
              </div>

              {/* Sidebar Menu Visibility */}
              <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2">
                <div className="font-semibold text-cv-text">
                  {isBg ? 'Видими секции в страничното меню' : 'Visible Sidebar Menus'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {SIDEBAR_SECTION_META.map((sec) => {
                    const visible = !settings.hiddenSidebarSections.includes(sec.key);
                    const secLabelBg: Record<string, string> = {
                      library: 'Библиотека',
                      buckets: 'Авто-категории',
                      linked: 'Свързани папки',
                      collections: 'Колекции',
                      tags: 'Етикети',
                      smart_views: 'Умни изгледи',
                    };
                    const secLabel = isBg ? (secLabelBg[sec.key] ?? sec.label) : sec.label;
                    const toggle = (nextVis: boolean) => {
                      const nextHidden: SidebarSectionKey[] = nextVis
                        ? settings.hiddenSidebarSections.filter((k) => k !== sec.key)
                        : [...new Set([...settings.hiddenSidebarSections, sec.key])];
                      update('hiddenSidebarSections', nextHidden);
                    };
                    return (
                      <div
                        key={sec.key}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cv-panel border border-cv-border text-[11px]"
                      >
                        <span className="truncate">{secLabel}</span>
                        <CvSwitch
                          size="sm"
                          checked={visible}
                          onChange={toggle}
                          ariaLabel={isBg ? `Покажи ${secLabel}` : `Show ${secLabel}`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {(
                [
                  {
                    key: 'autoBackgroundScan',
                    title: isBg ? 'Тихо фоново авто-сканиране' : 'Silent Background Auto-Scan',
                    desc: isBg
                      ? 'Автоматично проверява свързаните папки за нови снимки при връщане към прозореца.'
                      : 'Automatically checks linked folders for newly added photos when the window regains focus or while idle, populating Untagged silently.',
                  },
                  {
                    key: 'enableGifAnimations',
                    title: isBg ? 'Анимирани GIF икони и баджове' : 'Animated GIF Icons & Badges',
                    desc: isBg
                      ? 'Пуска циклични GIF анимации в прозорци и известия. Изключи за спокойни статични икони.'
                      : 'Play looping GIF animations (bottom-left Vault badge, modals & toasts). Turn OFF for calm static icons.',
                  },
                  {
                    key: 'enableAnimations',
                    title: isBg ? 'Анимации при действия върху снимки' : 'Card Action Feedback Animations',
                    desc: isBg
                      ? 'Показва кратък бадж/пулс при етикиране, любими или отхвърляне на снимка.'
                      : 'Show a brief badge/pulse on photos when you tag, rate, or reject them.',
                  },
                  {
                    key: 'enableUiSounds',
                    title: isBg ? 'Фини звуци при действие' : 'Subtle Tactile UI Sounds',
                    desc: isBg
                      ? 'Възпроизвежда тих звук при добавяне в Любими, Кошче или Колекция.'
                      : 'Play a soft studio tick when favoriting, rejecting, or adding photos to a collection.',
                  },
                  {
                    key: 'showFilterBar',
                    title: isBg ? 'Покажи лентата за филтри' : 'Show Visual Filter Bar',
                    desc: isBg
                      ? 'Изключи за по-голяма площ за снимките (може да се превключва по всяко време).'
                      : 'Turn off for Compact Mini Mode with a larger photo canvas (toggle anytime from the Filters button).',
                  },
                  {
                    key: 'autoAdvance',
                    title: isBg ? 'Авто-преминаване след оценка/флаг' : 'Auto-Advance After Flagging or Rating',
                    desc: isBg
                      ? 'Автоматично преминава към следващата снимка след натискане на X или F.'
                      : 'Automatically jump to the next photo after pressing X or F.',
                  },
                  {
                    key: 'groupByEvent',
                    title: isBg ? 'Групирай снимките по дата / събитие' : 'Group Photos by Date / Event',
                    desc: isBg
                      ? 'Показва снимките в дневни групи с бутони за бърз избор и етикиране.'
                      : 'Display photos in daily groups with 1-click Select Group and Tag Group buttons.',
                  },
                  {
                    key: 'showFilmstripInGrid',
                    title: isBg ? 'Покажи филмовата лента в решетката' : 'Show Filmstrip in Grid View',
                    desc: isBg
                      ? 'Запазва долната лента с миниатюри видима и при разглеждане в решетка.'
                      : 'Keep the bottom thumbnail strip visible even when browsing Grid view.',
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-4 p-3 rounded-xl bg-cv-bg border border-cv-border hover:border-cv-muted/60 transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-cv-text">{item.title}</div>
                    <div className="text-[11px] text-cv-muted mt-0.5">{item.desc}</div>
                  </div>
                  <div className="pt-0.5">
                    <CvSwitch
                      checked={settings[item.key]}
                      onChange={(checked) => update(item.key, checked)}
                      ariaLabel={item.title}
                    />
                  </div>
                </div>
              ))}

              <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2">
                <div className="flex justify-between">
                  <span className="font-semibold">
                    {isBg ? 'Размер на миниатюрите по подразбиране' : 'Default Grid Thumbnail Scale'}
                  </span>
                  <span className="font-mono text-cv-accent">{settings.thumbSize}px</span>
                </div>
                <input
                  type="range"
                  min={64}
                  max={320}
                  value={settings.thumbSize}
                  onChange={(e) => update('thumbSize', Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="p-3 rounded-xl bg-cv-bg border border-cv-border space-y-2">
                <div className="flex justify-between">
                  <span className="font-semibold">
                    {isBg ? 'Чувствителност за подобни снимки (pHash)' : 'Similar-Photo Duplicate Sensitivity (pHash)'}
                  </span>
                  <span className="font-mono text-cv-accent">≤ {settings.defaultPhashThreshold}</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={14}
                  value={settings.defaultPhashThreshold}
                  onChange={(e) => update('defaultPhashThreshold', Number(e.target.value))}
                  className="w-full"
                />
                <div className="text-[10px] text-cv-muted">
                  {isBg
                    ? 'По-ниско = по-строги почти еднакви снимки; по-високо = намира повече подобни кадри.'
                    : 'Lower = stricter near-duplicates; higher = finds more similar shots.'}
                </div>
                {ignoredDupCount > 0 && (
                  <div className="pt-2 border-t border-cv-border/60 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-cv-muted">
                      <strong className="text-cv-text">{ignoredDupCount}</strong>{' '}
                      {isBg
                        ? 'игнорирани двойки дубликати, скрити от бъдещи сканирания.'
                        : `dismissed duplicate pair${ignoredDupCount === 1 ? '' : 's'} hidden from future scans.`}
                    </span>
                    <button
                      type="button"
                      disabled={resettingIgnored || Boolean(status?.readOnly)}
                      onClick={() => {
                        setResettingIgnored(true);
                        void cvClient
                          .resetIgnoredDuplicatePairs()
                          .then(() => setIgnoredDupCount(0))
                          .finally(() => setResettingIgnored(false));
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px] font-semibold text-cv-text disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {resettingIgnored
                        ? isBg
                          ? 'Нулиране…'
                          : 'Resetting…'
                        : isBg
                          ? 'Нулирай игнорираните'
                          : 'Reset Ignored'}
                    </button>
                  </div>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-200 leading-relaxed">
                {isBg ? (
                  <>
                    <strong>Оптимизацията е активна:</strong> Ограничен локален сървър, стрийминг кеш за миниатюри, чист SQL анализ и страниране по 500 снимки поддържат минимално натоварване на RAM, GPU и CPU.
                  </>
                ) : (
                  <>
                    <strong>Efficiency Active:</strong> Bounded 6-worker media server, max 2 concurrent image decodes, streaming thumbnail cache, pure-SQL analytics, zero backdrop-blur GPU passes, and 500-item paging keep RAM, GPU &amp; CPU usage minimal on laptops and USB drives.
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {onReplayWalkthrough && (
                  <button
                    onClick={onReplayWalkthrough}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-accent/15 border border-cv-accent/45 text-cv-accent hover:bg-cv-accent/25 text-[11px] font-semibold"
                  >
                    <BookOpen className="w-3.5 h-3.5" />{' '}
                    {isBg ? 'Повтори началния гид' : 'Replay Welcome Walkthrough'}
                  </button>
                )}
                <button
                  onClick={() => update('tourDismissed', false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px]"
                >
                  {isBg ? 'Покажи лентата за бърз старт' : 'Show Quick Start Banner Again'}
                </button>
                <button
                  onClick={() => onChange(DEFAULT_SETTINGS)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> {isBg ? 'Възстанови по подразбиране' : 'Reset to Defaults'}
                </button>
              </div>
            </div>
          )}

          {tab === 'guide' && (
            <VisualGuide
              onOpenSync={
                onOpenSync
                  ? () => {
                      onClose();
                      onOpenSync();
                    }
                  : undefined
              }
            />
          )}

          {tab === 'updates' && (
            <div className="space-y-3.5">
              {/* Installed Version & Online Update Check */}
              <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-cv-text flex items-center gap-2">
                      <span>ChronoVault</span>
                      <span className="px-2 py-0.5 rounded-full bg-cv-accent/15 border border-cv-accent/40 font-mono text-[11px] font-semibold text-cv-accent">
                        v{appVersion ?? '—'}
                      </span>
                    </div>
                    <p className="text-[11px] text-cv-muted mt-0.5">
                      {t('settings.updatesSubtitle')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onCheckForUpdates && (
                      <button
                        type="button"
                        disabled={checkingUpdate || updatingApp}
                        onClick={onCheckForUpdates}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cv-accent text-white font-semibold hover:brightness-110 text-xs disabled:opacity-50 transition"
                      >
                        <RefreshCw className={`w-4 h-4 ${checkingUpdate ? 'animate-spin' : ''}`} />
                        {checkingUpdate ? t('settings.checking') : t('settings.checkUpdates')}
                      </button>
                    )}
                    {isAndroidPlatform() && (
                      <button
                        type="button"
                        onClick={() => {
                          void fetch('https://chronovault.loshkotel.workers.dev/api/release', {
                            cache: 'no-store',
                          })
                            .then((r) => (r.ok ? r.json() : null))
                            .then((data) => {
                              const apkUrl = data?.android?.url || 'https://chronovault.loshkotel.workers.dev/#download';
                              return cvClient.openExternalUrl(apkUrl);
                            })
                            .catch(() =>
                              cvClient.openExternalUrl('https://chronovault.loshkotel.workers.dev/#download'),
                            );
                        }}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-semibold hover:brightness-110 text-xs transition"
                      >
                        <Download className="w-4 h-4" />
                        {t('settings.downloadAndroidApk')}
                      </button>
                    )}
                    {onOpenDownloadPage && (
                      <button
                        type="button"
                        onClick={onOpenDownloadPage}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cv-elevated border border-cv-border hover:border-cv-accent text-xs font-medium text-cv-text transition"
                      >
                        <ExternalLink className="w-4 h-4" />
                        {t('settings.openDownloadPage')}
                      </button>
                    )}
                  </div>
                </div>

                {updatingApp && (
                  <div className="p-3 rounded-xl bg-cv-panel border border-cv-accent/40 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-cv-text font-medium">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cv-accent" />
                        {updateProgress?.message || 'Applying update…'}
                      </span>
                      {updateProgress && updateProgress.totalBytes > 0 && (
                        <span className="font-mono text-cv-muted">{updateProgress.percent}%</span>
                      )}
                    </div>
                    <div className="h-1.5 rounded-full bg-cv-elevated overflow-hidden">
                      <div
                        className="h-full bg-cv-accent transition-all duration-200"
                        style={{ width: `${Math.max(10, updateProgress?.percent ?? 20)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Offline / Portable-Drive Manual Update */}
              {!isAndroidPlatform() && (onInstallUpdateFromFile || onInstallUpdateFromFolder) && (
                <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-2.5">
                  <div>
                    <div className="font-semibold text-cv-text">
                      {isBg
                        ? 'Ръчно / Преносимо обновяване (от локален файл)'
                        : 'Manual / Portable-Drive Update (From Local File)'}
                    </div>
                    <p className="text-[11px] text-cv-muted mt-0.5 leading-relaxed">
                      {isBg ? (
                        <>
                          Вече си изтеглил новия <code className="text-cv-text">.zip</code>, <code className="text-cv-text">.exe</code>, <code className="text-cv-text">.AppImage</code> или <code className="text-cv-text">.dmg</code>? Посочи файла и ChronoVault ще се обнови автоматично без загуба на данни.
                        </>
                      ) : (
                        <>
                          Already downloaded the latest release <code className="text-cv-text">.zip</code>, <code className="text-cv-text">.exe</code>, <code className="text-cv-text">.AppImage</code>, or <code className="text-cv-text">.dmg</code>? Point ChronoVault at it to update this copy in place and relaunch automatically.
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onInstallUpdateFromFile && (
                      <button
                        type="button"
                        disabled={updatingApp}
                        onClick={onInstallUpdateFromFile}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-accent/15 border border-cv-accent/45 hover:bg-cv-accent/25 text-[11px] font-semibold text-cv-accent disabled:opacity-50 transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        {isBg ? 'Инсталирай от файл (.zip / .exe)…' : 'Install Update from File (.zip / .exe)…'}
                      </button>
                    )}
                    {onInstallUpdateFromFolder && !mac && (
                      <button
                        type="button"
                        disabled={updatingApp}
                        onClick={onInstallUpdateFromFolder}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px] font-medium text-cv-text disabled:opacity-50 transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-cv-muted" />
                        {isBg ? 'Инсталирай от разархивирана папка…' : 'Install from Extracted Folder…'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Automatic 24h Check Toggle */}
              <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-cv-bg border border-cv-border">
                <div>
                  <div className="font-semibold text-cv-text">
                    {isBg ? 'Автоматична проверка за нови версии' : 'Check for New Versions Automatically'}
                  </div>
                  <div className="text-[11px] text-cv-muted mt-0.5">
                    {isBg
                      ? 'Проверява веднъж на 24ч за нови версии без никаква телеметрия или лични данни. Работи тихо офлайн.'
                      : 'Checks once every 24h for new ChronoVault releases with zero telemetry or user data sent. Fails silently offline.'}
                  </div>
                </div>
                <div className="pt-0.5">
                  <CvSwitch
                    checked={settings.checkForUpdates}
                    onChange={(checked) => update('checkForUpdates', checked)}
                    ariaLabel={isBg ? 'Автоматична проверка за нови версии' : 'Check for New Versions Automatically'}
                  />
                </div>
              </div>

              {/* Vault Safety Reassurance */}
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2 text-[11px] text-emerald-200 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  {isBg ? (
                    <>
                      <strong>Нулева загуба на данни:</strong> Обновяването сменя само приложението и никога не докосва папката <code className="text-emerald-100">vault/</code> (всички етикети, любими, колекции и свързани папки остават 100% запазени).
                    </>
                  ) : (
                    <>
                      <strong>Zero data loss:</strong> Updating replaces only the app binary and never touches your <code className="text-emerald-100">vault/</code> folder (saved tags, favorites, collections, linked folders, thumbnails, and custom rules stay 100% intact).
                    </>
                  )}
                </span>
              </div>
            </div>
          )}

          {tab === 'feedback' && (
            <FeedbackChangelogTab appVersion={appVersion ?? '2.10.15'} />
          )}

          {tab === 'vault' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border space-y-1.5 font-mono text-[11px]">
                {appVersion && (
                  <div><span className="text-cv-muted">{isBg ? 'Версия: ' : 'App Version: '}</span><span className="text-cv-accent font-semibold">v{appVersion}</span></div>
                )}
                <div><span className="text-cv-muted">{isBg ? 'Основна папка: ' : 'Vault Root: '}</span>{status?.vaultRoot ?? '—'}</div>
                <div><span className="text-cv-muted">{isBg ? 'Каталог (DB): ' : 'Catalog DB: '}</span>{status?.catalogPath ?? '—'}</div>
                <div><span className="text-cv-muted">{isBg ? 'Преносим режим: ' : 'Portable Mode: '}</span>{status?.portable ? (isBg ? 'Да (независим от буквата на диска)' : 'Yes (drive-letter independent)') : isBg ? 'Локален' : 'Local'}</div>
                <div><span className="text-cv-muted">{isBg ? 'Достъп: ' : 'Access: '}</span>{status?.readOnly ? (isBg ? 'Само за четене' : 'Read-Only') : isBg ? 'Четене / Запис' : 'Read / Write'}</div>
                <div><span className="text-cv-muted">{isBg ? 'Общо файлове: ' : 'Total Media: '}</span>{status?.totalPhotos ?? 0}</div>
                <div><span className="text-cv-muted">{isBg ? 'Свързани папки: ' : 'Linked Folders: '}</span>{status?.linkedFolders?.length ?? 0}</div>
              </div>

              {/* Link-Only Non-Destructive Mode explanation */}
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-start gap-2.5 text-[11px]">
                <Link2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-emerald-300">
                    {isBg ? 'Неразрушителен режим (Само връзки)' : 'Link-Only Non-Destructive Mode'}
                  </div>
                  <p className="text-cv-muted mt-0.5 leading-relaxed">
                    {isBg ? (
                      <>
                        ChronoVault само <strong>свързва, индексира, етикира и подрежда</strong> твоите снимки. Нула файла се копират, местят или трият при премахване на връзка към папка.
                      </>
                    ) : (
                      <>
                        ChronoVault only <strong>links, indexes, tags, marks, browses, and exports</strong> your media. Zero files are ever copied into the app, moved on disk, or deleted when you unlink a folder.
                      </>
                    )}
                  </p>
                  <p className="text-cv-muted mt-1 leading-relaxed">
                    {isBg ? (
                      <>
                        <strong className="text-cv-text">Съвет за USB диск:</strong> Дръж папките със снимки в една обща папка на същия диск с ChronoVault — всичко остава свързано дори при смяна на буквата на диска (<code className="text-cv-text">E:\</code> → <code className="text-cv-text">G:\</code>).
                      </>
                    ) : (
                      <>
                        <strong className="text-cv-text">Portable Drive Tip:</strong> Keep all your photo folders inside one main folder (e.g. <code className="text-cv-text">AllPhotos/</code>) on the same drive as ChronoVault. Linking that single main folder indexes every nested subfolder automatically and stays connected even when Windows changes the drive letter (<code className="text-cv-text">E:\</code> → <code className="text-cv-text">G:\</code>).
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Sync Vault shortcut inside Settings */}
              {onOpenSync && (
                <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/35 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                  <div className="max-w-md">
                    <div className="font-semibold text-sky-400">
                      {isBg ? 'Синхронизиране между каталози (PC ↔ SSD / HDD)' : 'Sync Metadata Between Vaults (PC ↔ SSD / HDD)'}
                    </div>
                    <p className="text-cv-muted mt-0.5 leading-relaxed">
                      {isBg ? (
                        <>
                          Копира твоите <strong>етикети, любими и колекции</strong> между два каталога на ChronoVault чрез SHA-256 хешове, без да копира самите снимки.
                        </>
                      ) : (
                        <>
                          Copies your <strong>tags, favorites, and collections</strong> between two separate ChronoVault catalogs (for example, merging changes made on a laptop with your portable SSD backup). Uses file content hashes (SHA-256) so it never copies or moves photos.
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenSync();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30 font-semibold shrink-0"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" /> {isBg ? 'Отвори Синхронизиране' : 'Open Sync Vault'}
                  </button>
                </div>
              )}

              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-100">
                {isBg ? (
                  <>
                    <strong>Съвет за USB / SSD дискове:</strong> Винаги затваряй ChronoVault преди безопасно изваждане на диска. Приложението не съдържа фото-редактор — оригиналните снимки никога не се променят.
                  </>
                ) : (
                  <>
                    <strong>USB / SSD Drive Tip (SanDisk, LaCie, Samsung):</strong> Always close ChronoVault before safely ejecting the drive so SQLite flushes its journal cleanly. No photo-editing code is included — your originals are never modified.
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'hotkeys' && (() => {
            const currentHotkeys = { ...DEFAULT_HOTKEYS, ...(settings.hotkeys ?? {}) };
            const hasCustom = (Object.keys(DEFAULT_HOTKEYS) as HotkeyActionId[]).some(
              (id) => currentHotkeys[id] !== DEFAULT_HOTKEYS[id],
            );
            return (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-cv-bg border border-cv-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-cv-text flex items-center gap-1.5">
                      <Keyboard className="w-3.5 h-3.5 text-cv-accent" />
                      {isBg ? 'Персонализирани клавишни комбинации' : 'Custom Keyboard Shortcuts'}
                    </div>
                    <p className="text-[11px] text-cv-muted mt-0.5">
                      {isBg ? (
                        <>
                          Натисни клавиш, за да запишеш нова комбинация (напр. <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">F</kbd>, <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">{mac ? '⌘K' : 'Ctrl+K'}</kbd>). Натисни <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">Esc</kbd> за отказ.
                        </>
                      ) : (
                        <>
                          Click any shortcut to record a new key or combo (e.g. <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">F</kbd>, <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">{mac ? '⌘K' : 'Ctrl+K'}</kbd>). Press <kbd className="px-1 py-0.5 rounded bg-cv-elevated border border-cv-border font-mono text-[10px]">Esc</kbd> to cancel.
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!hasCustom}
                    onClick={() => {
                      setRecordingId(null);
                      update('hotkeys', { ...DEFAULT_HOTKEYS });
                      setHotkeyNotice(isBg ? 'Всички клавишни комбинации са нулирани.' : 'All shortcuts reset to defaults.');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cv-elevated border border-cv-border text-[11px] font-semibold text-cv-text hover:bg-cv-border/60 disabled:opacity-45 disabled:pointer-events-none transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {isBg ? 'Нулирай всички' : 'Reset All to Defaults'}
                  </button>
                </div>

                {hotkeyNotice && (
                  <div className="px-3 py-2 rounded-xl bg-cv-accent/10 border border-cv-accent/30 text-[11px] text-cv-text">
                    {hotkeyNotice}
                  </div>
                )}

                {HOTKEY_GROUPS.map((group) => {
                  const items = HOTKEY_META.filter((m) => m.group === group);
                  return (
                    <div key={group} className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-cv-muted px-1">
                        {group}
                      </div>
                      <div className="rounded-xl bg-cv-bg border border-cv-border divide-y divide-cv-border/60 overflow-hidden">
                        {items.map((item) => {
                          const binding = currentHotkeys[item.id];
                          const isDefault = binding === DEFAULT_HOTKEYS[item.id];
                          const isRecording = recordingId === item.id;
                          const parts = formatHotkeyParts(binding, mac);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-cv-elevated/35 transition"
                            >
                              <div className="min-w-0">
                                <div className="text-[12px] font-medium text-cv-text">{item.label}</div>
                                <div className="text-[10.5px] text-cv-muted truncate">{item.desc}</div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {!isDefault && !isRecording && (
                                  <button
                                    type="button"
                                    title={`Reset to default (${formatHotkeyLabel(DEFAULT_HOTKEYS[item.id], mac)})`}
                                    onClick={() => {
                                      const next = { ...currentHotkeys, [item.id]: DEFAULT_HOTKEYS[item.id] };
                                      update('hotkeys', next);
                                      setHotkeyNotice(`Reset ${item.label} to ${formatHotkeyLabel(DEFAULT_HOTKEYS[item.id], mac)}.`);
                                    }}
                                    className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated transition"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHotkeyNotice(null);
                                    setRecordingId(isRecording ? null : item.id);
                                  }}
                                  className={`min-w-[92px] px-2.5 py-1.5 rounded-lg border text-[11px] font-mono font-semibold flex items-center justify-center gap-1 transition ${
                                    isRecording
                                      ? 'bg-cv-accent/15 border-cv-accent text-cv-accent animate-pulse'
                                      : 'bg-cv-elevated border-cv-border text-cv-text hover:border-cv-accent/60'
                                  }`}
                                >
                                  {isRecording ? (
                                    <span>{isBg ? 'Натисни клавиш…' : 'Press key…'}</span>
                                  ) : (
                                    parts.map((p, idx) => (
                                      <span key={`${p}-${idx}`} className="px-1 rounded bg-cv-panel border border-cv-border/80">
                                        {p}
                                      </span>
                                    ))
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-cv-border bg-cv-rail flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cv-accent text-white hover:brightness-110"
          >
            {isBg ? 'Готово' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}
