import { Check, ChevronDown, ChevronRight, HelpCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/**
 * Bespoke ChronoVault inline SVG emblem — geometric aperture / archival frame
 * tinted cleanly by `--cv-accent`. Zero raster overhead.
 */
export function CvLogo({
  size = 20,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="1.5"
        width="25"
        height="25"
        rx="7"
        fill="rgb(var(--cv-accent) / 0.14)"
        stroke="rgb(var(--cv-accent) / 0.55)"
        strokeWidth="1.5"
      />
      {/* Corner archival viewfinder ticks */}
      <path
        d="M7 10.5V8.5C7 7.67 7.67 7 8.5 7H10.5M17.5 7H19.5C20.33 7 21 7.67 21 8.5V10.5M21 17.5V19.5C21 20.33 20.33 21 19.5 21H17.5M10.5 21H8.5C7.67 21 7 20.33 7 19.5V17.5"
        stroke="rgb(var(--cv-accent))"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Aperture diamond core */}
      <circle
        cx="14"
        cy="14"
        r="4"
        stroke="rgb(var(--cv-accent))"
        strokeWidth="1.6"
      />
      <circle cx="14" cy="14" r="1.4" fill="rgb(var(--cv-accent))" />
    </svg>
  );
}

export interface CvSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface CvSelectProps {
  value: string;
  options: CvSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  title?: string;
  disabled?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
}

/**
 * Custom studio dropdown replacing every native OS `<select>`.
 */
export function CvSelect({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  title,
  disabled = false,
  compact = false,
  align = 'left',
  className = '',
  menuClassName = '',
}: CvSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const idx = Math.max(0, options.findIndex((o) => o.value === value));
    setHighlightIdx(idx);

    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => Math.min(options.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const opt = options[highlightIdx];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, options, value, highlightIdx, onChange]);

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full inline-flex items-center justify-between gap-1.5 rounded-lg bg-cv-panel border transition focus:outline-none disabled:opacity-45 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1.5 text-[11px]'
        } ${
          open
            ? 'border-cv-accent ring-2 ring-cv-accent/20 text-cv-text'
            : 'border-cv-border hover:border-cv-muted/70 text-cv-text'
        }`}
      >
        <span className="truncate font-medium">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3 h-3 text-cv-muted shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-cv-accent' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute top-full mt-1 z-50 min-w-[160px] max-h-60 overflow-y-auto rounded-xl bg-cv-panel border border-cv-border p-1 cv-surface-sheen cv-studio-enter ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const active = opt.value === value;
            const hi = idx === highlightIdx;
            return (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2 py-1.5 rounded-lg text-left text-[11px] flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-cv-accent/15 text-cv-accent font-semibold'
                    : hi
                      ? 'bg-cv-elevated text-cv-text'
                      : 'text-cv-text hover:bg-cv-elevated'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {opt.hint && (
                    <span className="text-[9px] text-cv-muted font-mono">{opt.hint}</span>
                  )}
                  {active && <Check className="w-3 h-3 text-cv-accent" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface CvSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  title?: string;
  ariaLabel?: string;
}

/**
 * Custom studio pill switch replacing every native `<input type="checkbox">`.
 */
export function CvSwitch({
  checked,
  onChange,
  disabled = false,
  size = 'md',
  title,
  ariaLabel,
}: CvSwitchProps) {
  const isSm = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-cv-accent/40 disabled:opacity-40 ${
        isSm ? 'w-7 h-4' : 'w-9 h-5'
      } ${
        checked
          ? 'bg-cv-accent border-cv-accent'
          : 'bg-cv-elevated border-cv-border hover:border-cv-muted/70'
      }`}
    >
      <span
        className={`pointer-events-none inline-block rounded-full bg-white shadow-sm transition-transform duration-150 ${
          isSm ? 'w-3 h-3' : 'w-3.5 h-3.5'
        } ${
          checked
            ? isSm
              ? 'translate-x-[13px]'
              : 'translate-x-[18px]'
            : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

interface CvDisclosureProps {
  title: string;
  defaultOpen?: boolean;
  className?: string;
  headerClassName?: string;
  children: React.ReactNode;
}

/**
 * Custom collapsible disclosure replacing every native HTML `<details>`.
 */
export function CvDisclosure({
  title,
  defaultOpen = false,
  className = '',
  headerClassName = '',
  children,
}: CvDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`rounded-xl bg-cv-bg border border-cv-border overflow-hidden ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`w-full px-2.5 py-2 flex items-center gap-1.5 text-left text-[10px] font-semibold text-cv-muted hover:text-cv-text hover:bg-cv-elevated/60 transition-colors ${headerClassName}`}
      >
        <ChevronRight
          className={`w-3 h-3 shrink-0 transition-transform duration-150 ${open ? 'rotate-90 text-cv-accent' : ''}`}
        />
        <span className="truncate">{title}</span>
      </button>
      {open && <div className="px-2.5 pb-2.5 pt-0.5">{children}</div>}
    </div>
  );
}

