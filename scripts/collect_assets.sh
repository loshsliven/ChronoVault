#!/usr/bin/env bash
set -euo pipefail
TARGET_ASSETS="${1:-./assets}"
mkdir -p "$TARGET_ASSETS"

FILES=(
  "cluster_converge.gif"
  "Code_Generated_Image.png"
  "Code_Generated_Image (1).png"
  "dedupe_sweep.gif"
  "drive_mount.gif"
  "dry_run_sync.gif"
  "export_done.gif"
  "export_done.png"
  "Gemini_Generated_Gif_0d4897feac9e1aaf.gif"
  "Gemini_Generated_Image_0d4897feac9e1aaf.png"
  "journal_revert.gif"
  "ocr_sweep.gif"
  "placeholder_fallback.png"
  "quarantine_pulse.gif"
  "undo_shield.png"
)

for f in "${FILES[@]}"; do
  if [ -f "./$f" ]; then
    cp -f "./$f" "$TARGET_ASSETS/$f"
  fi
done

# Normalize known typos if present
[ -f "./quarantine_pulse..gif" ] && [ ! -f "$TARGET_ASSETS/quarantine_pulse.gif" ] && cp -f "./quarantine_pulse..gif" "$TARGET_ASSETS/quarantine_pulse.gif"
[ -f "./quarantine_pulsegif" ] && [ ! -f "$TARGET_ASSETS/quarantine_pulse.gif" ] && cp -f "./quarantine_pulsegif" "$TARGET_ASSETS/quarantine_pulse.gif"

echo "Missing assets (copy manually if needed):"
for f in "${FILES[@]}"; do
  [ -f "$TARGET_ASSETS/$f" ] || echo "  - $f"
done
