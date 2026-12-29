import type {
  PhotoFlag,
  RuleCondition,
  RuleConfigFile,
  RuleDefinition,
} from '@chronovault/contracts';
import { PlayCircle, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ASSETS } from '../assets/assetMap';
import { GifAsset } from './GifAsset';
import { CvSelect, CvSwitch } from './ui/StudioControls';

interface SmartRulesModalProps {
  open: boolean;
  rulesConfig: RuleConfigFile | null;
  onSave: (cfg: RuleConfigFile) => Promise<void>;
  onSaveAndPreview: (cfg: RuleConfigFile) => Promise<void>;
  onClose: () => void;
}

const FIELD_OPTIONS = [
  { value: 'auto_category', label: 'Photo Type (Screenshot / Chat / Doc)' },
  { value: 'is_blurry', label: 'Blurry Photo' },
  { value: 'is_dark', label: 'Too Dark Photo' },
  { value: 'filename', label: 'File Name' },
  { value: 'rel_path', label: 'Folder Path' },
  { value: 'ext', label: 'File Extension (jpg, png, mp4...)' },
  { value: 'taken_year', label: 'Year Taken (e.g. 2026)' },
  { value: 'taken_month', label: 'Month Taken (1–12)' },
  { value: 'orientation', label: 'Orientation (landscape / portrait)' },
  { value: 'rating', label: 'Favorite Status' },
  { value: 'tag', label: 'Already Has Tag' },
];

const CATEGORY_VALUES = [
  { value: 'photo', label: 'Camera Photo' },
  { value: 'video', label: 'Video' },
  { value: 'screenshot', label: 'Screenshot' },
  { value: 'messaging', label: 'WhatsApp / Chat' },
  { value: 'document', label: 'Document / Receipt' },
];

const BOOL_VALUES = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

const ORIENTATION_VALUES = [
  { value: 'landscape', label: 'Landscape' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'square', label: 'Square' },
  { value: 'panorama', label: 'Panorama' },
];

const STARTER_PRESETS: RuleDefinition[] = [
  {
    id: 'preset-screenshots',
    name: 'Tag & Color Screenshots',
    enabled: true,
    priority: 20,
    mode: 'tag_only',
    conditions: { all: [{ field: 'auto_category', op: 'eq', value: 'screenshot' }] },
    actions: { add_tags: ['Screenshots'], set_color: 'blue', on_collision: 'suffix_hash_short' },
  },
  {
    id: 'preset-messaging',
    name: 'Label WhatsApp / Messaging Saves',
    enabled: true,
    priority: 25,
    mode: 'tag_only',
    conditions: { all: [{ field: 'auto_category', op: 'eq', value: 'messaging' }] },
    actions: { add_tags: ['Messaging', 'Social'], set_color: 'purple', on_collision: 'suffix_hash_short' },
  },
  {
    id: 'preset-docs',
    name: 'Tag & Color Documents / Receipts',
    enabled: true,
    priority: 15,
    mode: 'tag_only',
    conditions: { all: [{ field: 'auto_category', op: 'eq', value: 'document' }] },
    actions: { add_tags: ['Documents', 'Receipts'], set_color: 'yellow', on_collision: 'suffix_hash_short' },
  },
  {
    id: 'preset-blurry-dark',
    name: 'Flag Blurry or Too-Dark Shots',
    enabled: true,
    priority: 30,
    mode: 'tag_only',
    conditions: {
      any: [
        { field: 'is_blurry', op: 'eq', value: true },
        { field: 'is_dark', op: 'eq', value: true },
      ],
    },
    actions: { add_tags: ['Review-Quality'], set_color: 'red', set_flag: 'reject', on_collision: 'suffix_hash_short' },
  },
];

function emptyRule(): RuleDefinition {
  return {
    id: `rule-${Date.now().toString(36)}`,
    name: 'New Smart Rule',
    enabled: true,
    priority: 50,
    mode: 'tag_only',
    conditions: { all: [{ field: 'filename', op: 'contains', value: '' }] },
    actions: { add_tags: [], move_template: undefined, on_collision: 'suffix_hash_short' },
  };
}

