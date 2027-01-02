import type { CollectionInfo, PhotoFlag, PhotoRecord, TagInfo } from '@chronovault/contracts';
import {
  BarChart3,
  Check,
  Columns2,
  Copy,
  Download,
  FolderMinus,
  Heart,
  Home,
  Images,
  Info,
  Layers,
  Link2,
  Menu,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { hapticSuccess, hapticTap, hapticTick, hapticWarning } from '../utils/haptics';
import { useI18n } from '../utils/i18n';
import { TagInput } from './TagInput';

export type MobileSheetKind = 'tags' | 'collections' | 'more' | null;

interface MobileActionDockProps {
  viewMode: 'home' | 'dashboard' | 'grid' | 'loupe' | 'compare' | 'survey';
  activeNavKind?: string;
  rejectedCount?: number;
  mobileUiMode?: 'simple' | 'full';
  onToggleMobileUiMode?: () => void;
  selectedPhotos: PhotoRecord[];
  allTags: TagInfo[];
  collections: CollectionInfo[];
  activeCollection?: CollectionInfo | null;
  readOnly: boolean;
  activeSheet: MobileSheetKind;
  onChangeSheet: (sheet: MobileSheetKind) => void;
  onGoHome?: () => void;
  onGoGrid: () => void;
  onOpenDedupe?: () => void;
  onOpenTrash?: () => void;
  onOpenSidebar: () => void;
  onOpenLinkFolders: () => void;
  onOpenDashboard: () => void;
  onOpenSettings: () => void;
  onCheckUpdates?: () => void;
  onCurate: (ids: number[], patch: { flag?: PhotoFlag; rating?: number }) => void;
  onAddTag: (ids: number[], tag: string) => void;
  onRemoveTag: (ids: number[], tag: string) => void;
  onAddToCollection: (collectionId: number, ids: number[]) => void;
  onRemoveFromCollection: (collectionId: number, ids: number[]) => void;
  onCreateCollection?: (name: string) => void;
  onCompareSelected?: () => void;
  onExportSelected?: () => void;
  onOpenInspector: () => void;
  onDeleteRejectedSelected?: (items: PhotoRecord[]) => void;
}

export function MobileActionDock({
  viewMode,
  activeNavKind = 'all',
  rejectedCount = 0,
  mobileUiMode = 'simple',
  onToggleMobileUiMode,
  selectedPhotos,
  allTags,
  collections,
  activeCollection,
  readOnly,
  activeSheet,
  onChangeSheet,
  onGoHome,
  onGoGrid,
  onOpenDedupe,
  onOpenTrash,
  onOpenSidebar,
  onOpenLinkFolders,
  onOpenDashboard,
  onOpenSettings,
  onCheckUpdates,
  onCurate,
  onAddTag,
  onRemoveTag,
  onAddToCollection,
  onRemoveFromCollection,
  onCreateCollection,
  onCompareSelected,
  onExportSelected,
  onOpenInspector,
  onDeleteRejectedSelected,
}: MobileActionDockProps) {
  const { lang, setLang, t } = useI18n();
  const [newColName, setNewColName] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetDragYRef = useRef<number | null>(null);

  const sheetHandleTouch = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length === 1) {
        sheetDragYRef.current = e.touches[0].clientY;
        if (sheetRef.current) sheetRef.current.style.transition = 'none';
      }
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (sheetDragYRef.current === null || e.touches.length !== 1) return;
      const dy = Math.max(0, e.touches[0].clientY - sheetDragYRef.current);
      if (sheetRef.current) sheetRef.current.style.transform = `translate3d(0, ${dy}px, 0)`;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const startY = sheetDragYRef.current;
      sheetDragYRef.current = null;
      const dy = startY !== null && e.changedTouches[0] ? e.changedTouches[0].clientY - startY : 0;
      if (dy > 85) {
        hapticTick();
        onChangeSheet(null);
      } else if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
        sheetRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
    },
  };
  const selectedIds = useMemo(() => selectedPhotos.map((p) => p.id), [selectedPhotos]);
  const hasSelection = selectedPhotos.length > 0;
  const allFav = hasSelection && selectedPhotos.every((p) => p.rating > 0);
  const allRejected = hasSelection && selectedPhotos.every((p) => p.flag === 'reject');
  const rejectedItems = useMemo(
    () => selectedPhotos.filter((p) => p.flag === 'reject'),
    [selectedPhotos],
  );

  // Tag membership across selected photos
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of selectedPhotos) {
      for (const t of p.tags) {
        const key = t.toLowerCase();
        m.set(key, (m.get(key) ?? 0) + 1);
      }
    }
    return m;
  }, [selectedPhotos]);

  // Collection membership across selected photos
  const colCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of selectedPhotos) {
      const cids = new Set<number>(p.collectionIds ?? []);
      if (activeCollection) cids.add(activeCollection.id);
      for (const cid of cids) {
        m.set(cid, (m.get(cid) ?? 0) + 1);
      }
    }
    return m;
  }, [selectedPhotos, activeCollection]);

  return (
    <>
      {/* Native-style Bottom Sheet for More Menu (Tools, Mode Switch, Folders, Settings) */}
      {activeSheet === 'more' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 cv-backdrop-fade flex flex-col justify-end"
          onClick={() => onChangeSheet(null)}
        >
          <div
            ref={sheetRef}
            className="w-full max-h-[80vh] bg-cv-panel border-t border-cv-border rounded-t-3xl shadow-2xl flex flex-col overflow-hidden cv-sheet-up cv-pb-safe will-change-transform"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              {...sheetHandleTouch}
              className="pt-2.5 pb-3 px-4 border-b border-cv-border bg-cv-rail shrink-0 touch-none"
            >
              <div className="w-10 h-1 rounded-full bg-cv-border mx-auto mb-2.5" />
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-cv-text">{t('more.title')}</span>
                <button
                  type="button"
                  onClick={() => onChangeSheet(null)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-2.5 overflow-y-auto text-sm">
              {/* Quick EN / BG Language Toggle */}
              <div className="w-full px-4 py-2.5 rounded-2xl bg-cv-bg border border-cv-border flex items-center justify-between gap-3">
                <span className="font-semibold text-cv-text text-xs">{t('more.language')}</span>
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-cv-panel border border-cv-border">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTick();
                      setLang('en');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition ${
                      lang === 'en' ? 'bg-cv-accent text-white' : 'text-cv-muted'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTick();
                      setLang('bg');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition ${
                      lang === 'bg' ? 'bg-cv-accent text-white' : 'text-cv-muted'
                    }`}
                  >
                    BG
                  </button>
                </div>
              </div>

              {onToggleMobileUiMode && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleMobileUiMode();
                    onChangeSheet(null);
                  }}
                  className="w-full min-h-[56px] px-4 py-3 rounded-2xl bg-cv-bg border border-cv-border flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {mobileUiMode === 'simple' ? (
                      <SlidersHorizontal className="w-5 h-5 text-sky-400 shrink-0" />
                    ) : (
                      <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-cv-text">
                        {mobileUiMode === 'simple' ? t('mode.switchToFull') : t('mode.switchToSimple')}
                      </div>
                      <div className="text-[11px] text-cv-muted">
                        {mobileUiMode === 'simple'
                          ? t('mode.switchToFullDesc')
                          : t('mode.switchToSimpleDesc')}
                      </div>
                    </div>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onChangeSheet(null);
                  onOpenLinkFolders();
                }}
                className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-cv-accent/15 border border-cv-accent/40 text-cv-accent font-semibold flex items-center gap-3"
              >
                <Link2 className="w-5 h-5 shrink-0" />
                <span>{t('more.linkFolders')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeSheet(null);
                  onOpenSidebar();
                }}
                className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-cv-bg border border-cv-border text-cv-text font-medium flex items-center gap-3"
              >
                <Menu className="w-5 h-5 text-cv-muted shrink-0" />
                <span>{t('more.foldersTagsCols')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeSheet(null);
                  onOpenDashboard();
                }}
                className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-cv-bg border border-cv-border text-cv-text font-medium flex items-center gap-3"
              >
                <BarChart3 className="w-5 h-5 text-cv-muted shrink-0" />
                <span>{t('more.stats')}</span>
              </button>

              {onCheckUpdates && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeSheet(null);
                    onCheckUpdates();
                  }}
                  className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-cv-bg border border-cv-border text-cv-text font-medium flex items-center gap-3"
                >
                  <RefreshCw className="w-5 h-5 text-sky-400 shrink-0" />
                  <span>{t('more.checkUpdates')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onChangeSheet(null);
                  onOpenSettings();
                }}
                className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-cv-bg border border-cv-border text-cv-text font-medium flex items-center gap-3"
              >
                <Settings className="w-5 h-5 text-cv-muted shrink-0" />
                <span>{t('more.settings')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Native-style Bottom Sheets for Tagging & Moving into Collections */}
      {(activeSheet === 'tags' || activeSheet === 'collections') && hasSelection && (
        <div
          className="fixed inset-0 z-50 bg-black/55 cv-backdrop-fade flex flex-col justify-end"
          onClick={() => onChangeSheet(null)}
        >
          <div
            ref={sheetRef}
            className="w-full max-h-[75vh] bg-cv-panel border-t border-cv-border rounded-t-3xl shadow-2xl flex flex-col overflow-hidden cv-sheet-up cv-pb-safe will-change-transform"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle + header */}
            <div
              {...sheetHandleTouch}
              className="pt-2 pb-2.5 px-4 border-b border-cv-border bg-cv-rail shrink-0 touch-none"
            >
              <div className="w-10 h-1 rounded-full bg-cv-border mx-auto mb-2" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm text-cv-text">
                  {activeSheet === 'tags' ? (
                    <>
                      <Tag className="w-4 h-4 text-cv-accent" />
                      <span>Tag {selectedPhotos.length} Selected</span>
                    </>
                  ) : (
                    <>
                      <Layers className="w-4 h-4 text-sky-400" />
                      <span>Collections ({selectedPhotos.length} Selected)</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSheet(null)}
                  className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
                  aria-label="Close sheet"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
              {activeSheet === 'tags' ? (
                <>
                  <TagInput
                    allTags={allTags}
                    disabled={readOnly}
                    placeholder="Type new or existing tag + Enter…"
                    onSubmit={(tag) => onAddTag(selectedIds, tag)}
                  />
                  {allTags.length === 0 ? (
                    <p className="text-cv-muted text-center py-4">
                      No tags yet. Type a tag name above to create your first tag.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {allTags.map((t) => {
                        const cnt = tagCounts.get(t.name.toLowerCase()) ?? 0;
                        const isAll = cnt === selectedPhotos.length;
                        const isSome = cnt > 0 && !isAll;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              if (isAll) onRemoveTag(selectedIds, t.name);
                              else onAddTag(selectedIds, t.name);
                            }}
                            style={{
                              borderColor: isAll || isSome ? `${t.colorHex}88` : undefined,
                              backgroundColor: isAll ? `${t.colorHex}26` : isSome ? `${t.colorHex}14` : undefined,
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full border text-xs font-medium transition ${
                              isAll
                                ? 'text-cv-text'
                                : isSome
                                  ? 'border-dashed text-cv-text'
                                  : 'bg-cv-bg border-cv-border text-cv-text'
                            }`}
                          >
                            {isAll ? (
                              <Check className="w-3.5 h-3.5 shrink-0" style={{ color: t.colorHex }} />
                            ) : (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: t.colorHex }}
                              />
                            )}
                            <span>{t.name}</span>
                            {isSome && (
                              <span className="text-[10px] font-mono text-cv-muted">
                                {cnt}/{selectedPhotos.length}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {activeCollection && (
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        onRemoveFromCollection(activeCollection.id, selectedIds);
                        onChangeSheet(null);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 font-semibold flex items-center justify-center gap-2"
                    >
                      <FolderMinus className="w-4 h-4" />
                      Remove from &ldquo;{activeCollection.name}&rdquo;
                    </button>
                  )}

                  {collections.length > 0 && (
                    <div className="space-y-1.5">
                      {collections.map((c) => {
                        const cnt = colCounts.get(c.id) ?? 0;
                        const isAll = cnt === selectedPhotos.length;
                        const isSome = cnt > 0 && !isAll;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              if (isAll) onRemoveFromCollection(c.id, selectedIds);
                              else onAddToCollection(c.id, selectedIds);
                            }}
                            className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition ${
                              isAll
                                ? 'bg-sky-500/15 border-sky-500/45 text-cv-text'
                                : 'bg-cv-bg border-cv-border text-cv-text'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Layers className={`w-4 h-4 shrink-0 ${isAll ? 'text-sky-400' : 'text-cv-muted'}`} />
                              <span className="font-medium truncate">{c.name}</span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0">
                              {isAll ? (
                                <span className="text-sky-400 inline-flex items-center gap-1">
                                  <Check className="w-3.5 h-3.5" /> In Collection
                                </span>
                              ) : isSome ? (
                                <span className="text-cv-accent">
                                  Add rest ({cnt}/{selectedPhotos.length})
                                </span>
                              ) : (
                                <span className="text-cv-muted inline-flex items-center gap-0.5">
                                  <Plus className="w-3.5 h-3.5" /> Add
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {onCreateCollection && !readOnly && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newColName.trim();
                        if (!clean) return;
                        onCreateCollection(clean);
                        setNewColName('');
                      }}
                      className="flex items-center gap-2 pt-2 border-t border-cv-border"
                    >
                      <input
                        type="text"
                        value={newColName}
                        onChange={(e) => setNewColName(e.target.value)}
                        placeholder="New collection name…"
                        className="flex-1 px-3 py-2 rounded-xl bg-cv-bg border border-cv-border text-xs text-cv-text focus:outline-none focus:border-cv-accent"
                      />
                      <button
                        type="submit"
                        disabled={!newColName.trim()}
                        className="px-3.5 py-2 rounded-xl bg-cv-accent text-white font-semibold disabled:opacity-45"
                      >
                        Create
                      </button>
                    </form>
                  )}

                  {/* Quick secondary actions in multi-select */}
                  <div className="pt-2 border-t border-cv-border flex flex-wrap gap-2">
                    {selectedPhotos.length >= 2 && onCompareSelected && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeSheet(null);
                          onCompareSelected();
                        }}
                        className="flex-1 py-2 px-3 rounded-xl bg-cv-elevated border border-cv-border text-cv-text font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <Columns2 className="w-3.5 h-3.5 text-sky-400" /> Compare
                      </button>
                    )}
                    {onExportSelected && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeSheet(null);
                          onExportSelected();
                        }}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" /> Export
                      </button>
                    )}
                    {rejectedItems.length > 0 && onDeleteRejectedSelected && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeSheet(null);
                          onDeleteRejectedSelected(rejectedItems);
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete {rejectedItems.length} Rejected from Device
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Dock: Contextual Action Bar when selecting, Material You Bottom Nav otherwise */}
      <nav
        aria-label={hasSelection ? 'Selection actions' : 'Primary navigation'}
        className="min-h-[68px] cv-pb-safe shrink-0 border-t border-cv-border bg-cv-panel/95 backdrop-blur-md px-2 py-1.5 flex items-center justify-around text-[11px] font-medium z-20"
      >
        {hasSelection ? (
          <>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                hapticTap();
                onCurate(selectedIds, { rating: allFav ? 0 : 5 });
              }}
              className={`cv-press flex-1 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-2xl transition ${
                allFav ? 'text-rose-400 bg-rose-500/10' : 'text-cv-text'
              }`}
            >
              <Heart className={`w-5 h-5 ${allFav ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span>{allFav ? t('act.unfav') : t('act.favorite')}</span>
            </button>
            {mobileUiMode === 'full' && (
              <>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    hapticTick();
                    onChangeSheet(activeSheet === 'tags' ? null : 'tags');
                  }}
                  className={`cv-press flex-1 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-2xl transition ${
                    activeSheet === 'tags' ? 'text-cv-accent bg-cv-accent/10' : 'text-cv-text'
                  }`}
                >
                  <Tag className="w-5 h-5" />
                  <span>{t('act.tag')}</span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    hapticTick();
                    onChangeSheet(activeSheet === 'collections' ? null : 'collections');
                  }}
                  className={`cv-press flex-1 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-2xl transition ${
                    activeSheet === 'collections' ? 'text-sky-400 bg-sky-500/10' : 'text-cv-text'
                  }`}
                >
                  <Layers className="w-5 h-5" />
                  <span>{t('act.move')}</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                if (allRejected) hapticSuccess();
                else hapticWarning();
                onCurate(selectedIds, { flag: allRejected ? 'unflagged' : 'reject' });
              }}
              className={`cv-press flex-1 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-2xl transition ${
                allRejected ? 'text-emerald-400 bg-emerald-500/15 font-bold' : 'text-rose-400'
              }`}
            >
              {allRejected ? <RotateCcw className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
              <span>{allRejected ? t('act.restore') : t('act.trash')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTick();
                onOpenInspector();
              }}
              className="cv-press flex-1 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-2xl text-cv-text transition"
            >
              <Info className="w-5 h-5" />
              <span>{t('act.details')}</span>
            </button>
          </>
        ) : (
          <>
            {onGoHome && (
              <button
                type="button"
                onClick={() => {
                  hapticTick();
                  onGoHome();
                }}
                className={`cv-press flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1 transition ${
                  viewMode === 'home' ? 'text-cv-accent font-bold' : 'text-cv-muted'
                }`}
              >
                <span
                  className={`px-3.5 py-1 rounded-full transition-colors ${
                    viewMode === 'home' ? 'bg-cv-accent/15' : ''
                  }`}
                >
                  <Home className="w-5 h-5" />
                </span>
                <span>{t('nav.home')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                hapticTick();
                onGoGrid();
              }}
              className={`cv-press flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1 transition ${
                viewMode === 'grid' && activeNavKind !== 'rejected'
                  ? 'text-cv-accent font-bold'
                  : 'text-cv-muted'
              }`}
            >
              <span
                className={`px-3.5 py-1 rounded-full transition-colors ${
                  viewMode === 'grid' && activeNavKind !== 'rejected' ? 'bg-cv-accent/15' : ''
                }`}
              >
                <Images className="w-5 h-5" />
              </span>
              <span>{t('nav.photos')}</span>
            </button>
            {onOpenDedupe && (
              <button
                type="button"
                onClick={() => {
                  hapticTick();
                  onOpenDedupe();
                }}
                className="cv-press flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1 text-sky-400 font-semibold transition"
              >
                <span className="px-3.5 py-1 rounded-full bg-sky-500/10">
                  <Copy className="w-5 h-5" />
                </span>
                <span>{t('nav.duplicates')}</span>
              </button>
            )}
            {onOpenTrash && (
              <button
                type="button"
                onClick={() => {
                  hapticTick();
                  onOpenTrash();
                }}
                className={`cv-press relative flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1 transition ${
                  viewMode === 'grid' && activeNavKind === 'rejected'
                    ? 'text-rose-400 font-bold'
                    : 'text-cv-muted'
                }`}
              >
                <span
                  className={`relative px-3.5 py-1 rounded-full transition-colors ${
                    viewMode === 'grid' && activeNavKind === 'rejected' ? 'bg-rose-500/15' : ''
                  }`}
                >
                  <Trash2 className="w-5 h-5" />
                  {rejectedCount > 0 && (
                    <span className="absolute -top-0.5 right-0.5 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[9px] font-bold leading-tight">
                      {rejectedCount > 999 ? '999+' : rejectedCount}
                    </span>
                  )}
                </span>
                <span>{t('nav.trash')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                hapticTick();
                onChangeSheet(activeSheet === 'more' ? null : 'more');
              }}
              className={`cv-press flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1 transition ${
                activeSheet === 'more' ? 'text-cv-accent font-bold' : 'text-cv-muted'
              }`}
            >
              <span
                className={`px-4 py-1 rounded-full transition-colors ${
                  activeSheet === 'more' ? 'bg-cv-accent/15' : ''
                }`}
              >
                <Menu className="w-5 h-5" />
              </span>
              <span>{t('nav.more')}</span>
            </button>
          </>
        )}
      </nav>
    </>
  );
}
