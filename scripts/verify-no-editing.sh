#!/usr/bin/env bash
set -euo pipefail

# Verify zero photo-editing APIs, components, or IPC commands exist.
PATTERN='crop_image|apply_filter|color_curve|lut_preset|raw_slider|edit_stack|retouch_brush|layer_blend|colorGrading|RAWSlider'

if grep -rnE "$PATTERN" crates/engine/src packages/contracts/src apps/desktop/src apps/desktop/src-tauri/src; then
  echo "ERROR: Forbidden photo-editing reference detected." >&2
  exit 1
fi

echo "OK: Zero photo-editing controls, routes, or IPC commands found."
