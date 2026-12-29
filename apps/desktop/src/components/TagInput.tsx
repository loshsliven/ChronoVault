import type { TagInfo } from '@chronovault/contracts';
import { Plus, Sparkles } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { getTagSuggestions } from '../utils/tagSuggestions';

interface TagInputProps {
  allTags: TagInfo[];
  excludeTags?: string[];
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  dropUp?: boolean;
  compact?: boolean;
  submitLabel?: string;
  inputClassName?: string;
  onSubmit: (tag: string) => void;
  onCancel?: () => void;
}

export function TagInput({
  allTags,
  excludeTags = [],
  placeholder = 'Add tag + Enter...',
  disabled = false,
  autoFocus = false,
  dropUp = false,
  compact = false,
  submitLabel,
  inputClassName,
  onSubmit,
  onCancel,
}: TagInputProps) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const blurTimerRef = useRef<number | null>(null);

  const excludeSet = useMemo(
    () => new Set(excludeTags.map((t) => t.toLowerCase())),
    [excludeTags],
  );

  const { matches, exactExists, typoSuggestion } = useMemo(
    () => getTagSuggestions(value, allTags, excludeSet),
    [value, allTags, excludeSet],
  );

  const trimmed = value.trim();
  const showDropdown =
    focused &&
    !disabled &&
    (trimmed.length > 0
      ? matches.length > 0 || Boolean(typoSuggestion) || !exactExists
      : false);

  const commit = (tag: string) => {
    const clean = tag.trim();
    if (!clean || disabled) return;
    onSubmit(clean);
    setValue('');
    setActiveIndex(-1);
  };

  return (
    <div className="relative flex-1 min-w-0">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (activeIndex >= 0 && activeIndex < matches.length) {
            commit(matches[activeIndex].name);
          } else {
            commit(value);
          }
        }}
        className="flex gap-1 items-center"
      >
        <input
          type="text"
          spellCheck={true}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          value={value}
          onFocus={() => {
            if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
            setFocused(true);
          }}
          onBlur={() => {
            blurTimerRef.current = window.setTimeout(() => setFocused(false), 140);
          }}
          onChange={(e) => {
            setValue(e.target.value);
            setActiveIndex(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              if (matches.length > 0) {
                e.preventDefault();
                setActiveIndex((idx) => (idx + 1) % matches.length);
              }
            } else if (e.key === 'ArrowUp') {
              if (matches.length > 0) {
                e.preventDefault();
                setActiveIndex((idx) => (idx <= 0 ? matches.length - 1 : idx - 1));
              }
            } else if (e.key === 'Tab' && matches.length > 0 && trimmed.length > 0) {
              e.preventDefault();
              const pick = activeIndex >= 0 ? matches[activeIndex] : matches[0];
              setValue(pick.name);
              setActiveIndex(-1);
            } else if (e.key === 'Escape') {
              if (showDropdown) {
                e.stopPropagation();
                setFocused(false);
                setActiveIndex(-1);
              } else if (onCancel) {
                e.stopPropagation();
                onCancel();
              }
            }
          }}
          placeholder={placeholder}
          className={
            inputClassName ??
            `flex-1 min-w-0 bg-cv-bg border border-cv-border rounded-lg ${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } text-cv-text focus:outline-none focus:border-cv-accent disabled:opacity-50`
          }
        />
        <button
          type="submit"
          disabled={disabled || !trimmed}
          className={`${
            submitLabel
              ? 'px-2 py-0.5 text-[11px] font-medium'
              : compact
                ? 'px-1.5 py-1'
                : 'px-2 py-1.5'
          } rounded-lg bg-cv-accent text-white disabled:opacity-40 shrink-0 hover:brightness-110`}
          title="Add tag"
        >
          {submitLabel ?? <Plus className="w-3.5 h-3.5" />}
        </button>
      </form>

      {showDropdown && (
        <div
          className={`absolute left-0 right-0 z-50 ${
            dropUp ? 'bottom-full mb-1' : 'top-full mt-1'
          } rounded-xl bg-cv-panel border border-cv-border shadow-2xl overflow-hidden text-[11px] max-h-56 overflow-y-auto`}
        >
          {typoSuggestion && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commit(typoSuggestion.name);
              }}
              className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-b border-amber-500/30 text-left"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Did you mean <strong>{typoSuggestion.name}</strong>?
                </span>
              </span>
              <span className="text-[9px] font-mono opacity-80 shrink-0">Use existing</span>
            </button>
          )}

          {matches.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commit(t.name);
              }}
              className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition ${
                idx === activeIndex
                  ? 'bg-cv-accent/20 text-cv-accent font-semibold'
                  : 'hover:bg-cv-elevated text-cv-text'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: t.colorHex }}
                />
                <span className="truncate">{t.name}</span>
              </span>
              <span className="text-[10px] font-mono text-cv-muted shrink-0">{t.count}</span>
            </button>
          ))}

          {!exactExists && trimmed.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commit(trimmed);
              }}
              className="w-full px-2.5 py-1.5 flex items-center gap-1.5 text-cv-accent hover:bg-cv-accent/15 border-t border-cv-border/60 text-left font-medium"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span className="truncate">
                Create new tag &ldquo;{trimmed}&rdquo;
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
