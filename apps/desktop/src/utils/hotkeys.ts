export type HotkeyActionId =
  | 'loupePeek'
  | 'toggleFavorite'
  | 'markRejected'
  | 'clearRejected'
  | 'viewDashboard'
  | 'viewGrid'
  | 'viewLoupe'
  | 'viewCompare'
  | 'viewSurvey'
  | 'toggleSidebar'
  | 'toggleInspector'
  | 'commandPalette'
  | 'actionHistory'
  | 'undo'
  | 'selectAll'
  | 'openSettings'
  | 'shortcutsHud';

export type HotkeyMap = Record<HotkeyActionId, string>;

export type HotkeyGroup = 'Curating & Review' | 'Views & Navigation' | 'Power & History';

export interface HotkeyMeta {
  id: HotkeyActionId;
  group: HotkeyGroup;
  label: string;
  desc: string;
}

export const DEFAULT_HOTKEYS: HotkeyMap = {
  loupePeek: 'Space',
  toggleFavorite: 'F',
  markRejected: 'X',
  clearRejected: 'U',
  viewDashboard: 'D',
  viewGrid: 'G',
  viewLoupe: 'E',
  viewCompare: 'C',
  viewSurvey: 'N',
  toggleSidebar: '[',
  toggleInspector: ']',
  commandPalette: 'Mod+K',
  actionHistory: 'Mod+H',
  undo: 'Mod+Z',
  selectAll: 'Mod+A',
  openSettings: 'Mod+,',
  shortcutsHud: '?',
};

export const HOTKEY_META: HotkeyMeta[] = [
  { id: 'loupePeek', group: 'Curating & Review', label: 'Loupe Peek / Return', desc: 'Full-res Loupe peek / play video' },
  { id: 'toggleFavorite', group: 'Curating & Review', label: 'Toggle Favorite', desc: 'Toggle Favorite (♥)' },
  { id: 'markRejected', group: 'Curating & Review', label: 'Mark Rejected', desc: 'Mark Rejected (for review before delete)' },
  { id: 'clearRejected', group: 'Curating & Review', label: 'Clear Rejected', desc: 'Clear Rejected mark' },
  { id: 'viewDashboard', group: 'Views & Navigation', label: 'Vault Dashboard', desc: 'Vault Dashboard' },
  { id: 'viewGrid', group: 'Views & Navigation', label: 'Grid View', desc: 'Grid View' },
  { id: 'viewLoupe', group: 'Views & Navigation', label: 'Loupe Single View', desc: 'Loupe Single View' },
  { id: 'viewCompare', group: 'Views & Navigation', label: 'Side-by-Side Compare', desc: 'Side-by-Side Compare' },
  { id: 'viewSurvey', group: 'Views & Navigation', label: 'Survey Grid', desc: 'Survey Grid' },
  { id: 'toggleSidebar', group: 'Views & Navigation', label: 'Toggle Sidebar', desc: 'Collapse or expand Left Sidebar' },
  { id: 'toggleInspector', group: 'Views & Navigation', label: 'Toggle Inspector', desc: 'Collapse or expand Right Inspector' },
  { id: 'commandPalette', group: 'Power & History', label: 'Command Palette', desc: 'Command Palette' },
  { id: 'actionHistory', group: 'Power & History', label: 'Action History', desc: 'Action History & Selective Undo' },
  { id: 'undo', group: 'Power & History', label: 'Undo Last Action', desc: 'Undo last tag, mark, or collection action' },
  { id: 'selectAll', group: 'Power & History', label: 'Select Day / All', desc: 'Select Day group (2nd press = All)' },
  { id: 'openSettings', group: 'Power & History', label: 'Settings & Guide', desc: 'Settings & Visual Guide' },
  { id: 'shortcutsHud', group: 'Power & History', label: 'Shortcuts HUD', desc: 'Toggle this Shortcuts HUD' },
];

export const HOTKEY_GROUPS: HotkeyGroup[] = [
  'Curating & Review',
  'Views & Navigation',
  'Power & History',
];

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const plat = (navigator.platform || '').toLowerCase();
  const ua = (navigator.userAgent || '').toLowerCase();
  return plat.includes('mac') || ua.includes('macintosh');
}

export function isAndroidPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  return ua.includes('android');
}

export function isMobilePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  return ua.includes('android') || ua.includes('iphone') || ua.includes('ipad');
}

interface ParsedBinding {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string; // normalized lowercase key, or 'space'
}

