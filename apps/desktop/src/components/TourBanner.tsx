import { CheckCircle2, Circle, Download, Link2, Wand2, X } from 'lucide-react';

interface TourBannerProps {
  hasPhotos: boolean;
  hasCurated: boolean;
  hasExported: boolean;
  onStepAdd: () => void;
  onStepRules: () => void;
  onStepExport: () => void;
  onDismiss: () => void;
}

export function TourBanner({
  hasPhotos,
  hasCurated,
  hasExported,
  onStepAdd,
  onStepRules,
  onStepExport,
  onDismiss,
}: TourBannerProps) {
  const steps = [
    {
      done: hasPhotos,
      label: '1. Link Photo Folders',
      hint: 'Index in place — 0 files copied',
      onClick: onStepAdd,
      icon: Link2,
    },
    {
      done: hasCurated,
      label: '2. Tag, Mark & Auto-Tag',
      hint: 'Favorite (F), Keep (P), Tag & Smart Rules',
      onClick: onStepRules,
      icon: Wand2,
    },
    {
      done: hasExported,
      label: '3. Export Selection',
      hint: 'Copy tagged or favorite photos to any folder',
      onClick: onStepExport,
      icon: Download,
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="px-3 py-2 bg-cv-rail/80 border-b border-cv-border flex flex-wrap items-center gap-2 text-[11px]">
      <span className="font-semibold text-cv-accent mr-1 shrink-0">
        Quick Start ({doneCount}/3)
      </span>
      <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.label}
              onClick={s.onClick}
              title={s.hint}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition ${
                s.done
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                  : 'bg-cv-panel border-cv-border text-cv-text hover:border-cv-accent'
              }`}
            >
              {s.done ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Circle className="w-3.5 h-3.5 shrink-0 text-cv-muted" />
              )}
              <Icon className="w-3 h-3 shrink-0 opacity-75" />
              <span className="font-medium whitespace-nowrap">{s.label}</span>
            </button>
          );
        })}
      </div>
      <button
        onClick={onDismiss}
        title="Hide Quick Start banner (re-enable anytime in Settings)"
        className="p-1 rounded hover:bg-cv-elevated text-cv-muted hover:text-cv-text shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
