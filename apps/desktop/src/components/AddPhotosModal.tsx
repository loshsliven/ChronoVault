import type { FolderNode, LinkedFolder, ProgressPayload } from '@chronovault/contracts';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  Link2,
  Loader2,
  ShieldCheck,
  Unlink,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { cvClient, isTauriRuntime } from '../api/client';
import { isAndroidPlatform } from '../utils/hotkeys';
import { ASSETS } from '../assets/assetMap';
import { GifAsset } from './GifAsset';
import { LiveProgressBar } from './LiveProgressBar';

interface AddPhotosModalProps {
  open: boolean;
  currentVaultRoot: string;
  initialDroppedPaths: string[];
  recentFolders: string[];
  linkedFolders: LinkedFolder[];
  folders: FolderNode[];
  importing: boolean;
  cancelling?: boolean;
  progress?: ProgressPayload | null;
  onCancelOperation?: () => void;
  onLinkFolders: (folderPaths: string[]) => void;
  onUnlinkFolder: (linkId: string, label: string) => void;
  onRestoreSubfolder?: (linkId: string, subPath: string) => void;
  onOpenInExplorer: (relPath: string) => void;
  onOpenVault: (folderPath: string) => void;
  onClose: () => void;
}

export function AddPhotosModal({
  open,
  currentVaultRoot,
  initialDroppedPaths,
  recentFolders,
  linkedFolders,
  folders,
  importing,
  cancelling,
  progress,
  onCancelOperation,
  onLinkFolders,
  onUnlinkFolder,
  onRestoreSubfolder,
  onOpenInExplorer,
  onOpenVault,
  onClose,
}: AddPhotosModalProps) {
  const [selectedPaths, setSelectedPaths] = useState<string[]>(initialDroppedPaths);
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [androidRoots, setAndroidRoots] = useState<
    Array<{ label: string; path: string; exists: boolean; writable: boolean }>
  >([]);
  const [customPathInput, setCustomPathInput] = useState('');
  const isAndroid = isAndroidPlatform();

  useEffect(() => {
    if (open) {
      setSelectedPaths(initialDroppedPaths);
      setConfirmUnlinkId(null);
      if (isAndroid) {
        void cvClient.getAndroidStorageRoots().then(setAndroidRoots);
      }
    }
  }, [open, initialDroppedPaths, isAndroid]);

  if (!open) return null;

  const pickMultipleFolders = async () => {
    if (isTauriRuntime()) {
      const picked = await openDialog({
        directory: true,
        multiple: true,
        title: 'Select Folder(s) to Link & Index',
      });
      if (Array.isArray(picked)) setSelectedPaths(picked);
      else if (typeof picked === 'string') setSelectedPaths([picked]);
    } else {
      setSelectedPaths(['E:\\AllPhotos', 'D:\\Pictures\\Family_2025']);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={() => {
        if (!importing) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GifAsset
              src={ASSETS.driveMount}
              alt=""
              className="w-10 h-10 rounded-lg object-cover border border-cv-border"
            />
            <div>
              <h2 className="text-sm font-semibold">Link &amp; Manage Folders</h2>
              <p className="text-[11px] text-cv-muted">
                Index folders in place without copying or moving any files into the app.
              </p>
            </div>
          </div>
          {!importing && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
          {importing && (
            <div className="p-3.5 rounded-xl bg-cv-accent/10 border border-cv-accent/40 shadow-sm">
              <LiveProgressBar
                progress={progress}
                fallbackPhase="Linking & indexing folder(s)..."
                fallbackDetail="ChronoVault reads photos in place using multiple CPU cores — zero files are copied or moved."
                onCancel={onCancelOperation}
                cancelling={cancelling}
              />
            </div>
          )}

          {/* Section 1: Link New Folder(s) */}
          <div className="p-4 rounded-xl bg-cv-bg border border-sky-500/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-sky-500/15 text-sky-300 shrink-0">
                  <Link2 className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-cv-text">1. Link Folder(s) to Index</div>
                  <div className="text-[10px] font-semibold text-emerald-400">
                    Instant · 0 extra disk space · Originals untouched
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={() => void pickMultipleFolders()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent disabled:opacity-50"
              >
                <FolderPlus className="w-3.5 h-3.5 text-cv-accent" /> Pick Folder(s)
              </button>
            </div>

            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-cv-panel/80 border border-cv-border text-[11px] text-cv-muted leading-snug">
              <Info className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
              <span>
                <strong className="text-cv-text">Tip:</strong> On a portable drive, linking one main folder automatically indexes all nested subfolders and stays connected even if the drive letter changes.
              </span>
            </div>

            {isAndroid && (
              <div className="space-y-2 p-2.5 rounded-lg bg-cv-panel border border-cv-border">
                <div className="text-[11px] font-semibold text-cv-text">
                  Android Storage Folders (tap to select)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {androidRoots.map((root) => {
                    const active = selectedPaths.includes(root.path);
                    return (
                      <button
                        key={root.path}
                        type="button"
                        disabled={importing}
                        onClick={() =>
                          setSelectedPaths((prev) =>
                            prev.includes(root.path)
                              ? prev.filter((p) => p !== root.path)
                              : [...prev, root.path],
                          )
                        }
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                          active
                            ? 'bg-cv-accent text-white border-cv-accent'
                            : 'bg-cv-bg text-cv-text border-cv-border hover:border-cv-accent'
                        }`}
                      >
                        {root.label}
                        {!root.exists ? ' (create)' : ''}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={customPathInput}
                    onChange={(e) => setCustomPathInput(e.target.value)}
                    placeholder="/storage/emulated/0/MyPhotos"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-cv-bg border border-cv-border text-[11px] font-mono text-cv-text focus:outline-none focus:border-cv-accent"
                  />
                  <button
                    type="button"
                    disabled={!customPathInput.trim() || importing}
                    onClick={() => {
                      const trimmed = customPathInput.trim();
                      if (trimmed) {
                        setSelectedPaths((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
                        setCustomPathInput('');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px] font-semibold disabled:opacity-50"
                  >
                    Add Path
                  </button>
                </div>
              </div>
            )}

            {selectedPaths.length === 0 ? (
              <div className="text-[11px] text-cv-muted italic px-0.5">
                No folder selected yet — click <strong>Pick Folder(s)</strong> or drag &amp; drop folder(s) onto the window.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {selectedPaths.map((p) => (
                  <span
                    key={p}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cv-panel border border-cv-border font-mono text-[10px]"
                    title={p}
                  >
                    <Link2 className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="max-w-[260px] truncate">{p.split(/[\\/]/).filter(Boolean).pop() || p}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedPaths((prev) => prev.filter((x) => x !== p))}
                      className="text-cv-muted hover:text-rose-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={selectedPaths.length === 0 || importing}
              onClick={() => onLinkFolders(selectedPaths)}
              className="w-full py-2.5 rounded-lg bg-cv-accent text-white font-semibold hover:brightness-110 disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-sm"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              {importing
                ? 'Linking & Indexing…'
                : `Link & Index ${selectedPaths.length || ''} Folder(s)`}
            </button>
          </div>

          {/* Section 2: Currently Linked Folders */}
          <div className="p-4 rounded-xl bg-cv-bg border border-cv-border space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-cv-text">
                2. Currently Linked Folders ({linkedFolders.length})
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                <ShieldCheck className="w-3 h-3" /> Original files are never deleted on unlink
              </span>
            </div>

            {linkedFolders.length === 0 ? (
              <div className="text-[11px] text-cv-muted italic py-2">
                No folders are linked yet. Link your main photo folder above to start indexing, tagging, and browsing.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                {linkedFolders.map((lf) => {
                  const prefix = `@link/${lf.id}`;
                  const count = folders.find((f) => f.path === prefix)?.count ?? 0;
                  const confirming = confirmUnlinkId === lf.id;
                  return (
                    <div
                      key={lf.id}
                      className="p-2.5 rounded-lg bg-cv-panel border border-cv-border flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Link2
                            className={`w-3.5 h-3.5 shrink-0 ${lf.available ? 'text-sky-300' : 'text-amber-400'}`}
                          />
                          <span className="font-semibold text-cv-text truncate">{lf.label}</span>
                          <span className="px-1.5 py-0.5 rounded bg-cv-elevated text-[10px] font-mono text-cv-muted">
                            {count} items
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              lf.available
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                            }`}
                          >
                            {lf.available ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-cv-muted truncate mt-0.5" title={lf.absPath}>
                          {lf.absPath}
                          {lf.relToVault ? `  (portable: ${lf.relToVault})` : ''}
                        </div>
                        {lf.linkedAt && (
                          <div className="text-[10px] text-cv-muted mt-0.5">
                            Linked {new Date(lf.linkedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </div>
                        )}
                        {lf.excludedSubfolders && lf.excludedSubfolders.length > 0 && (
                          <div className="mt-1.5 pt-1.5 border-t border-cv-border/60 space-y-1">
                            <div className="text-[10px] text-cv-muted font-medium">
                              Unlinked subfolders ({lf.excludedSubfolders.length}):
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {lf.excludedSubfolders.map((sub) => (
                                <span
                                  key={sub}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cv-bg border border-cv-border text-[10px] font-mono text-cv-muted"
                                >
                                  <span className="max-w-[180px] truncate" title={sub}>{sub}</span>
                                  {onRestoreSubfolder && (
                                    <button
                                      type="button"
                                      disabled={importing}
                                      onClick={() => onRestoreSubfolder(lf.id, sub)}
                                      className="text-sky-400 hover:text-sky-300 font-sans font-semibold ml-0.5 disabled:opacity-40"
                                      title={`Re-link subfolder "${sub}"`}
                                    >
                                      Re-link
                                    </button>
                                  )}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenInExplorer(prefix)}
                          title="Open folder in File Explorer"
                          className="p-1.5 rounded-md bg-cv-bg border border-cv-border hover:border-cv-accent text-cv-muted hover:text-cv-accent"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmUnlinkId(null);
                                onUnlinkFolder(lf.id, lf.label);
                              }}
                              className="px-2 py-1 rounded-md bg-rose-600 text-white text-[10px] font-semibold hover:brightness-110"
                            >
                              Confirm Unlink
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmUnlinkId(null)}
                              className="px-2 py-1 rounded-md bg-cv-elevated border border-cv-border text-[10px] text-cv-muted hover:text-cv-text"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmUnlinkId(lf.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 hover:bg-rose-500/20 text-[10px] font-semibold"
                          >
                            <Unlink className="w-3 h-3" /> Unlink
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[10px] text-cv-muted">
              Unlinking only removes the folder from the app&apos;s index — original files are never deleted.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cv-border">
            <span className="text-[10px] font-mono text-cv-muted truncate max-w-[320px]" title={currentVaultRoot}>
              Index DB: {currentVaultRoot || 'ChronoVault Portable'}
            </span>
            {recentFolders.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-cv-muted uppercase tracking-wider font-semibold mr-1">
                  Switch Index:
                </span>
                {recentFolders.map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => onOpenVault(rf)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cv-panel border border-cv-border hover:border-cv-accent text-[10px] font-mono"
                  >
                    <HardDrive className="w-3 h-3 text-cv-muted" />
                    <span className="max-w-[160px] truncate">{rf}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
