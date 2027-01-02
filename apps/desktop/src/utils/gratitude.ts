import { parseSemver } from './updater';

const LIFETIME_KEY = 'chronovault_lifetime_freed_v1';
const CELEBRATION_LAST_SHOWN_KEY = 'chronovault_space_celebration_last_v1';
const CELEBRATION_DISABLED_KEY = 'chronovault_space_celebration_disabled_v1';
const UPDATE_BANNER_DISMISS_KEY = 'chronovault_update_banner_dismiss_v1';

const CELEBRATION_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const UPDATE_BANNER_COOLDOWN_MS = 10 * 24 * 60 * 60 * 1000; // 10 days
const MIN_CELEBRATE_BYTES = 100 * 1024 * 1024; // 100 MB
const MIN_CELEBRATE_COUNT = 25;

export const COFFEE_REDIRECT_BASE = 'https://chronovault.loshkotel.workers.dev/go/coffee';
export const FEEDBACK_API_ENDPOINT = 'https://chronovault.loshkotel.workers.dev/api/request';
export const FEEDBACK_WEB_URL = 'https://chronovault.loshkotel.workers.dev/#feedback';

export interface LifetimeFreedStats {
  bytes: number;
  count: number;
}

export function getLifetimeFreedStats(): LifetimeFreedStats {
  try {
    const raw = localStorage.getItem(LIFETIME_KEY);
    if (!raw) return { bytes: 0, count: 0 };
    const parsed = JSON.parse(raw) as Partial<LifetimeFreedStats>;
    return {
      bytes: typeof parsed.bytes === 'number' && parsed.bytes > 0 ? parsed.bytes : 0,
      count: typeof parsed.count === 'number' && parsed.count > 0 ? parsed.count : 0,
    };
  } catch {
    return { bytes: 0, count: 0 };
  }
}

