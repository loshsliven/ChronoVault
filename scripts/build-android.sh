#!/usr/bin/env bash
set -euo pipefail

# Builds an installable Android APK for ChronoVault (arm64-v8a by default).
# Usage:
#   bash scripts/build-android.sh           # arm64-v8a (modern Android phones/tablets)
#   bash scripts/build-android.sh universal # arm64-v8a + armeabi-v7a

WS="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.cargo/bin:/home/loshkotel/.local/node/bin:$PATH"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

if [ -z "${NDK_HOME:-}" ]; then
  NDK_DIR="$(ls -1d "$ANDROID_HOME/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -z "$NDK_DIR" ]; then
    echo "ERROR: Android NDK not found under $ANDROID_HOME/ndk" >&2
    exit 1
  fi
  export NDK_HOME="$NDK_DIR"
fi

if [ -z "${JAVA_HOME:-}" ]; then
  export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(which java)")")")"
fi

VER="$(node -e "console.log(require('$WS/apps/desktop/src-tauri/tauri.conf.json').version)")"
MODE="${1:-universal}"

echo "==> ChronoVault Android Build (v$VER, mode=$MODE)"
echo "    ANDROID_HOME=$ANDROID_HOME"
echo "    NDK_HOME=$NDK_HOME"
echo "    JAVA_HOME=$JAVA_HOME"

echo "==> 1. Building frontend & verifying zero-editing guardrails..."
(cd "$WS" && npm run build && bash scripts/verify-no-editing.sh)

echo "==> 2. Building Tauri v2 Android APK..."
cd "$WS/apps/desktop"
if [ "$MODE" = "aarch64" ]; then
  npx --yes @tauri-apps/cli@2 android build --apk --target aarch64
  APK_SRC="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*release*.apk' | head -n 1 || true)"
  OUT_NAME="ChronoVault-v${VER}-android-arm64.apk"
else
  npx --yes @tauri-apps/cli@2 android build --apk --target aarch64 --target armv7
  APK_SRC="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*release*.apk' | head -n 1 || true)"
  OUT_NAME="ChronoVault-v${VER}-android-arm64.apk"
fi

if [ -z "${APK_SRC:-}" ] || [ ! -f "$APK_SRC" ]; then
  echo "ERROR: Built APK not found under src-tauri/gen/android/app/build/outputs/apk/" >&2
  find src-tauri/gen/android/app/build/outputs/apk -maxdepth 4 -type f 2>/dev/null || true
  exit 1
fi

mkdir -p "$WS/release"
OUT_PATH="$WS/release/$OUT_NAME"
cp -f "$APK_SRC" "$OUT_PATH"
(cd "$WS/release" && sha256sum "$OUT_NAME" > SHA256-android.txt)

echo "==> DONE! Android APK ready at: $OUT_PATH"
ls -lh "$OUT_PATH"
cat "$WS/release/SHA256-android.txt"
