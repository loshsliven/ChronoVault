<#
.SYNOPSIS
  Packages ChronoVault as a drive-letter-independent Windows Portable Vault (/ChronoVault Portable/).
.DESCRIPTION
  Produces:
    /ChronoVault Portable/
      ChronoVault.exe
      vault.marker
      runtime/chronovault-cli.exe
      vault/rules.json
      vault/thumbs/
      vault/logs/
      Photos/
      PORTABLE_README.txt

  NOTES:
  - Zero photo-editing controls, routes, or IPC commands are permitted.
  - Unsigned Windows portable .exe builds may trigger Microsoft Defender SmartScreen
    ("More info" -> "Run anyway") until code-signed with an EV/OV certificate.
  - On read-only media (SD lock switch / read-only share), ChronoVault automatically
    falls back to catalog-only / no-move mode.
#>
[CmdletBinding()]
param(
  [string]$OutputDir = ".\ChronoVault Portable",
  [string]$DesktopExe = ".\apps\desktop\src-tauri\target\release\chronovault-desktop.exe",
  [string]$CliExe = ".\target\release\chronovault.exe",
  [switch]$Build
)

$ErrorActionPreference = "Stop"

Write-Host "==> ChronoVault Portable Packager" -ForegroundColor Cyan

# 1. Automated zero-editing guardrail check before packaging
$forbiddenPatterns = @(
  "crop_image", "apply_filter", "color_curve", "lut_preset",
  "raw_slider", "edit_stack", "retouch_brush", "layer_blend"
)
$scanRoots = @(".\crates\engine\src", ".\packages\contracts\src", ".\apps\desktop\src")
foreach ($root in $scanRoots) {
  if (Test-Path $root) {
    foreach ($pat in $forbiddenPatterns) {
      $hits = Get-ChildItem -Path $root -Recurse -File | Select-String -Pattern $pat -SimpleMatch
      if ($hits) {
        throw "GUARDRAIL VIOLATION: Found forbidden photo-editing token '$pat' in $root"
      }
    }
  }
}
Write-Host "    [OK] Zero photo-editing guardrails verified." -ForegroundColor Green

# 2. Optional release build step (requires Windows Rust/Tauri toolchain)
if ($Build) {
  Write-Host "==> Building frontend..." -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }

  Write-Host "==> Building chronovault CLI (release)..." -ForegroundColor Cyan
  cargo build --release -p chronovault-engine --bin chronovault
  if ($LASTEXITCODE -ne 0) { throw "cargo build CLI failed" }

  Write-Host "==> Building Tauri desktop binary (release)..." -ForegroundColor Cyan
  Push-Location ".\apps\desktop"
  try {
    npx tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
  } finally {
    Pop-Location
  }
}

# 3. Create /ChronoVault Portable/ layout
$dirs = @(
  $OutputDir,
  (Join-Path $OutputDir "runtime"),
  (Join-Path $OutputDir "vault"),
  (Join-Path $OutputDir "vault\thumbs"),
  (Join-Path $OutputDir "vault\logs"),
  (Join-Path $OutputDir "Photos")
)
foreach ($d in $dirs) {
  New-Item -ItemType Directory -Force -Path $d | Out-Null
}

# 4. Copy binaries if present
if (Test-Path $DesktopExe) {
  Copy-Item -Force $DesktopExe (Join-Path $OutputDir "ChronoVault.exe")
  Write-Host "    [OK] Copied ChronoVault.exe" -ForegroundColor Green
} else {
  Write-Warning "Desktop binary not found at $DesktopExe (run with -Build on Windows x64 or pass -DesktopExe)."
}

if (Test-Path $CliExe) {
  Copy-Item -Force $CliExe (Join-Path $OutputDir "runtime\chronovault-cli.exe")
  Write-Host "    [OK] Copied runtime\chronovault-cli.exe" -ForegroundColor Green
} else {
  Write-Warning "CLI binary not found at $CliExe (run with -Build or pass -CliExe)."
}

# 5. Copy vault.marker and rules.json (relative-path configuration only)
if (Test-Path ".\vault.marker") {
  Copy-Item -Force ".\vault.marker" (Join-Path $OutputDir "vault.marker")
} else {
  @'
{
  "product": "ChronoVault",
  "format_version": 1,
  "portable": true,
  "relative_media_root": "Photos",
  "quarantine_folder": "_Duplicates_Quarantine",
  "editing_enabled": false
}
'@ | Set-Content -Encoding UTF8 (Join-Path $OutputDir "vault.marker")
}

$rulesTarget = Join-Path $OutputDir "vault\rules.json"
if (-not (Test-Path $rulesTarget) -and (Test-Path ".\config\rules.example.json")) {
  Copy-Item ".\config\rules.example.json" $rulesTarget
}

# 6. Write portable handoff README (SmartScreen & read-only fallback notes)
@'
ChronoVault Portable Vault
==========================

Layout:
  ChronoVault.exe          Desktop launcher (relative-path vault mode, no registry writes)
  vault.marker             Auto-detection marker (survives E: -> Z: drive letter changes)
  runtime/                 Headless CLI helper (chronovault-cli.exe)
  vault/catalog.sqlite     SQLite WAL catalog (stores relative paths + sha256 + phash only)
  vault/rules.json         Editable auto-tag & auto-move ruleset
  vault/thumbs/            Bounded local thumbnail cache
  vault/logs/              Dry-run & commit audit logs (JSON/CSV)
  Photos/                  Drop media folders here

Safety Notes:
  - No photo editing features are included (organize, tag, sort, dedupe only).
  - Unsigned builds may show Windows SmartScreen ("More info" -> "Run anyway") until code-signed.
  - Read-only media (SD lock switch / network share) automatically enters catalog-only / no-move mode.
  - Always safely eject USB drives after closing ChronoVault to flush SQLite WAL cleanly.
'@ | Set-Content -Encoding UTF8 (Join-Path $OutputDir "PORTABLE_README.txt")

Write-Host "==> Portable vault scaffolded at $OutputDir" -ForegroundColor Green
