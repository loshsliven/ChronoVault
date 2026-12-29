#!/usr/bin/env bash
# Builds a clean, shareable ChronoVault Portable release zip for the public download page.
#
#   bash scripts/package-release.sh [VERSION]
#
# Output (release/):
#   ChronoVault-Portable-v<VERSION>-win-x64.zip
#   SHA256SUMS.txt
#   release.json        -> paste sha256/size into site/gas/Code.gs CONFIG (or let Drive metadata fill size/date)
#
# Guarantees:
#   - Zero photo-editing guardrail check runs first.
#   - NO personal data ships: catalog.sqlite*, thumbs.sqlite*, linked_folders.json, backups/, logs and
#     thumbnail caches are excluded. The vault skeleton is rebuilt empty.
#   - Source "ChronoVault Portable/" folder is never modified.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-2.8.1}"
SRC="$ROOT/ChronoVault Portable"
OUT="$ROOT/release"
NAME="ChronoVault-Portable-v${VERSION}-win-x64"
STAGE="$(mktemp -d)"
PKG="$STAGE/ChronoVault Portable"
trap 'rm -rf "$STAGE"' EXIT

echo "==> ChronoVault release packager (v$VERSION)"

[[ -f "$SRC/ChronoVault.exe" ]] || { echo "ERROR: $SRC/ChronoVault.exe not found. Build the portable app first." >&2; exit 1; }

if [[ -x "$ROOT/scripts/verify-no-editing.sh" || -f "$ROOT/scripts/verify-no-editing.sh" ]]; then
  bash "$ROOT/scripts/verify-no-editing.sh"
fi

mkdir -p "$PKG/runtime" "$PKG/vault/logs" "$PKG/vault/thumbs" "$PKG/Photos" "$OUT"

cp "$SRC/ChronoVault.exe" "$PKG/"
[[ -f "$SRC/runtime/chronovault-cli.exe" ]] && cp "$SRC/runtime/chronovault-cli.exe" "$PKG/runtime/"
cp "$SRC/vault.marker" "$PKG/" 2>/dev/null || cp "$ROOT/vault.marker" "$PKG/"
cp "$SRC/PORTABLE_README.txt" "$PKG/"
if [[ -f "$SRC/vault/rules.json" ]]; then cp "$SRC/vault/rules.json" "$PKG/vault/";
elif [[ -f "$ROOT/config/rules.example.json" ]]; then cp "$ROOT/config/rules.example.json" "$PKG/vault/rules.json"; fi

# Keep empty folders inside the zip (some unzip tools drop truly empty dirs).
printf 'Drop or link your photo folders here.\n' > "$PKG/Photos/README.txt"
printf 'Dry-run & audit logs are written here.\n' > "$PKG/vault/logs/README.txt"
printf 'Thumbnail cache (auto-generated).\n' > "$PKG/vault/thumbs/README.txt"

# Personal-data leak guard.
if find "$PKG" \( -name 'catalog.sqlite*' -o -name 'thumbs.sqlite*' -o -name 'linked_folders.json' -o -name 'backups' \) | grep -q .; then
  echo "ERROR: personal vault data detected in staging; aborting." >&2; exit 1
fi

ZIP="$OUT/$NAME.zip"
rm -f "$ZIP"
( cd "$STAGE" && zip -qr -9 -X "$ZIP" "ChronoVault Portable" )

SHA="$(sha256sum "$ZIP" | awk '{print $1}')"
SIZE="$(stat -c %s "$ZIP")"
DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "$SHA  $NAME.zip" > "$OUT/SHA256SUMS.txt"
cat > "$OUT/release.json" <<JSON
{
  "product": "ChronoVault",
  "version": "$VERSION",
  "platform": "win-x64",
  "file": "$NAME.zip",
  "size_bytes": $SIZE,
  "sha256": "$SHA",
  "built_at": "$DATE"
}
JSON

echo "    [OK] $ZIP"
echo "    size   : $(numfmt --to=iec --suffix=B "$SIZE")"
echo "    sha256 : $SHA"
echo "==> Next: upload the zip to Google Drive (Anyone with the link), then paste its file ID + sha256 into site/gas/Code.gs"
