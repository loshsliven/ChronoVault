/**
 * Canonical asset map synced with MANIFEST.txt and FIXTURES_AND_IPC.md Section 4.
 * All files are served verbatim from /assets/ without transcoding or alteration.
 */
export const ASSETS = {
  clusterConverge: '/assets/cluster_converge.gif',
  emptySearch: '/assets/Code_Generated_Image.png',
  conflictBanner: '/assets/Code_Generated_Image%20(1).png',
  dedupeSweep: '/assets/dedupe_sweep.gif',
  driveMount: '/assets/drive_mount.gif',
  dryRunSync: '/assets/dry_run_sync.gif',
  exportDoneGif: '/assets/export_done.gif',
  exportDonePng: '/assets/export_done.png',
  watcherPulseGif: '/assets/Gemini_Generated_Gif_0d4897feac9e1aaf.gif',
  watcherPulsePng: '/assets/Gemini_Generated_Image_0d4897feac9e1aaf.png',
  journalRevert: '/assets/journal_revert.gif',
  ocrSweep: '/assets/ocr_sweep.gif',
  placeholderFallback: '/assets/placeholder_fallback.png',
  quarantinePulse: '/assets/quarantine_pulse.gif',
  undoShield: '/assets/undo_shield.png',
} as const;

export function handleImgFallback(e: React.SyntheticEvent<HTMLImageElement>): void {
  const target = e.currentTarget;
  if (!target.dataset.fallbackApplied) {
    target.dataset.fallbackApplied = '1';
    target.src = ASSETS.placeholderFallback;
  }
}
