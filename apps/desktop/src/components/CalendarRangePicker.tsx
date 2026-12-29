import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';

interface CalendarRangePickerProps {
  dateFrom: string | null;
  dateTo: string | null;
  activeDates?: string[];
  availableYears?: number[];
  compact?: boolean;
  onChange: (from: string | null, to: string | null) => void;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateRangeLabel(from: string | null, to: string | null): string {
  if (!from && !to) return 'All Dates';
  if (from && !to) return `From ${from}`;
  if (!from && to) return `Up to ${to}`;
  if (from === to) return from ?? 'All Dates';
  return `${from} → ${to}`;
}

export function CalendarRangePicker({
  dateFrom,
  dateTo,
  activeDates = [],
  availableYears = [],
  compact = false,
  onChange,
}: CalendarRangePickerProps) {
  const initialDate = useMemo(() => {
    const ref = dateTo || dateFrom || activeDates[activeDates.length - 1];
    if (ref && /^\d{4}-\d{2}/.test(ref)) {
      const y = Number(ref.slice(0, 4));
      const m = Number(ref.slice(5, 7)) - 1;
      if (y >= 1970 && y <= 2100 && m >= 0 && m <= 11) {
        return { year: y, month: m };
      }
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, []);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const activeDateSet = useMemo(() => new Set(activeDates), [activeDates]);
  const monthHasMedia = useMemo(() => {
    const set = new Set<string>();
    for (const d of activeDates) {
      if (d.length >= 7) set.add(d.slice(0, 7));
    }
    return set;
  }, [activeDates]);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    // Shift Sunday=0 to Monday=0..Sunday=6
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      out.push({ iso, day });
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const handleDayClick = (iso: string) => {
    if (!dateFrom || (dateFrom && dateTo)) {
      onChange(iso, null);
    } else if (iso < dateFrom) {
      onChange(iso, dateFrom);
    } else {
      onChange(dateFrom, iso);
    }
  };

  const applyPreset = (kind: 'all' | 'this_month' | 'last_3m' | 'this_year' | 'last_year') => {
    const now = new Date();
    if (kind === 'all') {
      onChange(null, null);
      return;
    }
    if (kind === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setViewYear(now.getFullYear());
      setViewMonth(now.getMonth());
      onChange(toIsoDate(start), toIsoDate(end));
      return;
    }
    if (kind === 'last_3m') {
      const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setViewYear(now.getFullYear());
      setViewMonth(now.getMonth());
      onChange(toIsoDate(start), toIsoDate(end));
      return;
    }
    if (kind === 'this_year') {
      const y = now.getFullYear();
      setViewYear(y);
      onChange(`${y}-01-01`, `${y}-12-31`);
      return;
    }
    const y = now.getFullYear() - 1;
    setViewYear(y);
    onChange(`${y}-01-01`, `${y}-12-31`);
  };

  // Determine visual preview range while picking second date
  const rangeStart = dateFrom && !dateTo && hoverDate && hoverDate < dateFrom ? hoverDate : dateFrom;
  const rangeEnd = dateTo ?? (dateFrom && hoverDate ? (hoverDate < dateFrom ? dateFrom : hoverDate) : dateFrom);
  const currentMonthKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  return (
    <div
      className={`rounded-xl border border-cv-border bg-cv-bg/90 ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'} text-xs select-none`}
    >
      {/* Presets + Active Range Pill */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'all', label: 'All Dates' },
              { id: 'this_month', label: 'This Month' },
              { id: 'last_3m', label: 'Last 3M' },
              { id: 'this_year', label: 'This Year' },
              { id: 'last_year', label: 'Last Year' },
            ] as const
          ).map((p) => {
            const active = p.id === 'all' && !dateFrom && !dateTo;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition ${
                  active
                    ? 'bg-cv-accent/20 border-cv-accent/50 text-cv-accent'
                    : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text hover:border-cv-accent/40'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {(dateFrom || dateTo) && (
          <button
            type="button"
            onClick={() => onChange(null, null)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cv-accent/15 border border-cv-accent/40 text-cv-accent text-[10px] font-semibold hover:bg-cv-accent/25 transition"
          >
            <Calendar className="w-2.5 h-2.5" />
            <span>{formatDateRangeLabel(dateFrom, dateTo)}</span>
            <X className="w-2.5 h-2.5" />
          </button>
        )}
      </div>

      {/* Quick Year Jump Pills */}
      {availableYears.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-cv-muted mr-0.5">Years:</span>
          {availableYears.slice(0, 10).map((y) => {
            const active = dateFrom === `${y}-01-01` && dateTo === `${y}-12-31`;
            return (
              <button
                key={y}
                type="button"
                onClick={() => {
                  setViewYear(y);
                  onChange(`${y}-01-01`, `${y}-12-31`);
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition ${
                  active
                    ? 'bg-cv-accent text-white border-cv-accent font-semibold'
                    : 'bg-cv-panel border-cv-border text-cv-muted hover:text-cv-text'
                }`}
              >
                {y}
              </button>
            );
          })}
        </div>
      )}

      {/* Month Navigator */}
      <div className="flex items-center justify-between pt-0.5">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="p-1 rounded-lg hover:bg-cv-elevated text-cv-muted hover:text-cv-text transition"
          title="Previous month"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cv-text">
          <span>{MONTHS[viewMonth]} {viewYear}</span>
          {monthHasMedia.has(currentMonthKey) && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="This month has matching media" />
          )}
        </div>

        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="p-1 rounded-lg hover:bg-cv-elevated text-cv-muted hover:text-cv-text transition"
          title="Next month"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Day Grid */}
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w) => (
          <div key={w} className="text-[9px] font-semibold text-cv-muted py-0.5">
            {w}
          </div>
        ))}
        {cells.map((cell, idx) => {
          if (!cell) return <div key={`e-${idx}`} />;
          const isStart = cell.iso === dateFrom;
          const isEnd = cell.iso === dateTo;
          const inRange = Boolean(rangeStart && rangeEnd && cell.iso >= rangeStart && cell.iso <= rangeEnd);
          const hasMedia = activeDateSet.has(cell.iso);
          return (
            <button
              key={cell.iso}
              type="button"
              onClick={() => handleDayClick(cell.iso)}
              onMouseEnter={() => setHoverDate(cell.iso)}
              onMouseLeave={() => setHoverDate(null)}
              className={`relative h-7 rounded-md text-[11px] font-mono transition flex flex-col items-center justify-center ${
                isStart || isEnd
                  ? 'bg-cv-accent text-white font-bold shadow-sm scale-[1.03]'
                  : inRange
                    ? 'bg-cv-accent/20 text-cv-text font-medium'
                    : hasMedia
                      ? 'bg-cv-panel/80 text-cv-text hover:bg-cv-elevated font-semibold'
                      : 'text-cv-muted/65 hover:bg-cv-elevated hover:text-cv-text'
              }`}
              title={hasMedia ? `${cell.iso} · has matching media` : cell.iso}
            >
              <span>{cell.day}</span>
              {hasMedia && (
                <span
                  className={`absolute bottom-0.5 w-1 h-1 rounded-full ${
                    isStart || isEnd ? 'bg-white' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="text-[10px] text-cv-muted flex items-center justify-between pt-0.5">
        <span>
          {!dateFrom
            ? 'Click a start date, then an end date'
            : !dateTo
              ? 'Now click an end date (or same day)'
              : `${dateFrom} to ${dateTo}`}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Has media
        </span>
      </div>
    </div>
  );
}
