import type { VaultSyncReport } from '@chronovault/contracts';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  ArrowLeftRight,
  CheckCircle2,
  Database,
  Fingerprint,
  FolderOpen,
  HardDrive,
  Heart,
  Monitor,
  Pause,
  Play,
  PlayCircle,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { isTauriRuntime } from '../api/client';

interface SyncVaultModalProps {
  open: boolean;
  localVaultRoot: string;
  readOnly: boolean;
  onPreview: (sourcePath: string) => Promise<VaultSyncReport | null>;
  onApply: (sourcePath: string) => Promise<VaultSyncReport | null>;
  onClose: () => void;
}

export function SyncVaultModal({
  open,
  localVaultRoot,
  readOnly,
  onPreview,
  onApply,
  onClose,
}: SyncVaultModalProps) {
  const [sourcePath, setSourcePath] = useState('');
  const [report, setReport] = useState<VaultSyncReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (open) {
      setReport(null);
      setApplied(false);
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const pickVaultFolder = async () => {
    if (!isTauriRuntime()) {
      setSourcePath('C:\\Users\\You\\Desktop\\PCVault');
      setReport(null);
      setApplied(false);
      return;
    }
    const chosen = await openDialog({
      directory: true,
      multiple: false,
      title: 'Choose the OTHER ChronoVault folder (e.g. PC Vault)',
    });
    if (typeof chosen === 'string') {
      setSourcePath(chosen);
      setReport(null);
      setApplied(false);
    }
  };

  const pickCatalogFile = async () => {
    if (!isTauriRuntime()) {
      setSourcePath('C:\\Users\\You\\Desktop\\PCVault\\vault\\catalog.sqlite');
      setReport(null);
      setApplied(false);
      return;
    }
    const chosen = await openDialog({
      directory: false,
      multiple: false,
      title: 'Select catalog.sqlite from the other vault',
      filters: [{ name: 'ChronoVault Catalog', extensions: ['sqlite', 'db'] }],
    });
    if (typeof chosen === 'string') {
      setSourcePath(chosen);
      setReport(null);
      setApplied(false);
    }
  };

  const handlePreview = async () => {
    if (!sourcePath.trim()) return;
    setBusy(true);
    setApplied(false);
    try {
      const res = await onPreview(sourcePath.trim());
      setReport(res);
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!sourcePath.trim()) return;
    setBusy(true);
    try {
      const res = await onApply(sourcePath.trim());
      if (res) {
        setReport(res);
        setApplied(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const hasChanges =
    report &&
    (report.tagsToAdd > 0 ||
      report.ratingsUpdated > 0 ||
      report.flagsUpdated > 0 ||
      report.colorsUpdated > 0 ||
      report.collectionsToAdd > 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Sync Vault Metadata (PC → Drive)</h2>
              <p className="text-[11px] text-cv-muted">
                Pull tags, favorites &amp; collections into this vault by exact file hash match.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Built-in Animated Visual Explainer */}
          <div className={`p-3.5 rounded-2xl bg-cv-bg border border-sky-500/30 space-y-2.5 ${paused ? 'cv-guide-paused' : ''}`}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-sky-300">How Sync Vault Works</span>
              <button
                onClick={() => setPaused((p) => !p)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cv-panel border border-cv-border text-[10px] text-cv-muted hover:text-cv-text"
              >
                {paused ? <Play className="w-2.5 h-2.5 text-emerald-400" /> : <Pause className="w-2.5 h-2.5 text-amber-400" />}
                {paused ? 'Play' : 'Pause'}
              </button>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-2">
              {/* Source Vault Card */}
              <div className="p-2.5 rounded-xl bg-cv-panel border border-cv-border space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cv-text">
                  <Monitor className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="truncate">Other Vault (PC)</span>
                </div>
                <div className="flex flex-wrap gap-1 text-[9px]">
                  <span className="px-1.5 py-0.5 rounded bg-cv-accent/20 text-cv-accent">Greece</span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 inline-flex items-center gap-0.5">
                    <Heart className="w-2 h-2 fill-rose-400 text-rose-400" /> Fav
                  </span>
                </div>
                <div className="text-[9px] font-mono text-cv-muted truncate">catalog.sqlite (read-only)</div>
              </div>

              {/* Animated SHA-256 Bridge */}
              <div className="relative w-24 sm:w-32 h-14 flex flex-col items-center justify-center">
                <div className="w-full h-0.5 bg-gradient-to-r from-sky-500/40 via-emerald-400/80 to-sky-500/40 rounded" />

                {/* Moving metadata packets */}
                <span className="cv-sync-packet absolute top-1/2 px-1.5 py-0.5 rounded-full bg-cv-accent text-white text-[8px] font-bold shadow flex items-center gap-0.5">
                  <Tag className="w-2 h-2" /> Tag
                </span>
                <span
                  className="cv-sync-packet absolute top-1/2 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[8px] font-bold shadow inline-flex items-center gap-0.5"
                  style={{ animationDelay: '1.6s' }}
                >
                  <Heart className="w-2 h-2 fill-white text-white" /> Fav
                </span>

                {/* Central Fingerprint Hub */}
                <div className="relative -mt-4 w-9 h-9 rounded-full bg-cv-panel border border-emerald-400/70 flex items-center justify-center shadow">
                  <span className="cv-sync-ring absolute inset-0 rounded-full border border-emerald-400/50" />
                  <Fingerprint className="w-4 h-4 text-emerald-300" />
                </div>
                <span className="text-[8px] font-mono text-emerald-300 mt-0.5">SHA-256 match</span>
              </div>

              {/* Target Vault Card */}
              <div className="p-2.5 rounded-xl bg-cv-panel border border-emerald-500/40 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cv-text">
                  <HardDrive className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate">This Vault (Drive)</span>
                </div>
                <div className="flex flex-wrap gap-1 text-[9px]">
                  <span className="px-1.5 py-0.5 rounded bg-cv-elevated text-cv-text">Archive</span>
                  <span className="px-1.5 py-0.5 rounded bg-cv-accent/25 text-cv-accent font-semibold">+ Greece</span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 inline-flex items-center gap-0.5">
                    <Heart className="w-2 h-2 fill-rose-400 text-rose-400" /> Fav
                  </span>
                </div>
                <div className="text-[9px] text-emerald-300 flex items-center gap-1 font-medium">
                  <ShieldCheck className="w-2.5 h-2.5" /> Image files untouched
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2 text-[10px]">
              <span className="px-2 py-0.5 rounded-full bg-cv-panel border border-cv-border text-cv-muted">
                Matches even if renamed or moved
              </span>
              <span className="px-2 py-0.5 rounded-full bg-cv-panel border border-cv-border text-cv-muted">
                Tags combine (never erased)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                0 bytes changed on actual photos
              </span>
            </div>
          </div>

          {/* Step 1: Choose Source Vault */}
          <div className="space-y-1.5">
            <div className="font-semibold text-cv-text">1. Select the other ChronoVault (source of tags)</div>
            <div className="flex flex-wrap gap-1.5">
              <input
                type="text"
                value={sourcePath}
                onChange={(e) => {
                  setSourcePath(e.target.value);
                  setReport(null);
                  setApplied(false);
                }}
                placeholder="Path to PC vault folder or catalog.sqlite..."
                className="flex-1 min-w-[200px] bg-cv-bg border border-cv-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-cv-accent"
              />
              <button
                onClick={() => void pickVaultFolder()}
                className="px-3 py-2 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Vault Folder
              </button>
              <button
                onClick={() => void pickCatalogFile()}
                className="px-3 py-2 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent flex items-center gap-1.5"
              >
                <Database className="w-3.5 h-3.5" /> catalog.sqlite
              </button>
            </div>
            <div className="text-[10px] font-mono text-cv-muted truncate">
              Target (this vault): {localVaultRoot}
            </div>
          </div>

          {/* Preview Report */}
          {report && (
            <div className={`p-3.5 rounded-xl border space-y-3 ${applied ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-cv-bg border-cv-border'}`}>
              <div className="flex items-center justify-between">
                <div className="font-semibold text-cv-text flex items-center gap-1.5">
                  {applied ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Sync Complete!
                    </>
                  ) : (
                    <span>Sync Preview (Nothing changed yet)</span>
                  )}
                </div>
                <span className="text-[10px] text-cv-muted">
                  {report.matchedPhotos} matched · {report.unmatchedSourcePhotos} only in source
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2 rounded-lg bg-cv-panel border border-cv-border">
                  <div className="text-lg font-bold text-cv-accent">{report.matchedPhotos}</div>
                  <div className="text-[10px] text-cv-muted">Photos Matched</div>
                </div>
                <div className="p-2 rounded-lg bg-cv-panel border border-cv-border">
                  <div className="text-lg font-bold text-sky-300">+{report.tagsToAdd}</div>
                  <div className="text-[10px] text-cv-muted">Tags (Union)</div>
                </div>
                <div className="p-2 rounded-lg bg-cv-panel border border-cv-border">
                  <div className="text-lg font-bold text-amber-300">
                    {report.ratingsUpdated + report.flagsUpdated + report.colorsUpdated}
                  </div>
                  <div className="text-[10px] text-cv-muted">Stars/Flags/Colors</div>
                </div>
                <div className="p-2 rounded-lg bg-cv-panel border border-cv-border">
                  <div className="text-lg font-bold text-emerald-300">+{report.collectionsToAdd}</div>
                  <div className="text-[10px] text-cv-muted">Collections</div>
                </div>
              </div>

              {report.newTagNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="text-cv-muted mr-1">Tags:</span>
                  {report.newTagNames.slice(0, 12).map((t) => (
                    <span key={t} className="px-1.5 py-0.5 rounded bg-cv-accent/20 text-cv-accent">
                      + {t}
                    </span>
                  ))}
                </div>
              )}

              {report.sampleMatches.length > 0 && (
                <div className="border border-cv-border rounded-xl overflow-hidden max-h-40 overflow-y-auto bg-cv-panel divide-y divide-cv-border/70">
                  <div className="px-3 py-1.5 bg-cv-rail text-[10px] font-semibold uppercase tracking-wider text-cv-muted flex items-center justify-between sticky top-0">
                    <span>Photo in This Vault</span>
                    <span>Incoming Metadata</span>
                  </div>
                  {report.sampleMatches.map((m) => (
                    <div
                      key={m.photoId}
                      className="px-3 py-1.5 flex items-center justify-between gap-3 text-[10.5px] hover:bg-cv-elevated/40"
                    >
                      <span className="font-mono text-cv-text truncate max-w-[200px]">{m.fileName}</span>
                      <span className="text-cv-muted truncate">
                        {[
                          m.addedTags.length ? `+${m.addedTags.join(', ')}` : '',
                          m.newRating && m.newRating > 0 ? 'Favorite' : '',
                          m.newFlag && m.newFlag !== 'unflagged' ? m.newFlag.toUpperCase() : '',
                          m.addedCollections.length ? `[${m.addedCollections.join(', ')}]` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Synced'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Reassurance Footer */}
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong>Tagging never changes your actual image files.</strong> All tags, favorites &amp; collections live purely in <code className="text-emerald-200">vault/catalog.sqlite</code> as a search index.
            </span>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="px-5 py-3 border-t border-cv-border bg-cv-rail flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-muted"
          >
            {applied ? 'Done' : 'Close'}
          </button>
          <button
            disabled={busy || !sourcePath.trim()}
            onClick={() => void handlePreview()}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-cv-elevated border border-sky-400/50 text-sky-200 hover:bg-sky-500/20 disabled:opacity-40 flex items-center gap-1.5"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            {busy && !applied ? 'Checking...' : 'Preview Sync'}
          </button>
          {report && !applied && (
            <button
              disabled={busy || readOnly || !hasChanges}
              onClick={() => void handleApply()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:brightness-110 disabled:opacity-40 flex items-center gap-1.5"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              {busy ? 'Syncing...' : 'Apply Sync'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