export function recordSpaceFreed(freedBytes: number, deletedCount: number): {
  shouldCelebrate: boolean;
  lifetime: LifetimeFreedStats;
} {
  const prev = getLifetimeFreedStats();
  const next: LifetimeFreedStats = {
    bytes: prev.bytes + Math.max(0, freedBytes),
    count: prev.count + Math.max(0, deletedCount),
  };
  try {
    localStorage.setItem(LIFETIME_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }

  let shouldCelebrate = false;
  if (freedBytes >= MIN_CELEBRATE_BYTES || deletedCount >= MIN_CELEBRATE_COUNT) {
    try {
      const disabled = localStorage.getItem(CELEBRATION_DISABLED_KEY) === '1';
      const lastShown = parseInt(localStorage.getItem(CELEBRATION_LAST_SHOWN_KEY) || '0', 10);
      const now = Date.now();
      if (!disabled && (!Number.isFinite(lastShown) || now - lastShown >= CELEBRATION_COOLDOWN_MS)) {
        shouldCelebrate = true;
      }
    } catch {
      shouldCelebrate = false;
    }
  }
  return { shouldCelebrate, lifetime: next };
}

export function markSpaceCelebrationShown(): void {
  try {
    localStorage.setItem(CELEBRATION_LAST_SHOWN_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function disableSpaceCelebrationForever(): void {
  try {
    localStorage.setItem(CELEBRATION_DISABLED_KEY, '1');
  } catch {
    // ignore
  }
}

export type UpdateNoticeTier = 'patch' | 'notable';

export function classifyUpdateTier(currentVersion: string, latestVersion: string): UpdateNoticeTier {
  const [ca, cb] = parseSemver(currentVersion);
  const [la, lb] = parseSemver(latestVersion);
  if (la > ca || lb > cb) return 'notable';
  return 'patch';
}

export function isUpdateBannerInCooldown(latestVersion: string): boolean {
  try {
    const raw = localStorage.getItem(UPDATE_BANNER_DISMISS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: string; at?: number };
    if (parsed.version === latestVersion) return true;
    if (typeof parsed.at === 'number' && Date.now() - parsed.at < UPDATE_BANNER_COOLDOWN_MS) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function dismissUpdateBanner(latestVersion: string): void {
  try {
    localStorage.setItem(
      UPDATE_BANNER_DISMISS_KEY,
      JSON.stringify({ version: latestVersion, at: Date.now() }),
    );
  } catch {
    // ignore
  }
}

export interface ChangelogRelease {
  version: string;
  date: string;
  badgeEn?: string;
  badgeBg?: string;
  itemsEn: string[];
  itemsBg: string[];
}

export const APP_CHANGELOG: ChangelogRelease[] = [
  {
    version: '2.11.1',
    date: '2027-01-02',
    badgeEn: 'Latest',
    badgeBg: 'Текуща',
    itemsEn: [
      'Silent Clean WAL Recovery: Removed the false-positive "Previous WAL journal was present and verified cleanly" banner after normal app updates.',
      'Cross-Platform Auto-Updater Upgrade: Added SHA-256 integrity verification on Windows, macOS, Linux, and Android, live Android in-app APK download progress, unknown-apps permission prompt, old APK cleanup, and 6h foreground resume checks.',
    ],
    itemsBg: [
      'Тихо възстановяване на WAL: Премахнато е излишното предупреждение за WAL журнал след нормално обновяване на приложението.',
      'Подобрено автоматично обновяване за всички устройства: SHA-256 проверка за Windows, macOS, Linux и Android, лента за напредъка в Android, подкана за разрешение, изчистване на стари APK файлове и проверка при връщане в приложението.',
    ],
  },
  {
    version: '2.11.0',
    date: '2027-01-02',
    itemsEn: [
      'Largest Files & Videos Bucket (Desktop + Android): Sort active media largest-first with 1-tap All, Videos, ≥ 10 MB, ≥ 50 MB, and Photos filters + safe Move to Trash.',
      'Android 1-Tap Action Home: Launch straight into Duplicates, Largest Files, Quick Clean, and Browse with live reclaimable space.',
      'Quick Month Swipe Clean: Review any month 1-by-1 with swipe gestures (left = Trash, right = Keep, up = Favorite), Undo, and completion summary.',
      'Light Android UX Polish: Smooth thumbnail fade-ins, file-size badges, and 100% EN + BG localization.',
    ],
    itemsBg: [
      'Най-големи файлове и видеа (Десктоп + Android): Подреждане по размер с бързи филтри Всички, Видеа, ≥ 10 MB, ≥ 50 MB и Снимки + безопасно преместване в Кошчето.',
      'Начален екран с 1 докосване за Android: Директен достъп до Дубликати, Най-големи файлове, Бързо чистене и Разглеждане.',
      'Бързо чистене по месец: Преглеждайте снимките 1-по-1 с плъзгане (наляво = Кошче, надясно = Запази, нагоре = Любими) и Отмяна.',
      'Лек UX финес за Android: Плавно появяване на миниатюри, етикети с размер и 100% EN + BG превод.',
    ],
  },
  {
    version: '2.10.15',
    date: '2027-01-01',
    itemsEn: [
      'Completed 100% Bulgarian (BG) translation across every section in Settings (Preferences, Updates, Vault Info, and Keyboard Shortcuts).',
      'Simplified themes to 1 crisp Light theme (Gallery Paper) and 1 calibrated Dark theme (Obsidian Darkroom), automatically migrating legacy dark presets.',
    ],
    itemsBg: [
      'Пълен 100% превод на български език във всички секции на Настройки (Предпочитания, Обновления, Информация за каталога и Клавишни комбинации).',
      'Опростени теми до 1 светла тема (Gallery Paper) и 1 тъмна тема (Obsidian Darkroom) с автоматична миграция.',
    ],
  },
  {
    version: '2.10.14',
    date: '2027-01-01',
    itemsEn: [
      'Added In-App Changelog & Interactive Feedback Hub: Request a Change or Report a Bug (with screenshots) straight from Settings.',
      'Added Post-Cleanup "Space Freed" Celebration Card & Lifetime Space Saved counter after emptying Trash.',
      'Added Tiered, Non-Intrusive Update Notices: silent badge for small patches, slim dismissible banner for notable releases.',
      'Added warm About & Voluntary Support section (100% free forever, zero ads, zero background telemetry).',
    ],
    itemsBg: [
      'Добавени История на промените и Обратна връзка в приложението: предложи промяна или докладвай проблем (със скрийншоти) директно от Настройки.',
      'Добавена карта „Освободено място“ и общ брояч на спестените гигабайти след изпразване на Кошчето.',
      'Тихи известия за обновления: ненатрапчив индикатор за малки поправки и тънка лента за големи версии.',
      'Добавена секция „За приложението и Подкрепа“ (100% безплатно завинаги, без реклами и проследяване).',
    ],
  },
  {
    version: '2.10.13',
    date: '2027-01-01',
    itemsEn: [
      'Verified 100% Bulgarian (BG) localization across every desktop and Android screen, modal, and filter.',
      'Added native Android DownloadManager APK updater for smooth in-place updates without losing tags.',
    ],
    itemsBg: [
      'Проверено 100% покритие на българския превод във всеки екран, прозорец и филтър за десктоп и Android.',
      'Вградено обновяване на Android APK без загуба на подредбата и етикетите.',
    ],
  },
  {
    version: '2.10.10',
    date: '2026-12-31',
    itemsEn: [
      'Android Native UX Overhaul: 48px touch targets, Simple vs. Full mode switcher, dedicated Duplicates & Trash bottom tabs, and Guided 1-by-1 duplicate review.',
      'Stable content-derived cluster IDs + photo-ID keep overrides so kept photos can never be accidentally rejected.',
    ],
    itemsBg: [
      'Изцяло обновен Android интерфейс: удобни бутони, Опростен/Пълен режим, отделни табове Дубликати и Кошче и преглед 1-по-1.',
      'Стабилно запомняне на избраните снимки за запазване и възстановяване от Кошчето без загуба на позицията.',
    ],
  },
  {
    version: '2.10.4 – 2.10.7',
    date: 'Dec 2026',
    itemsEn: [
      'Built-in 1-click Self-Updater (Windows/macOS/Linux) + offline Install Update from File.',
      'Always-visible Original Location bar in Inspector and clean top-of-grid scroll reset.',
    ],
    itemsBg: [
      'Вградено обновяване с 1 клик (Windows/macOS/Linux) и офлайн обновяване от файл.',
      'Постоянна лента с оригиналния път на файла в Инспектора и чисто превъртане при смяна на папка.',
    ],
  },
  {
    version: '2.9.0 – 2.10.0',
    date: 'Dec 2026',
    itemsEn: [
      'Customizable Keyboard Shortcuts, separate Exact Duplicates vs. Similar Shots tabs, and scalable Sidebar Tags.',
      'Android Foreground Service for reliable background folder scanning and thumbnail generation.',
    ],
    itemsBg: [
      'Персонализирани клавишни комбинации, отделни табове за Точни дубликати и Подобни снимки и подобрени етикети.',
      'Фонова услуга за Android за стабилно сканиране на големи папки.',
    ],
  },
];
