import type {
  AutoCategory,
  CollectionInfo,
  FolderNode,
  LinkedFolder,
  SmartView,
  TagInfo,
  VaultStatus,
} from '@chronovault/contracts';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  BarChart3,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  Images,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Monitor,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  TagIcon,
  Trash2,
  Unlink,
  Unplug,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../utils/i18n';
import { renderFolderIcon } from '../utils/curationMeta';
import type { FolderIconKey, SidebarSectionKey } from '../utils/settings';
import { CvLogo } from './ui/StudioControls';

export type NavFilter =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'picked' }
  | { kind: 'rejected' }
  | { kind: 'untagged' }
  | { kind: 'inbox' }
  | { kind: 'quarantine' }
  | { kind: 'category'; category: AutoCategory; label: string }
  | { kind: 'largest' }
  | { kind: 'blurry_dark' }
  | { kind: 'folder'; path: string }
  | { kind: 'collection'; collection: CollectionInfo }
  | { kind: 'smart'; view: SmartView };

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  sidebarWidth?: number;
  onSidebarWidthChange?: (next: number) => void;
  nav: NavFilter;
  onSelectNav: (nav: NavFilter) => void;
  status: VaultStatus | null;
  folders: FolderNode[];
  linkedFolders: LinkedFolder[];
  collections: CollectionInfo[];
  tags: TagInfo[];
  smartViews: SmartView[];
  includeTags: string[];
  excludeTags: string[];
  draggingPhotoIds: number[];
  folderIcons: Record<string, FolderIconKey>;
  hiddenSections: SidebarSectionKey[];
  collapsedSections: SidebarSectionKey[];
  onToggleSectionCollapse: (section: SidebarSectionKey) => void;
  onHideSection: (section: SidebarSectionKey) => void;
  onShowAllSections: () => void;
  onDropPhotosOnTag: (photoIds: number[], tagName: string) => void;
  onDropPhotosOnCollection: (photoIds: number[], collectionId: number, collectionName: string) => void;
  onToggleIncludeTag: (tag: string) => void;
  onToggleExcludeTag: (tag: string) => void;
  onCreateCollection: (name: string) => void;
  onDeleteCollection: (id: number) => void;
  onCreateTag: (name: string) => void;
  onOpenTagManager?: () => void;
  onUnlinkFolder: (linkId: string, label: string) => void;
  onUnlinkSubfolder?: (folderRelPath: string, label: string) => void;
  onEmptyRejected?: () => void;
  onOpenAddPhotos: () => void;
  onOpenDashboard: () => void;
  isDashboardActive: boolean;
  onOpenInExplorer: (relPath?: string) => void;
  onSafeEject?: () => void;
  ejecting?: boolean;
  onDeleteSmartView?: (id: string) => void;
  onTagContextMenu?: (e: React.MouseEvent, tag: TagInfo) => void;
  onFolderContextMenu?: (e: React.MouseEvent, folderPath: string, label: string) => void;
  onCollectionContextMenu?: (e: React.MouseEvent, collection: CollectionInfo) => void;
  onLinkContextMenu?: (e: React.MouseEvent, linkId: string, label: string) => void;
  appVersion?: string;
  onOpenUpdates?: () => void;
  isMobile?: boolean;
  simpleMode?: boolean;
}