/**
 * Custom styled hover/focus popover tooltip — zero native OS yellow tooltips.
 */
export function CvTooltip({
  content,
  align = 'right',
  children,
}: {
  content: React.ReactNode;
  align?: 'left' | 'right' | 'center';
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const alignCls =
    align === 'left'
      ? 'left-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'right-0';
  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <div
          role="tooltip"
          className={`absolute bottom-full mb-2 z-[70] w-64 p-3 rounded-xl bg-cv-panel border border-cv-border text-[11px] leading-relaxed text-cv-text cv-surface-sheen cv-studio-enter pointer-events-none ${alignCls}`}
        >
          {content}
        </div>
      )}
    </span>
  );
}

export function getSharpnessTier(sharpness: number): {
  label: string;
  barPct: number;
  toneCls: string;
  barCls: string;
} {
  if (sharpness < 32) {
    return {
      label: 'Soft / Blurry',
      barPct: Math.max(8, (sharpness / 32) * 28),
      toneCls: 'text-rose-400',
      barCls: 'bg-rose-500',
    };
  }
  if (sharpness < 100) {
    return {
      label: 'Normal',
      barPct: 28 + ((sharpness - 32) / 68) * 30,
      toneCls: 'text-amber-300',
      barCls: 'bg-amber-500',
    };
  }
  if (sharpness < 250) {
    return {
      label: 'Crisp',
      barPct: 58 + ((sharpness - 100) / 150) * 26,
      toneCls: 'text-emerald-300',
      barCls: 'bg-emerald-500',
    };
  }
  return {
    label: 'Very Sharp',
    barPct: Math.min(100, 84 + ((sharpness - 250) / 250) * 16),
    toneCls: 'text-sky-300',
    barCls: 'bg-sky-500',
  };
}

export function SharpnessHelpTrigger({ align = 'right' }: { align?: 'left' | 'right' | 'center' }) {
  return (
    <CvTooltip
      align={align}
      content={
        <div className="space-y-1.5 font-sans font-normal">
          <div className="font-semibold text-cv-text">How Sharpness Is Calculated</div>
          <p className="text-[10px] text-cv-muted">
            ChronoVault measures edge contrast (3×3 Laplacian variance) on a 256px grayscale preview. Higher numbers mean crisper focus.
          </p>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] pt-1 border-t border-cv-border/70">
            <span className="text-rose-400 font-medium">&lt; 32</span>
            <span className="text-cv-muted">Soft / Blurry</span>
            <span className="text-amber-300 font-medium">32 – 100</span>
            <span className="text-cv-muted">Normal (or bokeh)</span>
            <span className="text-emerald-300 font-medium">100 – 250</span>
            <span className="text-cv-muted">Crisp detail</span>
            <span className="text-sky-300 font-medium">250+</span>
            <span className="text-cv-muted">Very sharp</span>
          </div>
          <p className="text-[10px] text-cv-muted italic pt-0.5">
            Best used to compare similar shots of the same scene.
          </p>
        </div>
      }
    >
      <button
        type="button"
        aria-label="About sharpness score"
        className="text-cv-muted hover:text-cv-accent transition p-0.5 rounded-full"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
    </CvTooltip>
  );
}

export function SharpnessMeter({ sharpness }: { sharpness: number }) {
  const tier = getSharpnessTier(sharpness);
  return (
    <div className="p-2.5 rounded-xl bg-cv-bg border border-cv-border space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-cv-text">
          Focus / Sharpness
          <SharpnessHelpTrigger align="right" />
        </span>
        <span className={`font-semibold text-[10px] ${tier.toneCls}`}>
          {tier.label} <span className="font-mono text-cv-muted">({Math.round(sharpness)})</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-cv-elevated overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ${tier.barCls}`}
          style={{ width: `${tier.barPct}%` }}
        />
      </div>
    </div>
  );
}
