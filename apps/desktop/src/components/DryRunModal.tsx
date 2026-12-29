import type { DryRunReport } from '@chronovault/contracts';
import { CheckCircle2, FileJson, FileSpreadsheet, X } from 'lucide-react';
import { useState } from 'react';
import { ASSETS } from '../assets/assetMap';
import { GifAsset } from './GifAsset';
import { CvDisclosure, CvSwitch } from './ui/StudioControls';

interface DryRunModalProps {
  report: DryRunReport;
  applying: boolean;
  readOnly: boolean;
  onApply: (runId: string, confirmMoves: boolean) => void;
  onClose: () => void;
}

export function DryRunModal({ report, applying, readOnly, onApply, onClose }: DryRunModalProps) {
  const [confirmMoves, setConfirmMoves] = useState(false);
  const hasMoves = report.moves.some((m) => m.fromRelPath !== m.toRelPath);

  const jsonPreview = JSON.stringify(
    { runId: report.runId, dryRun: report.dryRun, mode: report.mode, moves: report.moves },
    null,
    2,
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-cv-panel border border-cv-border rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-cv-border flex items-center justify-between bg-cv-rail">
          <div className="flex items-center gap-3">
            <GifAsset
              src={applying ? ASSETS.clusterConverge : ASSETS.dryRunSync}
              alt="Dry-Run Diff"
              className="w-11 h-11 rounded-lg object-cover border border-cv-border"
            />
            <div>
              <h2 className="text-sm font-semibold">
                {hasMoves ? `Dry-Run Preview (${report.mode})` : 'Preview Auto-Tag Rules'}
              </h2>
              <div className="text-[11px] font-mono text-cv-muted">
                run_id: {report.runId} · {hasMoves ? 'zero disk mutations yet' : 'tags & marks only — files never move'}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-cv-muted hover:text-cv-text hover:bg-cv-elevated"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {report.conflicts.length > 0 && (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/40">
              <img
                src={ASSETS.conflictBanner}
                alt="Conflict warning"
                className="w-12 h-10 object-cover rounded-md shrink-0"
              />
              <div>
                <div className="font-semibold text-rose-300">
                  {report.conflicts.length} conflict(s) detected
                </div>
                <div className="text-[11px] text-rose-200/80">
                  {report.conflicts.map((c) => `${c.relPath}: ${c.reason}`).join(' · ')}
                </div>
              </div>
            </div>
          )}

          {report.moves.length === 0 ? (
            <div className="p-8 text-center text-cv-muted border border-dashed border-cv-border rounded-xl">
              <CheckCircle2 className="w-7 h-7 mx-auto mb-2 text-emerald-400" />
              <div className="font-medium text-cv-text">Vault already matches active rules</div>
              <p className="mt-1">No moves or tag updates planned.</p>
            </div>
          ) : (
            <div className="border border-cv-border rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-cv-rail text-[10px] uppercase tracking-wider text-cv-muted">
                  <tr>
                    <th className="py-2 px-3">{hasMoves ? 'From (relative)' : 'Photo'}</th>
                    {hasMoves && <th className="py-2 px-3">To (relative)</th>}
                    <th className="py-2 px-3">{hasMoves ? 'Tags' : 'Tags, Colors & Flags'}</th>
                    {hasMoves && <th className="py-2 px-3">Collision</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-cv-border font-mono text-[11px]">
                  {report.moves.map((m) => (
                    <tr key={`${m.photoId}-${m.toRelPath}`} className="hover:bg-cv-elevated/40">
                      <td className="py-2 px-3 break-all">{m.fromRelPath}</td>
                      {hasMoves && <td className="py-2 px-3 text-emerald-300 break-all">{m.toRelPath}</td>}
                      <td className="py-2 px-3 font-sans">
                        <div className="flex flex-wrap gap-1">
                          {m.addTags.map((t) => (
                            <span key={t} className="px-1.5 py-0.5 rounded bg-cv-accent/20 text-cv-accent text-[10px]">{t}</span>
                          ))}
                          {m.setColor && m.setColor !== 'none' && (
                            <span className="px-1.5 py-0.5 rounded bg-cv-elevated text-[10px] capitalize">Color: {m.setColor}</span>
                          )}
                          {m.setFlag && (
                            <span className="px-1.5 py-0.5 rounded bg-cv-elevated text-[10px] capitalize">Flag: {m.setFlag}</span>
                          )}
                          {m.setRating !== undefined && m.setRating !== null && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                              {m.setRating > 0 ? '❤️ Favorite' : 'Unfavorite'}
                            </span>
                          )}
                          {!m.addTags.length && !m.setColor && !m.setFlag && (m.setRating === undefined || m.setRating === null) && '—'}
                        </div>
                      </td>
                      {hasMoves && (
                        <td className="py-2 px-3 font-sans">
                          {m.collisionResolved ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                              Suffixed
                            </span>
                          ) : (
                            <span className="text-cv-muted">OK</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Audit output paths & JSON preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-cv-bg border border-cv-border font-mono truncate">
              <FileJson className="w-4 h-4 text-cv-accent shrink-0" />
              <span className="truncate">{report.auditJsonPath ?? 'JSON audit (read-only)'}</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-cv-bg border border-cv-border font-mono truncate">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{report.auditCsvPath ?? 'CSV audit (read-only)'}</span>
            </div>
          </div>

          <CvDisclosure title="Inspect raw JSON audit diff">
            <pre className="mt-1 text-[10px] font-mono overflow-x-auto text-cv-muted max-h-40">
              {jsonPreview}
            </pre>
          </CvDisclosure>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-cv-border bg-cv-rail flex flex-wrap items-center justify-between gap-3 text-xs">
          {hasMoves ? (
            <div className="flex items-center gap-2 text-cv-text">
              <CvSwitch
                size="sm"
                checked={confirmMoves}
                disabled={readOnly}
                onChange={setConfirmMoves}
                ariaLabel="Confirm atomic file moves"
              />
              <span>Confirm atomic file moves (rollback journal enabled)</span>
            </div>
          ) : (
            <span className="text-cv-muted">Tag-only update (no files will be moved).</span>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-cv-elevated border border-cv-border hover:border-cv-muted"
            >
              Cancel
            </button>
            <button
              onClick={() => onApply(report.runId, hasMoves ? confirmMoves : true)}
              disabled={
                readOnly ||
                applying ||
                report.moves.length === 0 ||
                (hasMoves && !confirmMoves)
              }
              className="px-3.5 py-1.5 rounded-lg bg-cv-accent text-white font-semibold hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {applying ? 'Applying...' : hasMoves ? 'Apply Sort Plan' : 'Apply Tags & Marks'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
