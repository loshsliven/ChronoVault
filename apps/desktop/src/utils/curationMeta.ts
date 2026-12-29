import type { ColorLabel, LinkedFolder, PhotoFlag } from '@chronovault/contracts';
import {
  Archive,
  Briefcase,
  Camera,
  FileText,
  Folder,
  Gift,
  Heart,
  Home,
  Mountain,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import { createElement, type ReactNode } from 'react';
import type { ColorLabelNames, FolderIconKey } from './settings';

export const COLOR_LABEL_META: Array<{
  value: Exclude<ColorLabel, 'none'>;
  label: string;
  hex: string;
  ring: string;
  border: string;
  shortcut: string;
}> = [
  { value: 'red', label: 'Red', hex: '#ef4444', ring: 'ring-red-400', border: 'border-red-500/80', shortcut: '6' },
  { value: 'yellow', label: 'Yellow', hex: '#f59e0b', ring: 'ring-amber-400', border: 'border-amber-400/80', shortcut: '7' },
  { value: 'green', label: 'Green', hex: '#22c55e', ring: 'ring-emerald-400', border: 'border-emerald-500/80', shortcut: '8' },
  { value: 'blue', label: 'Blue', hex: '#3b82f6', ring: 'ring-blue-400', border: 'border-blue-500/80', shortcut: '9' },
  { value: 'purple', label: 'Purple', hex: '#a855f7', ring: 'ring-purple-400', border: 'border-purple-500/80', shortcut: '' },
];

export function getColorLabelName(value: ColorLabel, customNames?: ColorLabelNames): string {
  if (value === 'none') return 'None';
  const base = COLOR_LABEL_META.find((c) => c.value === value)?.label ?? value;
  const custom = customNames?.[value]?.trim();
  if (!custom || custom.toLowerCase() === base.toLowerCase()) return base;
  return `${base} · ${custom}`;
}

export const FOLDER_ICON_OPTIONS: Array<{
  key: FolderIconKey;
  label: string;
  colorCls: string;
  icon: typeof Folder;
}> = [
  { key: 'folder', label: 'Folder', colorCls: 'opacity-75', icon: Folder },
  { key: 'heart', label: 'Family', colorCls: 'text-rose-400', icon: Heart },
  { key: 'sun', label: 'Vacation', colorCls: 'text-amber-400', icon: Sun },
  { key: 'camera', label: 'Camera', colorCls: 'text-sky-400', icon: Camera },
  { key: 'briefcase', label: 'Work', colorCls: 'text-indigo-300', icon: Briefcase },
  { key: 'file_text', label: 'Docs', colorCls: 'text-amber-300', icon: FileText },
  { key: 'star', label: 'Favorites', colorCls: 'text-yellow-400', icon: Star },
  { key: 'mountain', label: 'Nature', colorCls: 'text-emerald-400', icon: Mountain },
  { key: 'home', label: 'Home', colorCls: 'text-cyan-300', icon: Home },
  { key: 'users', label: 'Friends', colorCls: 'text-purple-300', icon: Users },
  { key: 'gift', label: 'Events', colorCls: 'text-pink-400', icon: Gift },
  { key: 'archive', label: 'Archive', colorCls: 'text-slate-400', icon: Archive },
];

export function renderFolderIcon(key?: FolderIconKey, className = 'w-3.5 h-3.5 shrink-0'): ReactNode {
  const opt = FOLDER_ICON_OPTIONS.find((o) => o.key === key) ?? FOLDER_ICON_OPTIONS[0];
  return createElement(opt.icon, { className: `${className} ${opt.colorCls}` });
}

export function getColorHex(label: ColorLabel): string | null {
  const found = COLOR_LABEL_META.find((c) => c.value === label);
  return found ? found.hex : null;
}

export function getColorBorderClass(label: ColorLabel): string {
  const found = COLOR_LABEL_META.find((c) => c.value === label);
  return found ? found.border : '';
}

export function flagDisplay(flag: PhotoFlag): { text: string; cls: string } {
  if (flag === 'pick') {
    return { text: 'KEEP', cls: 'bg-emerald-500/90 text-black' };
  }
  if (flag === 'reject') {
    return { text: 'REJECT', cls: 'bg-rose-600/90 text-white' };
  }
  return { text: '', cls: '' };
}

export function formatFolderDisplayPath(relPath: string, linkedFolders: LinkedFolder[]): string {
  if (!relPath.startsWith('@link/')) return relPath;
  const rest = relPath.slice(6);
  const slash = rest.indexOf('/');
  const id = slash >= 0 ? rest.slice(0, slash) : rest;
  const sub = slash >= 0 ? rest.slice(slash + 1) : '';
  const link = linkedFolders.find((l) => l.id === id);
  const label = link?.label || id;
  return sub ? `${label}/${sub}` : label;
}
