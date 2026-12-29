import type { OrganizePattern, OrganizeRequest, PhotoRecord, SortMode, TagInfo } from '@chronovault/contracts';
import { CalendarDays, ChevronDown, FolderTree, Heart, Info, PlayCircle, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ASSETS } from '../assets/assetMap';
import { GifAsset } from './GifAsset';
import { CvDisclosure, CvSelect, CvSwitch } from './ui/StudioControls';

export type OrganizeScope = 'selected' | 'picked' | 'favorites' | 'tag' | 'all';

interface OrganizeModalProps {
  open: boolean;
  vaultRoot: string;
  samplePhoto?: PhotoRecord;
  selectedCount: number;
  pickedCount: number;
  favoritesCount: number;
  totalCount: number;
  tags: TagInfo[];
  initialTag?: string;
  onPreviewCustom: (scope: OrganizeScope, req: Omit<OrganizeRequest, 'photoIds'>, tagFilter?: string) => void;
  onPreviewRules: (mode: SortMode) => void;
  onClose: () => void;
}

export function OrganizeModal({
  open,
  vaultRoot,
  samplePhoto,
  selectedCount,
  pickedCount,
  favoritesCount,
  totalCount,
  tags,
  initialTag,
  onPreviewCustom,
  onPreviewRules,
  onClose,
}: OrganizeModalProps) {
  const [scope, setScope] = useState<OrganizeScope>('all');
  const [scopeTag, setScopeTag] = useState('');
  const [pattern, setPattern] = useState<OrganizePattern>('by_year_month');
  const [customFolder, setCustomFolder] = useState('');
  const [useRules, setUseRules] = useState(false);
  const [ruleMode, setRuleMode] = useState<SortMode>('hybrid');
  const [prefixDate, setPrefixDate] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialTag) {
      setScope('tag');
      setScopeTag(initialTag);
      setPattern('by_year_month');
    } else if (selectedCount > 0) {
      setScope('selected');
      setScopeTag(tags[0]?.name ?? '');
      setPattern('by_year_month');
    } else {
      setScope('all');
      setScopeTag(tags[0]?.name ?? '');
      setPattern('by_year_month');
    }
    setUseRules(false);
  }, [open, initialTag, selectedCount, tags]);

  if (!open) return null;

  const activeScopeTag = scopeTag || tags[0]?.name || '';
  const cleanRoot = vaultRoot.replace(/[\\/]+$/, '');
  const sep = cleanRoot.includes('\\') ? '\\' : '/';
  const baseFolderDisplay = `${cleanRoot}${sep}Photos${sep}`;

  const rawSampleName = samplePhoto?.fileName ?? 'beach_01.jpg';
  const sampleYr = samplePhoto?.takenAt?.slice(0, 4) || '2026';
  const sampleMo = samplePhoto?.takenAt?.slice(5, 7) || '07';
  const sampleDay = samplePhoto?.takenAt?.slice(8, 10) || '14';
  const sampleDate = samplePhoto?.takenAt?.slice(0, 10) || '2026-07-14';
  const sampleName =
    prefixDate && !rawSampleName.startsWith(`${sampleDate}_`) && !rawSampleName.startsWith(`${sampleDate}-`)
      ? `${sampleDate}_${rawSampleName}`
      : rawSampleName;
  const sampleTag = (scope === 'tag' && activeScopeTag) || samplePhoto?.tags[0] || 'Untagged';
  const previewDest =
    pattern === 'by_year'
      ? `Photos/${sampleYr}/${sampleName}`
      : pattern === 'by_year_month'
        ? `Photos/${sampleYr}/${sampleMo}/${sampleName}`
        : pattern === 'by_year_month_day'
          ? `Photos/${sampleYr}/${sampleMo}/${sampleDay}/${sampleName}`
          : pattern === 'by_tag'
            ? `Photos/${sampleTag}/${sampleName}`
            : pattern === 'by_year_tag'
              ? `Photos/${sampleYr}/${sampleTag}/${sampleName}`
              : `Photos/${customFolder.trim() || 'My Folder'}/${sampleName}`;

  const canPreview = useRules
    ? true
    : pattern === 'custom_folder'
      ? customFolder.trim().length > 0
      : scope === 'tag'
        ? activeScopeTag.length > 0
        : true;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-cv-panel border border-cv-border rounded-2xl shadow-2xl overflow-hidden cv-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GifAsset src={ASSETS.clusterConverge} alt="" className="w-10 h-10 rounded-lg object-cover border border-cv-border" />
            <div>
              <h2 className="text-sm font-semibold">Organize Media by Date</h2>
              <p className="text-[11px] text-cv-muted">
                Keep folders simple &amp; chronological — use <strong>multiple tags &amp; ❤️ Favorites</strong> to search.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[74vh] overflow-y-auto">
          {/* Destination banner */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px]">
            <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-sky-200">Chronological folders live in</div>
              <div className="font-mono text-[10px] text-cv-text break-all mt-0.5">{baseFolderDisplay}</div>
              <div className="text-cv-muted mt-0.5">
                Past, present &amp; future dates merge automatically. Existing files are never overwritten.
              </div>
            </div>
          </div>

          <div className="flex bg-cv-bg border border-cv-border rounded-lg p-0.5">
            <button
              onClick={() => setUseRules(false)}
              className={`flex-1 py-1.5 rounded-md font-medium transition ${
                !useRules ? 'bg-cv-accent text-white' : 'text-cv-muted hover:text-cv-text'
              }`}
            >
              Time-Period Organizer
            </button>
            <button
              onClick={() => setUseRules(true)}
              className={`flex-1 py-1.5 rounded-md font-medium transition ${
                useRules ? 'bg-cv-accent text-white' : 'text-cv-muted hover:text-cv-text'
              }`}
            >
              Auto-Sort Rules (rules.json)
            </button>
          </div>

          {!useRules ? (
            <>
              <div className="space-y-1.5">
                <div className="font-semibold text-cv-text">1. Which media do you want to organize?</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  <button
                    onClick={() => setScope('all')}
                    className={`p-2 rounded-lg border text-left transition ${
                      scope === 'all' ? 'border-cv-accent bg-cv-accent/15 text-cv-text' : 'border-cv-border bg-cv-bg hover:border-cv-muted'
                    }`}
                  >
                    <div className="font-medium">All Active Media</div>
                    <div className="text-[10px] text-cv-muted">{totalCount} items</div>
                  </button>
                  <button
                    onClick={() => setScope('selected')}
                    disabled={selectedCount === 0}
                    className={`p-2 rounded-lg border text-left transition disabled:opacity-40 ${
                      scope === 'selected' ? 'border-cv-accent bg-cv-accent/15 text-cv-text' : 'border-cv-border bg-cv-bg hover:border-cv-muted'
                    }`}
                  >
                    <div className="font-medium">Selected</div>
                    <div className="text-[10px] text-cv-muted">{selectedCount} highlighted</div>
                  </button>
                  <button
                    onClick={() => setScope('favorites')}
                    disabled={favoritesCount === 0}
                    className={`p-2 rounded-lg border text-left transition disabled:opacity-40 ${
                      scope === 'favorites' ? 'border-rose-400 bg-rose-500/15 text-cv-text' : 'border-cv-border bg-cv-bg hover:border-rose-400/50'
                    }`}
                  >
                    <div className="font-medium inline-flex items-center gap-1">
                      <Heart className="w-3 h-3 fill-rose-500 text-rose-500" /> Favorites
                    </div>
                    <div className="text-[10px] text-cv-muted">{favoritesCount} hearted</div>
                  </button>
                  <button
                    onClick={() => setScope('picked')}
                    disabled={pickedCount === 0}
                    className={`p-2 rounded-lg border text-left transition disabled:opacity-40 ${
                      scope === 'picked' ? 'border-cv-accent bg-cv-accent/15 text-cv-text' : 'border-cv-border bg-cv-bg hover:border-cv-muted'
                    }`}
                  >
                    <div className="font-medium">Picked (Keep)</div>
                    <div className="text-[10px] text-cv-muted">{pickedCount} kept</div>
                  </button>
                  <button
                    onClick={() => setScope('tag')}
                    disabled={tags.length === 0}
                    className={`p-2 rounded-lg border text-left transition disabled:opacity-40 sm:col-span-2 ${
                      scope === 'tag' ? 'border-cv-accent bg-cv-accent/15 text-cv-text' : 'border-cv-border bg-cv-bg hover:border-cv-muted'
                    }`}
                  >
                    <div className="font-medium">With a Tag</div>
                    <div className="text-[10px] text-cv-muted">Organize only items matching a chosen tag</div>
                  </button>
                </div>

                {scope === 'tag' && tags.length > 0 && (
                  <CvSelect
                    value={activeScopeTag}
                    onChange={setScopeTag}
                    options={tags.map((t) => ({
                      value: t.name,
                      label: t.name,
                      hint: `${t.count}`,
                    }))}
                    className="w-full mt-1"
                  />
                )}
              </div>

              {/* Date-First Time Period Picker */}
              <div className="space-y-2">
                <div className="font-semibold text-cv-text flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-cv-accent" /> 2. Choose Time-Period Folder Structure
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'by_year_month', label: 'Year / Month', badge: 'RECOMMENDED', ex: '2026 / 07' },
                      { id: 'by_year_month_day', label: 'Year / Mo / Day', badge: 'EVENTS', ex: '2026 / 07 / 14' },
                      { id: 'by_year', label: 'Year Only', badge: 'SIMPLE', ex: '2026' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => setPattern(opt.id)}
                      className={`p-3 rounded-xl border-2 text-left transition flex flex-col gap-1 ${
                        pattern === opt.id
                          ? 'border-cv-accent bg-cv-accent/15 shadow-sm'
                          : 'border-cv-border bg-cv-bg hover:border-cv-muted'
                      }`}
                    >
                      <span className="inline-flex items-center justify-between w-full">
                        <span className="font-semibold text-cv-text">{opt.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-cv-accent">{opt.ex}</span>
                      <span className="text-[9px] font-bold tracking-wider text-cv-muted">{opt.badge}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-start justify-between gap-2.5 p-2.5 rounded-lg bg-cv-bg border border-cv-border">
                  <div className="min-w-0">
                    <div className="font-medium text-cv-text">
                      Prefix filenames with date (<code className="text-cv-accent">YYYY-MM-DD_</code>)
                    </div>
                    <div className="text-[10px] text-cv-muted">
                      Keeps chronological order even on TVs, USB sticks, or plain File Explorer.
                    </div>
                  </div>
                  <CvSwitch
                    size="sm"
                    checked={prefixDate}
                    onChange={setPrefixDate}
                    ariaLabel="Prefix filenames with date"
                  />
                </div>

                {/* Collapsible Advanced / Custom Folder Options */}
                <CvDisclosure title="Advanced / Custom Folder Patterns (Optional)">
                  <div className="mt-1.5 space-y-1.5">
                    {(
                      [
                        { id: 'by_tag', label: 'One folder per Tag', ex: 'Photos/<Tag>/' },
                        { id: 'by_year_tag', label: 'By Year, then Tag', ex: 'Photos/2026/<Tag>/' },
                        { id: 'custom_folder', label: 'Custom Folder Name', ex: 'Photos/<Your Name>/' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setPattern(opt.id)}
                        className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-left transition ${
                          pattern === opt.id ? 'border-cv-accent bg-cv-accent/15' : 'border-cv-border bg-cv-panel hover:border-cv-muted'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 font-medium">
                          <FolderTree className="w-3 h-3 text-cv-accent" />
                          {opt.label}
                        </span>
                        <span className="font-mono text-[10px] text-cv-muted">{opt.ex}</span>
                      </button>
                    ))}
                    {pattern === 'custom_folder' && (
                      <input
                        autoFocus
                        type="text"
                        value={customFolder}
                        onChange={(e) => setCustomFolder(e.target.value)}
                        placeholder="Enter custom folder name..."
                        className="w-full mt-1 bg-cv-panel border border-cv-border rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-cv-accent"
                      />
                    )}
                  </div>
                </CvDisclosure>
              </div>

              {/* Live Path Preview */}
              <div className="p-3 rounded-xl bg-cv-bg border border-emerald-500/30 text-[11px] space-y-1">
                <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3" /> Live Timeline Preview
                </div>
                <div className="font-mono text-[10px] text-cv-muted break-all">
                  {samplePhoto?.relPath ?? `inbox/${sampleName}`}
                </div>
                <div className="font-mono text-[10px] text-emerald-300 break-all font-semibold">
                  → {previewDest}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-2.5 p-3 rounded-xl bg-cv-bg border border-cv-border">
              <div className="text-cv-muted">
                Runs your saved Smart Rules in <code className="text-cv-text">vault/rules.json</code>. Edit them visually anytime via the <strong>Auto-Sort</strong> button.
              </div>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'hybrid', label: 'Tag + Move (Hybrid)' },
                    { id: 'move', label: 'Move Only' },
                    { id: 'tag_only', label: 'Tag Only' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setRuleMode(m.id)}
                    className={`flex-1 py-1.5 rounded-lg border text-[11px] font-medium ${
                      ruleMode === m.id ? 'border-cv-accent bg-cv-accent/20 text-cv-text' : 'border-cv-border text-cv-muted'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-cv-border bg-cv-rail flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-muted"
          >
            Cancel
          </button>
          <button
            disabled={!canPreview}
            onClick={() => {
              if (useRules) {
                onPreviewRules(ruleMode);
              } else {
                onPreviewCustom(
                  scope,
                  {
                    pattern,
                    customFolder: pattern === 'custom_folder' ? customFolder.trim() : undefined,
                    preferredTag: scope === 'tag' ? activeScopeTag : undefined,
                    prefixDate,
                  },
                  scope === 'tag' ? activeScopeTag : undefined,
                );
              }
            }}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cv-accent text-white hover:brightness-110 disabled:opacity-40 flex items-center gap-1.5"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            Preview Moves (Safe)
          </button>
        </div>
      </div>
    </div>
  );
}
