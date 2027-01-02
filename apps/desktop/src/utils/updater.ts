import { getVersion } from '@tauri-apps/api/app';
import { isTauriRuntime } from '../api/client';
import { isAndroidPlatform, isMacPlatform } from './hotkeys';

export const APP_FALLBACK_VERSION = '2.11.1';
const UPDATE_ENDPOINT = 'https://chronovault.loshkotel.workers.dev/api/release';
const LAST_CHECK_KEY = 'chronovault_last_update_check_v1';
const LAST_SEEN_VERSION_KEY = 'chronovault_last_seen_version_v1';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface UpdateProgressPayload {
  phase: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

/**
 * Checks whether the running version is newer than the last version seen on this device.
 * Updates the stored version and returns the previous version if an upgrade just happened.
 */
export function detectJustUpdatedFrom(currentVersion: string): string | null {
  try {
    const prev = localStorage.getItem(LAST_SEEN_VERSION_KEY);
    localStorage.setItem(LAST_SEEN_VERSION_KEY, currentVersion);
    if (prev && prev !== currentVersion && isNewerVersion(currentVersion, prev)) {
      return prev;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export type ReleasePlatformKey = 'windows' | 'macos' | 'linux' | 'android';

interface ReleaseAssetInfo {
  url: string;
  sizeBytes?: number;
  fileName?: string;
  sha256?: string;
}

interface ReleaseApiPayload {
  available?: boolean;
  version?: string;
  released?: string;
  notes?: string;
  releaseUrl?: string;
  windows?: ReleaseAssetInfo | null;
  macos?: ReleaseAssetInfo | null;
  linux?: ReleaseAssetInfo | null;
  android?: ReleaseAssetInfo | null;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  released: string;
  notes: string[];
  platformKey: ReleasePlatformKey;
  platformLabel: string;
  downloadUrl: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  releaseUrl: string;
}

export function detectReleasePlatform(): { key: ReleasePlatformKey; label: string } {
  if (isAndroidPlatform()) return { key: 'android', label: 'Android (.apk)' };
  if (isMacPlatform()) return { key: 'macos', label: 'macOS (.dmg)' };
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return { key: 'linux', label: 'Linux (.AppImage)' };
  return { key: 'windows', label: 'Windows (.zip)' };
}

export function parseSemver(v: string): [number, number, number] {
  const clean = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const [la, lb, lc] = parseSemver(latest);
  const [ca, cb, cc] = parseSemver(current);
  if (la !== ca) return la > ca;
  if (lb !== cb) return lb > cb;
  return lc > cc;
}

export function parseReleaseBullets(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- ') || l.startsWith('* '))
    .map((l) =>
      l
        .replace(/^[-*]\s+/, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim(),
    )
    .filter(Boolean);
  if (lines.length > 0) return lines.slice(0, 8);
  return raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 5);
}

export async function getCurrentAppVersion(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const v = await getVersion();
      if (v) return v;
    } catch {
      // fall through
    }
  }
  return APP_FALLBACK_VERSION;
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
  staleAfterMs?: number;
}): Promise<UpdateCheckResult | null> {
  const force = Boolean(options?.force);
  const maxAgeMs = options?.staleAfterMs ?? CHECK_INTERVAL_MS;
  if (!force) {
    try {
      const last = Number(localStorage.getItem(LAST_CHECK_KEY) || '0');
      if (Number.isFinite(last) && Date.now() - last < maxAgeMs) {
        return null;
      }
    } catch {
      // ignore storage errors
    }
  }

  const currentVersion = await getCurrentAppVersion();
  const { key: platformKey, label: platformLabel } = detectReleasePlatform();

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(UPDATE_ENDPOINT, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ReleaseApiPayload;
    try {
      localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    if (!data?.available || !data.version) return null;

    const latestVersion = data.version.trim().replace(/^v/i, '');
    const asset = data[platformKey] ?? null;
    const fallbackUrl =
      data.releaseUrl || `https://github.com/loshsliven/ChronoVault/releases/tag/v${latestVersion}`;

    return {
      hasUpdate: isNewerVersion(latestVersion, currentVersion),
      currentVersion,
      latestVersion,
      released: data.released || '',
      notes: parseReleaseBullets(data.notes || ''),
      platformKey,
      platformLabel,
      downloadUrl: asset?.url || fallbackUrl,
      fileName: asset?.fileName || `ChronoVault v${latestVersion}`,
      sizeBytes: asset?.sizeBytes || 0,
      sha256: asset?.sha256 || '',
      releaseUrl: fallbackUrl,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