export function parseBinding(binding: string): ParsedBinding | null {
  const trimmed = binding.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('+');
  let mod = false;
  let alt = false;
  let shift = false;
  let rawKey = '';

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i < parts.length - 1) {
      const low = p.toLowerCase();
      if (low === 'mod' || low === 'ctrl' || low === 'cmd' || low === 'meta') mod = true;
      else if (low === 'alt' || low === 'option') alt = true;
      else if (low === 'shift') shift = true;
    } else {
      rawKey = p;
    }
  }
  // Handle '+' key itself (e.g. "Mod++")
  if (rawKey === '' && trimmed.endsWith('+')) {
    rawKey = '+';
  }
  if (!rawKey) return null;

  const key = rawKey.toLowerCase() === 'space' ? 'space' : rawKey.toLowerCase();
  return { mod, alt, shift, key };
}

const SHIFTED_PUNCTUATION = new Set(['?', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+', '{', '}', '|', ':', '"', '<', '>', '~']);

export function matchesHotkey(e: KeyboardEvent, binding: string | undefined): boolean {
  if (!binding) return false;
  const parsed = parseBinding(binding);
  if (!parsed) return false;

  const hasMod = e.ctrlKey || e.metaKey;
  if (parsed.mod !== hasMod) return false;
  if (parsed.alt !== e.altKey) return false;

  if (parsed.key === 'space') {
    if (parsed.shift !== e.shiftKey) return false;
    return e.code === 'Space' || e.key === ' ';
  }

  const eventKey = e.key.toLowerCase();
  if (eventKey !== parsed.key) return false;

  // For shifted punctuation like '?' without an explicit Shift+ prefix, allow e.shiftKey
  if (!parsed.shift && SHIFTED_PUNCTUATION.has(parsed.key)) {
    return true;
  }
  return parsed.shift === e.shiftKey;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'CapsLock']);
const RESERVED_KEYS = new Set(['Escape', 'Tab']);

export function eventToBinding(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key) || RESERVED_KEYS.has(e.key)) {
    return null;
  }
  const hasMod = e.ctrlKey || e.metaKey;
  const hasAlt = e.altKey;
  const parts: string[] = [];
  if (hasMod) parts.push('Mod');
  if (hasAlt) parts.push('Alt');

  if (e.code === 'Space' || e.key === ' ') {
    if (e.shiftKey) parts.push('Shift');
    parts.push('Space');
    return parts.join('+');
  }

  // Named navigation / function keys
  if (e.key.length > 1) {
    if (e.shiftKey) parts.push('Shift');
    parts.push(e.key);
    return parts.join('+');
  }

  const isLetter = /^[a-zA-Z]$/.test(e.key);
  if (isLetter) {
    if (e.shiftKey) parts.push('Shift');
    parts.push(e.key.toUpperCase());
    return parts.join('+');
  }

  // Single punctuation / digit: avoid redundant Shift+ for shifted symbols like '?'
  if (e.shiftKey && !SHIFTED_PUNCTUATION.has(e.key)) {
    parts.push('Shift');
  }
  parts.push(e.key);
  return parts.join('+');
}

export function formatHotkeyParts(binding: string, mac = isMacPlatform()): string[] {
  const parsed = parseBinding(binding);
  if (!parsed) return [binding];
  const out: string[] = [];
  if (parsed.mod) out.push(mac ? '⌘' : 'Ctrl');
  if (parsed.alt) out.push(mac ? '⌥' : 'Alt');
  if (parsed.shift) out.push(mac ? '⇧' : 'Shift');
  if (parsed.key === 'space') {
    out.push('Space');
  } else if (parsed.key.length === 1) {
    out.push(parsed.key.toUpperCase());
  } else {
    out.push(parsed.key.charAt(0).toUpperCase() + parsed.key.slice(1));
  }
  return out;
}

export function formatHotkeyLabel(binding: string, mac = isMacPlatform()): string {
  const parts = formatHotkeyParts(binding, mac);
  return mac ? parts.join('') : parts.join('+');
}

export function normalizeHotkeys(raw?: Partial<Record<string, string>>): HotkeyMap {
  const merged: HotkeyMap = { ...DEFAULT_HOTKEYS };
  if (!raw || typeof raw !== 'object') return merged;
  for (const key of Object.keys(DEFAULT_HOTKEYS) as HotkeyActionId[]) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim().length > 0 && parseBinding(val)) {
      merged[key] = val.trim();
    }
  }
  return merged;
}
