#!/usr/bin/env bash
set -euo pipefail

# Builds a standalone Linux AppImage into "Linux desktop/ChronoVault.AppImage".
#
# One-time prerequisite on Ubuntu 24.04 / Linux Mint 22:
#   sudo apt update && sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsoup-3.0-dev

export PATH="$HOME/.cargo/bin:/home/loshkotel/.local/node/bin:$PATH"
WS="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$WS/Linux desktop"
mkdir -p "$OUT_DIR"

if ! pkg-config --exists webkit2gtk-4.1 gtk+-3.0; then
  echo "ERROR: Missing Linux Tauri dev headers." >&2
  echo "Run: sudo apt update && sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsoup-3.0-dev" >&2
  exit 1
fi

echo "==> 1. Building frontend & verifying zero-editing guardrails..."
(cd "$WS" && npm run build && bash scripts/verify-no-editing.sh)

echo "==> 1b. Building Linux headless CLI helper..."
(cd "$WS" && cargo build --release --bin chronovault)
mkdir -p "$WS/ChronoVault Portable/runtime"
cp -f "$WS/target/release/chronovault" "$WS/ChronoVault Portable/runtime/chronovault-cli-linux"
chmod +x "$WS/ChronoVault Portable/runtime/chronovault-cli-linux"

echo "==> 2. Building Tauri v2 AppImage..."
touch "$WS/apps/desktop/src-tauri/src/lib.rs"
(cd "$WS/apps/desktop" && npx --yes @tauri-apps/cli@2 build --bundles appimage)

APPIMAGE_SRC="$(ls -1 "$WS/apps/desktop/src-tauri/target/release/bundle/appimage/"*.AppImage | head -n 1)"
cp -f "$APPIMAGE_SRC" "$OUT_DIR/ChronoVault.AppImage"
chmod +x "$OUT_DIR/ChronoVault.AppImage"

echo "==> DONE! AppImage ready at: $OUT_DIR/ChronoVault.AppImage"
ls -lh "$OUT_DIR/ChronoVault.AppImage"