function parseCondValue(field: string, raw: string): unknown {
  if (field === 'is_blurry' || field === 'is_dark') return raw === 'true';
  if (field === 'taken_year' || field === 'taken_month' || field === 'rating' || field === 'size_bytes') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  return raw;
}

export function SmartRulesModal({
  open,
  rulesConfig,
  onSave,
  onSaveAndPreview,
  onClose,
}: SmartRulesModalProps) {
  const [rules, setRules] = useState<RuleDefinition[]>([]);
  const [editing, setEditing] = useState<RuleDefinition | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [logic, setLogic] = useState<'all' | 'any'>('all');

  useEffect(() => {
    if (open) {
      setRules(rulesConfig?.rules ?? []);
      setEditing(null);
    }
  }, [open, rulesConfig]);

  if (!open) return null;

  const baseConfig: RuleConfigFile = {
    version: rulesConfig?.version ?? 1,
    vault_relative_media_root: rulesConfig?.vault_relative_media_root ?? 'Photos',
    quarantine_folder: rulesConfig?.quarantine_folder ?? '_Duplicates_Quarantine',
    rules,
  };

  const openEditor = (rule: RuleDefinition) => {
    const hasAny = (rule.conditions.any?.length ?? 0) > 0 && (rule.conditions.all?.length ?? 0) === 0;
    setLogic(hasAny ? 'any' : 'all');
    setEditing(JSON.parse(JSON.stringify(rule)) as RuleDefinition);
    setTagDraft('');
  };

  const addPreset = (preset: RuleDefinition) => {
    if (rules.some((r) => r.id === preset.id)) return;
    setRules((prev) => [...prev, preset]);
  };

  const saveEditedRule = () => {
    if (!editing) return;
    const conds = (logic === 'all' ? editing.conditions.all : editing.conditions.any) ?? [];
    const normalized: RuleDefinition = {
      ...editing,
      mode: 'tag_only',
      actions: {
        ...editing.actions,
        move_template: undefined,
      },
      conditions: logic === 'all' ? { all: conds } : { any: conds },
    };
    setRules((prev) => {
      const idx = prev.findIndex((r) => r.id === normalized.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = normalized;
        return copy;
      }
      return [...prev, normalized];
    });
    setEditing(null);
  };

  const activeConditions: RuleCondition[] = editing
    ? ((logic === 'all' ? editing.conditions.all : editing.conditions.any) ?? [])
    : [];

  const updateConditions = (next: RuleCondition[]) => {
    if (!editing) return;
    setEditing({
      ...editing,
      conditions: logic === 'all' ? { all: next } : { any: next },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 cv-backdrop-fade flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-cv-panel border border-cv-border rounded-2xl cv-surface-sheen cv-float-studio-in overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cv-border bg-cv-rail flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GifAsset src={ASSETS.clusterConverge} alt="" className="w-10 h-10 rounded-lg object-cover border border-cv-border" />
            <div>
              <h2 className="text-sm font-semibold">Smart Auto-Tag Rules</h2>
              <p className="text-[11px] text-cv-muted">
                Automatically assign tags based on photo type, sharpness, or folder — never moves or modifies files.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Starter Presets */}
          {!editing && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-cv-text">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" /> Quick 1-Click Presets
                </span>
                <button
                  onClick={() => openEditor(emptyRule())}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cv-accent text-white font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> New Custom Rule
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PRESETS.map((p) => {
                  const added = rules.some((r) => r.id === p.id);
                  return (
                    <button
                      key={p.id}
                      disabled={added}
                      onClick={() => addPreset(p)}
                      className="px-2.5 py-1 rounded-lg bg-cv-bg border border-cv-border hover:border-cv-accent text-[11px] disabled:opacity-40"
                    >
                      {added ? '✓ ' : '+ '}
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Rules List */}
          {!editing ? (
            <div className="space-y-2">
              {rules.length === 0 ? (
                <div className="p-6 text-center text-cv-muted border border-dashed border-cv-border rounded-xl">
                  No rules yet. Click a preset above or create your own condition rule.
                </div>
              ) : (
                rules.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-cv-bg border border-cv-border flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="pt-0.5">
                        <CvSwitch
                          size="sm"
                          checked={r.enabled}
                          onChange={(checked) =>
                            setRules((prev) =>
                              prev.map((x) => (x.id === r.id ? { ...x, enabled: checked } : x)),
                            )
                          }
                          ariaLabel={`Toggle rule ${r.name}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-cv-text">{r.name}</div>
                        <div className="text-[10px] text-cv-muted mt-0.5 flex flex-wrap gap-1.5">
                          {r.actions.add_tags.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-cv-accent/15 text-cv-accent">
                              Tags: {r.actions.add_tags.join(', ')}
                            </span>
                          )}
                          {r.actions.set_color && r.actions.set_color !== 'none' && (
                            <span className="px-1.5 py-0.5 rounded bg-cv-elevated">
                              Color: {r.actions.set_color}
                            </span>
                          )}
                          {r.actions.set_flag && (
                            <span className="px-1.5 py-0.5 rounded bg-cv-elevated">
                              Flag: {r.actions.set_flag}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => openEditor(r)}
                        className="px-2 py-1 rounded bg-cv-elevated border border-cv-border hover:border-cv-accent text-[11px]"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => setRules((prev) => prev.filter((x) => x.id !== r.id))}
                        className="p-1.5 rounded hover:bg-rose-500/20 text-cv-muted hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            /* Visual Rule Editor */
            <div className="p-4 rounded-xl bg-cv-bg border border-cv-accent/40 space-y-4">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Rule name"
                  className="flex-1 bg-cv-panel border border-cv-border rounded-lg px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-cv-accent"
                />
                <CvSelect
                  value={logic}
                  onChange={(v) => {
                    const nextLogic = v as 'all' | 'any';
                    const existingConds = activeConditions;
                    setLogic(nextLogic);
                    setEditing({
                      ...editing,
                      conditions: nextLogic === 'all' ? { all: existingConds } : { any: existingConds },
                    });
                  }}
                  options={[
                    { value: 'all', label: 'Match ALL conditions' },
                    { value: 'any', label: 'Match ANY condition' },
                  ]}
                  align="right"
                />
              </div>

              {/* Conditions */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-semibold text-cv-text">
                  <span>IF photo matches:</span>
                  <button
                    onClick={() =>
                      updateConditions([...activeConditions, { field: 'filename', op: 'contains', value: '' }])
                    }
                    className="text-[11px] text-cv-accent hover:underline"
                  >
                    + Add Condition
                  </button>
                </div>
                {activeConditions.map((cond, idx) => (
                  <div key={idx} className="flex flex-wrap gap-1.5 items-center">
                    <CvSelect
                      compact
                      value={cond.field}
                      onChange={(v) => {
                        const copy = [...activeConditions];
                        copy[idx] = { ...cond, field: v };
                        updateConditions(copy);
                      }}
                      options={FIELD_OPTIONS.map((f) => ({ value: f.value, label: f.label }))}
                    />
                    <CvSelect
                      compact
                      value={cond.op}
                      onChange={(v) => {
                        const copy = [...activeConditions];
                        copy[idx] = { ...cond, op: v };
                        updateConditions(copy);
                      }}
                      options={[
                        { value: 'eq', label: 'is' },
                        { value: 'neq', label: 'is not' },
                        { value: 'contains', label: 'contains' },
                        { value: 'starts_with', label: 'starts with' },
                        { value: 'gt', label: 'greater than' },
                        { value: 'lt', label: 'less than' },
                        { value: 'regex', label: 'pattern (adv.)' },
                      ]}
                    />
                    {cond.field === 'auto_category' ? (
                      <CvSelect
                        compact
                        value={String(cond.value ?? 'screenshot')}
                        onChange={(v) => {
                          const copy = [...activeConditions];
                          copy[idx] = { ...cond, value: v };
                          updateConditions(copy);
                        }}
                        options={CATEGORY_VALUES}
                      />
                    ) : cond.field === 'is_blurry' || cond.field === 'is_dark' ? (
                      <CvSelect
                        compact
                        value={String(cond.value ?? 'true')}
                        onChange={(v) => {
                          const copy = [...activeConditions];
                          copy[idx] = { ...cond, value: v === 'true' };
                          updateConditions(copy);
                        }}
                        options={BOOL_VALUES}
                      />
                    ) : cond.field === 'orientation' ? (
                      <CvSelect
                        compact
                        value={String(cond.value ?? 'landscape')}
                        onChange={(v) => {
                          const copy = [...activeConditions];
                          copy[idx] = { ...cond, value: v };
                          updateConditions(copy);
                        }}
                        options={ORIENTATION_VALUES}
                      />
                    ) : (
                      <input
                        type="text"
                        value={String(cond.value ?? '')}
                        onChange={(e) => {
                          const copy = [...activeConditions];
                          copy[idx] = { ...cond, value: parseCondValue(cond.field, e.target.value) };
                          updateConditions(copy);
                        }}
                        placeholder="value..."
                        className="flex-1 min-w-[120px] bg-cv-panel border border-cv-border rounded-lg px-2.5 py-1 text-[11px]"
                      />
                    )}
                    <button
                      onClick={() => updateConditions(activeConditions.filter((_, i) => i !== idx))}
                      className="p-1 text-cv-muted hover:text-rose-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="space-y-2.5 border-t border-cv-border pt-3">
                <div className="font-semibold text-cv-text">THEN automatically apply:</div>
                {/* Multiple Tags */}
                <div className="space-y-1">
                  <span className="text-[10px] text-cv-muted">Add multiple tags:</span>
                  <div className="flex flex-wrap gap-1 items-center">
                    {editing.actions.add_tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-accent/20 text-cv-accent border border-cv-accent/40 text-[11px]"
                      >
                        {t}
                        <button
                          onClick={() =>
                            setEditing({
                              ...editing,
                              actions: {
                                ...editing.actions,
                                add_tags: editing.actions.add_tags.filter((x) => x !== t),
                              },
                            })
                          }
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && tagDraft.trim()) {
                          e.preventDefault();
                          const clean = tagDraft.trim();
                          if (!editing.actions.add_tags.includes(clean)) {
                            setEditing({
                              ...editing,
                              actions: {
                                ...editing.actions,
                                add_tags: [...editing.actions.add_tags, clean],
                              },
                            });
                          }
                          setTagDraft('');
                        }
                      }}
                      placeholder="Type tag + Enter..."
                      className="bg-cv-panel border border-cv-border rounded-lg px-2 py-1 text-[11px] w-40"
                    />
                  </div>
                </div>

                {/* Flag & Favorite Actions */}
                <div className="flex flex-wrap items-center gap-3">
                  <CvSelect
                    compact
                    value={editing.actions.set_flag === 'reject' ? 'reject' : ''}
                    onChange={(v) =>
                      setEditing({
                        ...editing,
                        actions: {
                          ...editing.actions,
                          set_flag: (v || undefined) as PhotoFlag | undefined,
                        },
                      })
                    }
                    options={[
                      { value: '', label: 'Status: No change' },
                      { value: 'reject', label: 'Mark Rejected (for deletion)' },
                    ]}
                  />

                  <CvSelect
                    compact
                    value={
                      editing.actions.set_rating === undefined
                        ? ''
                        : editing.actions.set_rating > 0
                          ? '5'
                          : '0'
                    }
                    onChange={(v) =>
                      setEditing({
                        ...editing,
                        actions: {
                          ...editing.actions,
                          set_rating:
                            v === '' ? undefined : v === '5' ? 5 : 0,
                        },
                      })
                    }
                    options={[
                      { value: '', label: 'Favorite: No change' },
                      { value: '5', label: 'Mark Favorite' },
                      { value: '0', label: 'Remove Favorite' },
                    ]}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setEditing(null)}
                  className="px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border"
                >
                  Cancel
                </button>
                <button
                  onClick={saveEditedRule}
                  className="px-3.5 py-1.5 rounded-lg bg-cv-accent text-white font-semibold"
                >
                  Save Rule
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-cv-border bg-cv-rail flex justify-between items-center gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border">
            Close
          </button>
          {!editing && (
            <div className="flex gap-2">
              <button
                onClick={() => void onSave(baseConfig)}
                className="px-3 py-1.5 text-xs rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-accent"
              >
                Save Only
              </button>
              <button
                onClick={() => void onSaveAndPreview(baseConfig)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-cv-accent text-white hover:brightness-110 flex items-center gap-1.5"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                Save &amp; Preview All Rules
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