function readDraggedIds(e: React.DragEvent, fallback: number[]): number[] {
  if (fallback.length > 0) return fallback;
  try {
    const raw = e.dataTransfer.getData('application/x-chronovault-photos');
    if (raw) {
      const parsed = JSON.parse(raw) as number[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const plain = e.dataTransfer.getData('text/plain');
  if (plain) {
    const ids = plain
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length > 0) return ids;
  }
  return [];
}

const EXPANDED_FOLDERS_KEY = 'chronovault_expanded_folders_v1';

interface FolderTreeNode {
  path: string;
  name: string;
  count: number;
  depth: number;
  isLinkedRoot: boolean;
  linkId?: string;
  absPath?: string;
  relToVault?: string;
  linkedAt?: string;
  available?: boolean;
  children: FolderTreeNode[];
}

function loadExpandedFolders(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_FOLDERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  sidebarWidth = 264,
  onSidebarWidthChange,
  nav,
  onSelectNav,
  status,
  folders,
  linkedFolders,
  collections,
  tags,
  smartViews,
  includeTags,
  excludeTags,
  draggingPhotoIds,
  folderIcons,
  hiddenSections,
  collapsedSections,
  onToggleSectionCollapse,
  onHideSection,
  onShowAllSections,
  onDropPhotosOnTag,
  onDropPhotosOnCollection,
  onToggleIncludeTag,
  onToggleExcludeTag,
  onCreateCollection,
  onDeleteCollection,
  onCreateTag,
  onOpenTagManager,
  onUnlinkFolder,
  onUnlinkSubfolder,
  onEmptyRejected,
  onOpenAddPhotos,
  onOpenDashboard,
  isDashboardActive,
  onOpenInExplorer,
  onSafeEject,
  ejecting,
  onDeleteSmartView,
  onTagContextMenu,
  onFolderContextMenu,
  onCollectionContextMenu,
  onLinkContextMenu,
  appVersion,
  onOpenUpdates,
  isMobile = false,
  simpleMode = false,
}: SidebarProps) {
  const { t } = useI18n();
  const [newColName, setNewColName] = useState('');
  const [addingCol, setAddingCol] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [tagQuery, setTagQuery] = useState('');
  const [tagSort, setTagSort] = useState<'popular' | 'alpha'>('popular');
  const [showAllTags, setShowAllTags] = useState(false);
  const [collapsedTagGroups, setCollapsedTagGroups] = useState<Set<string>>(new Set());
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [folderQuery, setFolderQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => loadExpandedFolders());
  const resizingRef = useRef<{ startX: number; startW: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_FOLDERS_KEY, JSON.stringify(Array.from(expandedFolders)));
    } catch {
      // ignore storage errors
    }
  }, [expandedFolders]);

  // Auto-expand ancestor chain when navigating to a deep folder
  useEffect(() => {
    if (nav.kind !== 'folder' || !nav.path) return;
    const parts = nav.path.split('/').filter(Boolean);
    if (parts.length <= 1) return;
    const ancestors: string[] = [];
    if (nav.path.startsWith('@link/') && parts.length >= 2) {
      let acc = `@link/${parts[1]}`;
      for (let i = 2; i < parts.length; i++) {
        ancestors.push(acc);
        acc = `${acc}/${parts[i]}`;
      }
    } else {
      let acc = parts[0];
      for (let i = 1; i < parts.length; i++) {
        ancestors.push(acc);
        acc = `${acc}/${parts[i]}`;
      }
    }
    if (ancestors.length > 0) {
      setExpandedFolders((prev) => {
        if (ancestors.every((a) => prev.has(a))) return prev;
        const next = new Set(prev);
        for (const a of ancestors) next.add(a);
        return next;
      });
    }
  }, [nav]);

  // Sidebar resize drag handlers
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current || !onSidebarWidthChange) return;
      const dx = e.clientX - resizingRef.current.startX;
      const next = Math.max(220, Math.min(400, Math.round(resizingRef.current.startW + dx)));
      onSidebarWidthChange(next);
    };
    const onUp = () => {
      if (resizingRef.current) {
        resizingRef.current = null;
        document.body.style.cursor = '';
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [onSidebarWidthChange]);

  const { folderRoots, totalFolderNodes } = useMemo(() => {
    const byPath = new Map<string, FolderTreeNode>();
    const roots: FolderTreeNode[] = [];

    for (const lf of linkedFolders) {
      const rootPath = `@link/${lf.id}`;
      const match = folders.find((f) => f.path === rootPath);
      const node: FolderTreeNode = {
        path: rootPath,
        name: lf.label,
        count: match?.count ?? 0,
        depth: 0,
        isLinkedRoot: true,
        linkId: lf.id,
        absPath: lf.absPath,
        relToVault: lf.relToVault,
        linkedAt: lf.linkedAt,
        available: lf.available,
        children: [],
      };
      byPath.set(rootPath, node);
      roots.push(node);
    }

    const sortedFolders = [...folders].sort((a, b) => a.path.localeCompare(b.path));
    for (const f of sortedFolders) {
      if (byPath.has(f.path)) continue;
      if (f.path === '@link') continue;
      const isLinked = f.path.startsWith('@link/');
      const parts = f.path.split('/').filter(Boolean);
      const depth = isLinked ? Math.max(0, parts.length - 2) : f.path === '.' ? 0 : Math.max(0, parts.length - 1);
      const parentPath =
        parts.length > 1
          ? parts.slice(0, -1).join('/')
          : '';
      const node: FolderTreeNode = {
        path: f.path,
        name: f.name,
        count: f.count,
        depth,
        isLinkedRoot: isLinked && depth === 0,
        linkId: isLinked && depth === 0 ? parts[1] : undefined,
        children: [],
      };
      byPath.set(f.path, node);
      const parent = parentPath ? byPath.get(parentPath) : undefined;
      if (parent) {
        node.depth = parent.depth + 1;
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return { folderRoots: roots, totalFolderNodes: byPath.size };
  }, [linkedFolders, folders]);

  const toggleExpandFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const isHidden = (k: SidebarSectionKey) => hiddenSections.includes(k);
  const isCollapsed = (k: SidebarSectionKey) => collapsedSections.includes(k);

  const makeDropHandlers = (key: string, onDropIds: (ids: number[]) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      if (draggingPhotoIds.length > 0 || e.dataTransfer.types.includes('application/x-chronovault-photos')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        if (dropKey !== key) setDropKey(key);
      }
    },
    onDragLeave: () => {
      if (dropKey === key) setDropKey(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropKey(null);
      const ids = readDraggedIds(e, draggingPhotoIds);
      if (ids.length > 0) onDropIds(ids);
    },
  });

  const renderSectionHeader = (
    section: SidebarSectionKey,
    label: string,
    extra?: React.ReactNode,
  ) => {
    const col = isCollapsed(section);
    return (
      <div className="group/hdr px-1.5 mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-cv-muted">
        <button
          type="button"
          onClick={() => onToggleSectionCollapse(section)}
          className="flex items-center gap-1 hover:text-cv-text min-w-0 truncate"
          title={col ? `Expand ${label}` : `Collapse ${label}`}
        >
          {col ? <ChevronRight className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
          <span className="truncate">{label}</span>
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          {extra}
          <button
            type="button"
            onClick={() => onHideSection(section)}
            title={`Hide "${label}" menu (restore in Settings)`}
            className="opacity-0 group-hover/hdr:opacity-100 p-0.5 rounded hover:bg-cv-elevated hover:text-cv-text transition"
          >
            <EyeOff className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  if (collapsed) {
    return (
      <aside className="w-12 shrink-0 bg-cv-rail border-r border-cv-border flex flex-col items-center py-3 gap-2.5">
        <button
          onClick={onToggleCollapse}
          title="Expand sidebar ([)"
          className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenDashboard}
          title="Vault Dashboard (D)"
          className={`p-2 rounded-lg ${isDashboardActive ? 'bg-cv-accent/20 text-cv-accent' : 'text-cv-muted hover:bg-cv-elevated'}`}
        >
          <BarChart3 className="w-4 h-4" />
        </button>
        <button
          onClick={() => onSelectNav({ kind: 'all' })}
          title="All Media"
          className={`p-2 rounded-lg ${!isDashboardActive && nav.kind === 'all' ? 'bg-cv-accent/20 text-cv-accent' : 'text-cv-muted hover:bg-cv-elevated'}`}
        >
          <Images className="w-4 h-4" />
        </button>
        <button
          onClick={() => onSelectNav({ kind: 'favorites' })}
          title="Favorites (F)"
          className={`p-2 rounded-lg ${nav.kind === 'favorites' ? 'cv-nav-active' : 'text-cv-muted hover:bg-cv-elevated'}`}
        >
          <Heart className="w-4 h-4" />
        </button>
        <button
          onClick={() => onSelectNav({ kind: 'untagged' })}
          title="Untagged"
          className={`p-2 rounded-lg ${nav.kind === 'untagged' ? 'bg-cv-accent/20 text-cv-accent' : 'text-cv-muted hover:bg-cv-elevated'}`}
        >
          <TagIcon className="w-4 h-4" />
        </button>
        <button
          onClick={() => onSelectNav({ kind: 'rejected' })}
          title="Rejected (X)"
          className={`p-2 rounded-lg ${nav.kind === 'rejected' ? 'bg-rose-500/20 text-rose-300' : 'text-cv-muted hover:bg-cv-elevated'}`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <div className="mt-auto flex flex-col items-center gap-1">
          {status && onSafeEject && (
            <button
              onClick={onSafeEject}
              disabled={ejecting}
              title="Flush & Safe Eject Drive"
              className="p-2 rounded-lg text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/20 transition disabled:opacity-60"
            >
              {ejecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Unplug className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            onClick={onOpenAddPhotos}
            title="Add Photos / Mount Folder"
            className="p-2 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <HardDrive className="w-4 h-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      style={{ width: `${Math.max(220, Math.min(400, sidebarWidth))}px` }}
      className="shrink-0 bg-cv-rail border-r border-cv-border flex flex-col h-full overflow-hidden relative"
    >
      {onSidebarWidthChange && (
        <div
          onMouseDown={(e) => {
            e.preventDefault();
            resizingRef.current = { startX: e.clientX, startW: sidebarWidth };
            document.body.style.cursor = 'col-resize';
          }}
          title="Drag to resize sidebar"
          className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-cv-accent/40 transition-colors z-20"
        />
      )}
      <div className={`${isMobile ? 'px-4 py-3.5' : 'px-3.5 py-2.5'} shrink-0 flex items-center justify-between border-b border-cv-border`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <CvLogo size={isMobile ? 28 : 24} className="shrink-0" />
          <div className="min-w-0">
            <div className={`${isMobile ? 'text-base' : 'text-[13px]'} font-semibold tracking-tight truncate`}>ChronoVault</div>
            <div className="text-[11px] text-cv-muted truncate">
              {isMobile ? (simpleMode ? 'Simple Photo Organizer' : 'Full Photo Organizer') : 'Index · Tag · Browse · Export'}
            </div>
          </div>
        </div>
        <button
          onClick={onToggleCollapse}
          title="Collapse sidebar ([)"
          className={`${isMobile ? 'min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl' : 'p-1 rounded-md'} text-cv-muted hover:text-cv-text hover:bg-cv-elevated`}
        >
          <ChevronLeft className={isMobile ? 'w-5 h-5' : 'w-4 h-4'} />
        </button>
      </div>

      {draggingPhotoIds.length > 0 && (
        <div className="mx-2.5 mt-2 px-2.5 py-1.5 rounded-lg bg-cv-accent/20 border border-cv-accent/50 text-[10px] text-cv-text font-medium text-center">
          Drop {draggingPhotoIds.length} photo(s) on a Tag or Collection
        </div>
      )}

      <div className={`flex-1 min-h-0 overflow-y-auto px-2.5 py-2.5 space-y-2.5 ${isMobile ? 'text-sm [&_nav>button]:min-h-[46px] [&_nav>button]:rounded-xl [&_nav>button]:px-3' : 'text-xs'}`}>
        {/* Library Culling Views */}
        {!isHidden('library') && (
          <div>
            {renderSectionHeader('library', t('sidebar.library'))}
            {!isCollapsed('library') && (
              <nav className="space-y-1">
                {!simpleMode && (
                  <button
                    onClick={onOpenDashboard}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition ${
                      isDashboardActive ? 'cv-nav-active border-transparent' : 'hover:bg-cv-elevated text-cv-text border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <BarChart3 className={`${isMobile ? 'w-5 h-5' : 'w-3.5 h-3.5'} text-sky-400`} /> {t('sidebar.dashboard')}
                    </span>
                    <span className="text-[11px] font-mono opacity-70">
                      {status?.totalBytes ? `${(status.totalBytes / (1024 * 1024)).toFixed(0)}M` : ''}
                    </span>
                  </button>
                )}
                <button
                  onClick={() => onSelectNav({ kind: 'all' })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition ${
                    !isDashboardActive && nav.kind === 'all' ? 'cv-nav-active border-transparent' : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Images className={isMobile ? 'w-5 h-5' : 'w-3.5 h-3.5'} /> {isMobile ? t('sidebar.allPhotos') : t('sidebar.allMedia')}
                  </span>
                  <span className="text-xs font-mono opacity-75">{status?.totalPhotos ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'favorites' })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition ${
                    nav.kind === 'favorites'
                      ? 'cv-nav-active border-transparent'
                      : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Heart className={`${isMobile ? 'w-5 h-5' : 'w-3.5 h-3.5'} ${nav.kind === 'favorites' || (status?.ratedCount ?? 0) > 0 ? 'fill-rose-500 text-rose-500' : 'text-rose-400'}`} /> {t('sidebar.favorites')}
                  </span>
                  <span className="text-xs font-mono opacity-75">{status?.ratedCount ?? 0}</span>
                </button>
                {!simpleMode && (
                  <button
                    onClick={() => onSelectNav({ kind: 'untagged' })}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition ${
                      nav.kind === 'untagged' ? 'cv-nav-active border-transparent' : 'hover:bg-cv-elevated text-cv-text border-transparent'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <TagIcon className={isMobile ? 'w-5 h-5' : 'w-3.5 h-3.5'} /> {t('sidebar.untagged')}
                  </span>
                  <span className="text-xs font-mono opacity-75">{status?.untaggedCount ?? 0}</span>
                </button>
                )}
                <div
                  onClick={() => onSelectNav({ kind: 'rejected' })}
                  className={`group w-full flex items-center justify-between ${isMobile ? 'min-h-[46px] px-3 rounded-xl' : 'px-2.5 py-1.5 rounded-lg'} border transition cursor-pointer ${
                    nav.kind === 'rejected'
                      ? 'cv-nav-active border-transparent'
                      : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0 truncate">
                    <Trash2 className={`${isMobile ? 'w-5 h-5' : 'w-3.5 h-3.5'} text-rose-400 shrink-0`} />
                    <span className="truncate">{isMobile ? t('sidebar.trashRejected') : t('sidebar.rejected')}</span>
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {(status?.rejectedCount ?? 0) > 0 && onEmptyRejected && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEmptyRejected();
                        }}
                        title="Permanently delete all rejected files from device"
                        className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white text-[9px] font-semibold transition"
                      >
                        Empty
                      </button>
                    )}
                    <span className="text-[11px] font-mono opacity-75">{status?.rejectedCount ?? 0}</span>
                  </span>
                </div>
              </nav>
            )}
          </div>
        )}

        {/* Auto-Sorted Smart Buckets */}
        {!isHidden('buckets') && (
          <div>
            {renderSectionHeader('buckets', t('sidebar.autoSorted'))}
            {!isCollapsed('buckets') && (
              <nav className="space-y-0.5">
                <button
                  onClick={() => onSelectNav({ kind: 'category', category: 'photo', label: t('sidebar.cameraPhotos') })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition ${
                    nav.kind === 'category' && nav.category === 'photo'
                      ? 'bg-cv-accent/20 text-cv-accent font-medium'
                      : 'hover:bg-cv-elevated text-cv-text'
                  }`}
                >
                  <span className="flex items-center gap-2"><Camera className="w-3.5 h-3.5 text-sky-300" /> {t('sidebar.cameraPhotos')}</span>
                  <span className="text-[11px] opacity-75">{status?.buckets?.photos ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'category', category: 'video', label: t('sidebar.videos') })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition ${
                    nav.kind === 'category' && nav.category === 'video'
                      ? 'bg-cv-accent/20 text-cv-accent font-medium'
                      : 'hover:bg-cv-elevated text-cv-text'
                  }`}
                >
                  <span className="flex items-center gap-2"><Film className="w-3.5 h-3.5 text-cyan-400" /> {t('sidebar.videos')}</span>
                  <span className="text-[11px] opacity-75">{status?.buckets?.videos ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'largest' })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition border ${
                    nav.kind === 'largest'
                      ? 'bg-cv-accent/20 text-cv-accent font-semibold border-cv-accent/40'
                      : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <ArrowDownWideNarrow className="w-3.5 h-3.5 text-amber-400" /> {t('sidebar.largestFiles')}
                  </span>
                  <span className="text-[10px] font-mono opacity-75">{t('largest.filterAll')}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'category', category: 'screenshot', label: t('sidebar.screenshots') })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition ${
                    nav.kind === 'category' && nav.category === 'screenshot'
                      ? 'bg-cv-accent/20 text-cv-accent font-medium'
                      : 'hover:bg-cv-elevated text-cv-text'
                  }`}
                >
                  <span className="flex items-center gap-2"><Monitor className="w-3.5 h-3.5 text-indigo-300" /> {t('sidebar.screenshots')}</span>
                  <span className="text-[11px] opacity-75">{status?.buckets?.screenshots ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'category', category: 'messaging', label: t('sidebar.whatsappChat') })}
                  title="WhatsApp, Telegram, Viber & Messenger images"
                  className={`w-full flex items-center justify-between px-2.5 py-1 rounded-lg transition border ${
                    nav.kind === 'category' && nav.category === 'messaging'
                      ? 'bg-cv-accent/20 text-cv-accent font-semibold border-cv-accent/40'
                      : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2"><MessageSquare className="w-3.5 h-3.5 text-purple-300" /> {t('sidebar.whatsappChat')}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-cv-elevated text-[10px] font-mono opacity-85">{status?.buckets?.messaging ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'category', category: 'document', label: t('sidebar.documentsScans') })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition ${
                    nav.kind === 'category' && nav.category === 'document'
                      ? 'bg-cv-accent/20 text-cv-accent font-medium'
                      : 'hover:bg-cv-elevated text-cv-text'
                  }`}
                >
                  <span className="flex items-center gap-2"><FileText className="w-3.5 h-3.5 text-amber-300" /> {t('sidebar.documentsScans')}</span>
                  <span className="text-[11px] opacity-75">{status?.buckets?.documents ?? 0}</span>
                </button>
                <button
                  onClick={() => onSelectNav({ kind: 'blurry_dark' })}
                  className={`w-full flex items-center justify-between px-2.5 py-1 rounded-lg transition border ${
                    nav.kind === 'blurry_dark'
                      ? 'bg-rose-500/20 text-rose-200 font-semibold border-rose-500/40'
                      : 'hover:bg-cv-elevated text-cv-text border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2"><AlertTriangle className="w-3.5 h-3.5 text-rose-400" /> {t('sidebar.blurryDark')}</span>
                  <span className="text-[11px] opacity-75">{status?.buckets?.blurryOrDark ?? 0}</span>
                </button>
              </nav>
            )}
          </div>
        )}

        {/* Unified Collapsible Linked Folders Tree */}
        {!isHidden('linked') && (() => {
          const q = folderQuery.trim().toLowerCase();
          const filterTree = (nodes: FolderTreeNode[]): FolderTreeNode[] => {
            if (!q) return nodes;
            const out: FolderTreeNode[] = [];
            for (const n of nodes) {
              const filteredChildren = filterTree(n.children);
              if (n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q) || filteredChildren.length > 0) {
                out.push({ ...n, children: filteredChildren });
              }
            }
            return out;
          };
          const visibleRoots = filterTree(folderRoots);

          const renderNode = (node: FolderTreeNode): React.ReactNode => {
            const hasChildren = node.children.length > 0;
            const isExpanded = Boolean(q) || expandedFolders.has(node.path);
            const active = nav.kind === 'folder' && nav.path === node.path;
            const iconKey = folderIcons[node.path];
            const canUnlink =
              (node.isLinkedRoot && Boolean(node.linkId)) ||
              (node.path.startsWith('@link/') && Boolean(onUnlinkSubfolder));
            const confirming = canUnlink && confirmUnlinkId === node.path;
            const clampedDepth = Math.min(node.depth, 5);
            const tooltip = node.absPath
              ? `${node.absPath}${node.linkedAt ? `\nLinked: ${new Date(node.linkedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : ''}${node.relToVault ? `\nPortable path: ${node.relToVault}` : ''}${node.available === false ? ' (offline / disconnected)' : ''}`
              : node.path;

            return (
              <div key={node.path} className="space-y-0.5">
                <div
                  onClick={() => onSelectNav({ kind: 'folder', path: node.path })}
                  onContextMenu={(e) => {
                    if (node.isLinkedRoot && node.linkId && onLinkContextMenu) {
                      e.preventDefault();
                      onLinkContextMenu(e, node.linkId, node.name);
                    } else if (onFolderContextMenu) {
                      e.preventDefault();
                      onFolderContextMenu(e, node.path, node.name);
                    }
                  }}
                  title={tooltip}
                  style={{ paddingLeft: `${4 + clampedDepth * 11}px` }}
                  className={`group flex items-center justify-between pr-1.5 py-1 rounded-lg cursor-pointer transition relative ${
                    active ? 'bg-cv-accent/20 text-cv-accent font-medium' : 'hover:bg-cv-elevated text-cv-text'
                  }`}
                >
                  {clampedDepth > 0 && (
                    <span
                      style={{ left: `${clampedDepth * 11 - 2}px` }}
                      className="absolute top-0 bottom-0 w-px bg-cv-border/70 pointer-events-none"
                    />
                  )}
                  <span className="flex items-center gap-1 min-w-0 truncate">
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpandFolder(node.path);
                        }}
                        className="p-0.5 rounded hover:bg-cv-bg text-cv-muted hover:text-cv-text shrink-0"
                        title={isExpanded ? 'Collapse folder' : 'Expand subfolders'}
                      >
                        {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}
                    {node.isLinkedRoot && !iconKey ? (
                      <Link2 className={`w-3.5 h-3.5 shrink-0 ${node.available === false ? 'text-amber-400' : 'text-sky-300'}`} />
                    ) : (
                      renderFolderIcon(iconKey, 'w-3.5 h-3.5 shrink-0')
                    )}
                    <span className="truncate">{node.name}</span>
                    {node.available === false && (
                      <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px] font-semibold shrink-0">
                        Offline
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-0.5 shrink-0">
                    <span className="text-[10px] font-mono opacity-60 mr-0.5">{node.count}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInExplorer(node.path);
                      }}
                      title="Open in File Explorer"
                      className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-cv-accent"
                    >
                      <FolderOpen className="w-3 h-3" />
                    </button>
                    {canUnlink && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmUnlinkId(confirming ? null : node.path);
                        }}
                        title={
                          node.isLinkedRoot
                            ? 'Unlink folder (never deletes files)'
                            : 'Unlink this subfolder from index (never deletes files)'
                        }
                        className="opacity-65 group-hover:opacity-100 p-0.5 hover:text-rose-400 transition"
                      >
                        <Unlink className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                </div>
                {confirming && (
                  <div className="mx-1 px-2 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/35 flex items-center justify-between gap-1 text-[10px]">
                    <span className="text-rose-200 truncate">Unlink &ldquo;{node.name}&rdquo;?</span>
                    <span className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmUnlinkId(null);
                          if (node.isLinkedRoot && node.linkId) {
                            onUnlinkFolder(node.linkId, node.name);
                          } else if (onUnlinkSubfolder) {
                            onUnlinkSubfolder(node.path, node.name);
                          }
                        }}
                        className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-semibold hover:brightness-110"
                      >
                        Confirm
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmUnlinkId(null);
                        }}
                        className="px-1.5 py-0.5 rounded bg-cv-elevated text-cv-muted hover:text-cv-text"
                      >
                        Cancel
                      </button>
                    </span>
                  </div>
                )}
                {hasChildren && isExpanded && (
                  <div className="space-y-0.5">{node.children.map(renderNode)}</div>
                )}
              </div>
            );
          };

          return (
            <div>
              {renderSectionHeader(
                'linked',
                'Linked Folders',
                <div className="flex items-center gap-0.5">
                  {expandedFolders.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedFolders(new Set())}
                      title="Collapse all subfolders"
                      className="px-1 py-0.5 rounded text-[9px] font-medium hover:bg-cv-elevated hover:text-cv-text"
                    >
                      Fold
                    </button>
                  )}
                  <button
                    onClick={onOpenAddPhotos}
                    title="Link or manage folders"
                    className="p-0.5 rounded hover:bg-cv-elevated hover:text-cv-text"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>,
              )}
              {!isCollapsed('linked') && (
                <div className="space-y-1">
                  {totalFolderNodes > 8 && (
                    <div className="relative px-0.5">
                      <Search className="w-3 h-3 text-cv-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={folderQuery}
                        onChange={(e) => setFolderQuery(e.target.value)}
                        placeholder="Filter folders..."
                        className="w-full pl-6 pr-6 py-1 rounded-lg bg-cv-bg border border-cv-border text-[11px] focus:outline-none focus:border-cv-accent"
                      />
                      {folderQuery && (
                        <button
                          type="button"
                          onClick={() => setFolderQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-cv-muted hover:text-cv-text"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="max-h-[42vh] overflow-y-auto space-y-0.5 pr-0.5">
                    {folderRoots.length === 0 ? (
                      <button
                        onClick={onOpenAddPhotos}
                        className="w-full py-2 px-2.5 rounded-lg border border-dashed border-sky-500/40 bg-sky-500/5 hover:bg-sky-500/15 text-sky-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Link a Folder...</span>
                      </button>
                    ) : visibleRoots.length === 0 ? (
                      <div className="px-2 py-1.5 text-cv-muted italic text-[11px]">
                        No folders match &ldquo;{folderQuery}&rdquo;
                      </div>
                    ) : (
                      visibleRoots.map(renderNode)
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Collections (Drop target!) */}
        {!isHidden('collections') && (
          <div>
            {renderSectionHeader(
              'collections',
              'Collections',
              <button
                onClick={() => setAddingCol((v) => !v)}
                title="Create collection (virtual album)"
                className="p-0.5 rounded hover:bg-cv-elevated hover:text-cv-text"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>,
            )}
            {!isCollapsed('collections') && (
              <>
                {addingCol && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newColName.trim()) {
                        onCreateCollection(newColName.trim());
                        setNewColName('');
                        setAddingCol(false);
                      }
                    }}
                    className="px-1.5 mb-1.5 flex gap-1"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={newColName}
                      onChange={(e) => setNewColName(e.target.value)}
                      placeholder="Album name..."
                      className="flex-1 min-w-0 bg-cv-bg border border-cv-border rounded px-2 py-1 text-[11px] focus:outline-none focus:border-cv-accent"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 rounded bg-cv-accent text-white text-[10px] font-semibold"
                    >
                      Add
                    </button>
                  </form>
                )}
                <div className="space-y-0.5">
                  {collections.length === 0 ? (
                    <div className="px-2 py-1 text-cv-muted italic">Group photos without moving</div>
                  ) : (
                    collections.map((c) => {
                      const active = nav.kind === 'collection' && nav.collection.id === c.id;
                      const dKey = `col:${c.id}`;
                      const isOver = dropKey === dKey;
                      return (
                        <div
                          key={c.id}
                          {...makeDropHandlers(dKey, (ids) => onDropPhotosOnCollection(ids, c.id, c.name))}
                          className={`group flex items-center justify-between px-2 py-1.5 rounded-lg transition cursor-pointer border ${
                            isOver
                              ? 'bg-sky-500/25 border-sky-400 ring-1 ring-sky-400 text-sky-200 font-semibold'
                              : active
                                ? 'bg-cv-accent/20 text-cv-accent font-medium border-transparent'
                                : 'hover:bg-cv-elevated text-cv-text border-transparent'
                          }`}
                          onClick={() => onSelectNav({ kind: 'collection', collection: c })}
                          onContextMenu={(e) => {
                            if (onCollectionContextMenu) {
                              e.preventDefault();
                              onCollectionContextMenu(e, c);
                            }
                          }}
                        >
                          <span className="flex items-center gap-2 min-w-0 truncate">
                            <Layers className="w-3.5 h-3.5 shrink-0 text-sky-300" />
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] opacity-65">{c.count}</span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteCollection(c.id);
                              }}
                              title="Delete collection (keeps photos)"
                              className="opacity-0 group-hover:opacity-100 hover:text-rose-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Tags & Labels (Drop target + Rename/Merge/Delete via Right-Click!) */}
        {!isHidden('tags') && (
          <div>
            {renderSectionHeader(
              'tags',
              tags.length > 0 ? `Tags (${tags.length})` : 'Tags',
              <div className="flex items-center gap-0.5">
                {onOpenTagManager && tags.length > 0 && (
                  <button
                    onClick={onOpenTagManager}
                    title="Manage tags (search, clean up unused, rename, or merge)"
                    className="p-0.5 rounded hover:bg-cv-elevated hover:text-cv-text"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={() => setAddingTag((v) => !v)}
                  title="Create a new custom tag (use Group/Tag for folders)"
                  className="p-0.5 rounded hover:bg-cv-elevated hover:text-cv-text"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>,
            )}
            {!isCollapsed('tags') && (
              <>
                {addingTag && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newTagName.trim()) {
                        onCreateTag(newTagName.trim());
                        setNewTagName('');
                        setAddingTag(false);
                      }
                    }}
                    className="px-1.5 mb-1.5 flex gap-1"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Tag or Group/Tag..."
                      className="flex-1 min-w-0 bg-cv-bg border border-cv-border rounded px-2 py-1 text-[11px] focus:outline-none focus:border-cv-accent"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 rounded bg-cv-accent text-white text-[10px] font-semibold"
                    >
                      Add
                    </button>
                  </form>
                )}

                {tags.length >= 6 && (
                  <div className="px-1.5 mb-1.5 flex items-center gap-1">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-3 h-3 text-cv-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={tagQuery}
                        onChange={(e) => setTagQuery(e.target.value)}
                        placeholder="Filter tags..."
                        className="w-full bg-cv-bg border border-cv-border rounded pl-6 pr-5 py-0.5 text-[11px] focus:outline-none focus:border-cv-accent"
                      />
                      {tagQuery && (
                        <button
                          type="button"
                          onClick={() => setTagQuery('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-cv-muted hover:text-cv-text"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setTagSort((s) => (s === 'popular' ? 'alpha' : 'popular'))}
                      title={tagSort === 'popular' ? 'Sorted by Most Used — click for A–Z' : 'Sorted A–Z — click for Most Used'}
                      className="px-1.5 py-0.5 rounded bg-cv-bg border border-cv-border hover:border-cv-accent text-[9px] font-semibold text-cv-muted hover:text-cv-text shrink-0"
                    >
                      {tagSort === 'popular' ? 'Top' : 'A–Z'}
                    </button>
                  </div>
                )}

                {(() => {
                  const q = tagQuery.trim().toLowerCase();
                  const filtered = [...tags]
                    .filter((t) => !q || t.name.toLowerCase().includes(q))
                    .sort((a, b) => {
                      const aSel = includeTags.includes(a.name) || excludeTags.includes(a.name) ? 0 : 1;
                      const bSel = includeTags.includes(b.name) || excludeTags.includes(b.name) ? 0 : 1;
                      if (aSel !== bSel) return aSel - bSel;
                      if (tagSort === 'popular') return b.count - a.count || a.name.localeCompare(b.name);
                      return a.name.localeCompare(b.name);
                    });

                  if (tags.length === 0) {
                    return <div className="px-2 py-1 text-cv-muted italic">No tags yet</div>;
                  }
                  if (filtered.length === 0) {
                    return <div className="px-2 py-1 text-cv-muted italic text-[11px]">No matching tags</div>;
                  }

                  const renderTagRow = (t: TagInfo, displayLabel?: string, indent = false) => {
                    const inc = includeTags.includes(t.name);
                    const exc = excludeTags.includes(t.name);
                    const dKey = `tag:${t.id}`;
                    const isOver = dropKey === dKey;
                    return (
                      <button
                        key={t.id}
                        onClick={(e) =>
                          e.altKey ? onToggleExcludeTag(t.name) : onToggleIncludeTag(t.name)
                        }
                        onContextMenu={(e) => {
                          if (onTagContextMenu) {
                            e.preventDefault();
                            onTagContextMenu(e, t);
                          }
                        }}
                        {...makeDropHandlers(dKey, (ids) => onDropPhotosOnTag(ids, t.name))}
                        title={`${t.name} (${t.count}) · Click to filter, Alt+Click to exclude, right-click to rename/merge/delete`}
                        className={`w-full flex items-center justify-between ${indent ? 'pl-5 pr-2' : 'px-2'} py-1 rounded-lg transition border ${
                          isOver
                            ? 'bg-cv-accent/30 border-cv-accent ring-1 ring-cv-accent text-cv-accent font-semibold'
                            : inc
                              ? 'bg-cv-accent/20 text-cv-accent font-semibold border-cv-accent/50'
                              : exc
                                ? 'bg-rose-500/20 text-rose-200 border-rose-500/45 line-through'
                                : 'hover:bg-cv-elevated text-cv-text border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0 truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: t.colorHex }}
                          />
                          <span className="truncate">{displayLabel ?? t.name}</span>
                        </span>
                        <span className="text-[10px] opacity-65 font-mono">{t.count}</span>
                      </button>
                    );
                  };

                  // Lightweight "/" hierarchy grouping (e.g. People/Mom, Places/Greece)
                  const grouped = new Map<string, TagInfo[]>();
                  const flat: TagInfo[] = [];
                  for (const t of filtered) {
                    const slashIdx = t.name.indexOf('/');
                    if (slashIdx > 0 && slashIdx < t.name.length - 1) {
                      const prefix = t.name.slice(0, slashIdx).trim();
                      const arr = grouped.get(prefix);
                      if (arr) arr.push(t);
                      else grouped.set(prefix, [t]);
                    } else {
                      flat.push(t);
                    }
                  }

                  const CAP = 12;
                  const isCapped = !q && !showAllTags && grouped.size === 0 && flat.length > CAP;
                  const visibleFlat = isCapped ? flat.slice(0, CAP) : flat;

                  return (
                    <div className="space-y-0.5">
                      <div className={showAllTags || q || grouped.size > 0 ? 'max-h-64 overflow-y-auto space-y-0.5 pr-0.5' : 'space-y-0.5'}>
                        {Array.from(grouped.entries()).map(([groupName, items]) => {
                          const collapsedGrp = !q && collapsedTagGroups.has(groupName);
                          const totalCnt = items.reduce((a, b) => a + b.count, 0);
                          return (
                            <div key={groupName} className="space-y-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedTagGroups((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(groupName)) next.delete(groupName);
                                    else next.add(groupName);
                                    return next;
                                  })
                                }
                                className="w-full flex items-center justify-between px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider text-cv-muted hover:text-cv-text hover:bg-cv-elevated/60"
                              >
                                <span className="flex items-center gap-1 truncate">
                                  {collapsedGrp ? <ChevronRight className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
                                  <span className="truncate">{groupName}</span>
                                </span>
                                <span className="font-mono text-[9px] opacity-70">{items.length} · {totalCnt}</span>
                              </button>
                              {!collapsedGrp &&
                                items.map((t) =>
                                  renderTagRow(t, t.name.slice(t.name.indexOf('/') + 1), true),
                                )}
                            </div>
                          );
                        })}
                        {visibleFlat.map((t) => renderTagRow(t))}
                      </div>
                      {!q && grouped.size === 0 && flat.length > CAP && (
                        <button
                          type="button"
                          onClick={() => setShowAllTags((v) => !v)}
                          className="w-full px-2 py-1 text-left text-[10px] font-medium text-cv-accent hover:underline"
                        >
                          {showAllTags ? 'Show fewer tags' : `Show all ${flat.length} tags (+${flat.length - CAP} more)`}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {/* Smart Views */}
        {!isHidden('smart_views') && (
          <div>
            {renderSectionHeader('smart_views', 'Smart Views')}
            {!isCollapsed('smart_views') && (
              <div className="space-y-0.5">
                {smartViews.map((sv) => {
                  const active = nav.kind === 'smart' && nav.view.id === sv.id;
                  return (
                    <div
                      key={sv.id}
                      onClick={() => onSelectNav({ kind: 'smart', view: sv })}
                      title={sv.query}
                      className={`group w-full flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border text-left transition cursor-pointer ${
                        active ? 'cv-nav-active border-transparent' : 'hover:bg-cv-elevated text-cv-text border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                        <span className="truncate">{sv.name}</span>
                      </span>
                      {onDeleteSmartView && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSmartView(sv.id);
                          }}
                          title="Remove Smart View"
                          className="opacity-45 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-500/20 hover:text-rose-400 shrink-0 transition"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {hiddenSections.length > 0 && (
          <button
            onClick={onShowAllSections}
            className="w-full py-1.5 px-2 rounded-lg border border-dashed border-cv-border text-[10px] text-cv-muted hover:text-cv-accent hover:border-cv-accent flex items-center justify-center gap-1.5 transition"
          >
            <Eye className="w-3 h-3" />
            Show {hiddenSections.length} hidden menu(s)
          </button>
        )}
      </div>

      {/* Portable Index Mount + Safe Eject + Open in Explorer (Desktop) OR Clean Android Footer (Mobile) */}
      <div className="shrink-0 p-2.5 border-t border-cv-border bg-cv-panel/70 flex flex-col gap-2">
        {isMobile ? (
          <button
            type="button"
            onClick={onOpenAddPhotos}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl bg-cv-accent text-white text-sm font-semibold shadow-sm"
          >
            <FolderPlus className="w-5 h-5" />
            <span>{t('sidebar.addPhoneFolders')}</span>
          </button>
        ) : (
          <>
            {status && onSafeEject && (
              <button
                onClick={onSafeEject}
                disabled={ejecting}
                title="Flush all database journals, close open handles & safely eject your portable drive"
                className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30 text-[11px] font-semibold transition disabled:opacity-60"
              >
                {ejecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Unplug className="w-3.5 h-3.5" />
                )}
                <span>{ejecting ? 'Flushing & Ejecting…' : 'Flush & Safe Eject'}</span>
              </button>
            )}
            <div className="flex items-center gap-1.5">
              <button
                onClick={onOpenAddPhotos}
                className="flex-1 min-w-0 flex items-center gap-2 p-2 rounded-lg border border-cv-border hover:border-cv-accent/60 hover:bg-cv-elevated transition text-left"
              >
                <div className="w-8 h-8 rounded-md shrink-0 border border-emerald-500/40 bg-emerald-500/15 flex items-center justify-center text-emerald-400">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-xs font-medium">
                    <span className="truncate">Active Vault</span>
                    {status?.portable && (
                      <span className="text-[8px] px-1 rounded bg-emerald-500/20 text-emerald-400">
                        USB
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-cv-muted truncate">
                    {status?.vaultRoot ?? 'Not mounted'}
                  </div>
                </div>
              </button>
              <button
                onClick={() => onOpenInExplorer('.')}
                title="Open vault folder in File Explorer"
                className="p-2.5 rounded-lg border border-cv-border hover:border-cv-accent hover:bg-cv-elevated text-cv-muted hover:text-cv-accent transition shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
        {appVersion && (
          <div className={`flex items-center justify-between px-1.5 pt-0.5 ${isMobile ? 'text-xs' : 'text-[10px]'} text-cv-muted`}>
            <span className="font-mono">ChronoVault v{appVersion}</span>
            {onOpenUpdates && (
              <button
                type="button"
                onClick={onOpenUpdates}
                className={`hover:text-cv-accent transition ${isMobile ? 'min-h-[36px] px-2 font-semibold text-cv-accent' : ''}`}
                title="Check for updates or install from a local file"
              >
                {t('sidebar.updates')}
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
