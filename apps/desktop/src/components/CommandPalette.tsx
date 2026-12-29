import { Command, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
}

export function CommandPalette({ open, actions, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => `${a.group} ${a.label} ${a.hint ?? ''}`.toLowerCase().includes(q));
  }, [actions, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-24 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-cv-panel border border-cv-border rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-cv-border bg-cv-rail">
          <Search className="w-4 h-4 text-cv-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIdx]) {
                e.preventDefault();
                filtered[activeIdx].run();
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Jump to view, tag, mode, dry-run, dedupe..."
            className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-cv-muted"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-cv-elevated border border-cv-border text-cv-muted">
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-cv-muted">No matching commands</div>
          ) : (
            filtered.map((a, idx) => (
              <button
                key={a.id}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  a.run();
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition ${
                  idx === activeIdx ? 'bg-cv-accent text-white' : 'hover:bg-cv-elevated text-cv-text'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Command className="w-3.5 h-3.5 opacity-70" />
                  <span>{a.label}</span>
                </span>
                <span className={`text-[10px] ${idx === activeIdx ? 'text-white/80' : 'text-cv-muted'}`}>
                  {a.hint ?? a.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
