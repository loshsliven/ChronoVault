# ANTIGRAVITY_RUNBOOK.md — Cost-Effective, Token-Optimized Execution Guide for ChronoVault

## Purpose
This runbook is written for **Google Antigravity** when pointed directly at a folder containing the ChronoVault specs, manifests, contracts, and UI assets. It is engineered to:
1. **Minimize token burn and context thrashing** (strict read-once, bounded diffs, vertical slices, no re-reading binaries/GIFs).
2. **Enforce all portability & safety requirements** across **Linux Mint (build host)** and **Windows 10/11 PC + Portable Drives (test target)**.
3. **Preserve the zero-editing guardrail** (no photo editing, filters, crops, RAW sliders, or layers).

---

## Pre-Flight Folder Hygiene (Do Before Editing Code)
1. Treat `quarantine_pulse..gif` as a typo for `quarantine_pulse.gif`; if both exist, prefer `quarantine_pulse.gif` and ignore the double-dot file.
2. Do **not** inspect, transcribe, or re-encode `.gif`/`.png`/`.jpg` assets inside the workspace. Only reference their exact filenames in UI constants/components.
3. Read **only** these anchor files once at session start:
   - `ChronoVault_Prototype_Spec.md`
   - `MANIFEST.txt`
   - `FIXTURES_AND_IPC.md`
   - `ANTIGRAVITY_RUNBOOK.md` (this file)
   - If `ChronoVault_Antigravity_Pack.zip` is present alongside extracted files, ignore the `.zip` to avoid duplicate reads.

---

## Token-Optimization Protocol (Strict Rules)
- **Batching:** Plan all file creations/edits for a slice before writing. Avoid micro-edits across 10+ turns.
- **Targeted Context:** Never dump full `target/`, `node_modules/`, lockfiles, or SQLite WAL files into context. Use ripgrep/targeted line ranges when debugging.
- **Vertical Slices Only:** Complete Slice 1 -> Slice 2 -> Slice 3 -> Slice 4 -> Slice 5. Stop and report only failing tests if blocked.
- **No Speculative Refactors:** Do not add authentication, cloud sync, telemetry, or image-editing features.
- **Error-Driven Repair:** On compile/test failure, quote only the first 1-3 root-cause diagnostics and patch the exact file.

---

## Mandatory Engineering Standards (Portable + Edge Cases)

### 1. Media Formats & XMP Sidecar Policy
- **Supported ingestion:** JPEG, PNG, WebP, GIF; best-effort metadata/hash indexing for HEIC/HEIF and RAW (`.CR2`, `.NEF`, `.ARW`, `.DNG`) without crashing when a decoder lacks full raster support.
- **Sidecar default:** Write `.xmp` sidecars **only when explicitly enabled** (`sync_xmp: true` or export/sync action), never silently mutating originals on read-only media.

### 2. Portable Drive Cache & Flash-Wear Protection
- Store the canonical database at `/vault/catalog.sqlite` (WAL mode) with **relative paths only** (`/` separators; never `C:\`, `D:\`, `/media/`, `/mnt/`).
- Support a **cache location override**:
  - Default portable mode: bounded `/vault/thumbs/` cache (e.g., max size cap + LRU eviction).
  - PC/fast-drive mode: optional local OS cache directory to avoid flash wear and slow random I/O on USB sticks/HDDs.

### 3. SQLite WAL & Unplug/Power-Loss Safety
- Open SQLite with `PRAGMA foreign_keys = ON;`, `PRAGMA busy_timeout = 5000;`, and safe WAL checkpointing on mount/close.
- Release write locks promptly; on startup after an unclean unplug, run integrity/recovery checks and surface a non-fatal status banner if journal replay occurred.
- Every batch move/quarantine must write an audit record under `/vault/logs/` and support `undo_last_run`.

### 4. Windows Path Sanitization, Collisions & SmartScreen Readiness
- Sanitize template-generated folder/file names against Windows invalid characters (`<>:"|?*`), trailing dots/spaces, reserved names (`CON`, `PRN`, `AUX`, `NUL`), and long-path risks.
- Detect case-insensitive collisions (`IMG_001.JPG` vs `img_001.jpg`) during `run_dry_run`.
- Include a `vault.marker` (or `ChronoVault.vault.json`) at the vault root for drive-letter-independent auto-detection (`E:`, `F:`, `Z:`).
- Document a **read-only fallback** (`catalog-only / no move`) for SD cards/shares, and note that unsigned Windows portable `.exe` builds may trigger SmartScreen until code-signed.

---

## Step-by-Step Execution Slices (One-Shot Build)

### Slice 1 — Core Engine & Fixtures (Rust Workspace)
1. Create `crates/engine` with SQLite schema (`db/schema.sql` equivalent), `sha256` + `phash` scanner, FTS5 search, tag-only / move / hybrid rule evaluator, deduplication grouping, and atomic move + rollback journal.
2. Add `tests/fixtures/` from `FIXTURES_AND_IPC.md` (including exact duplicate, near-duplicate, `receipt_2026_01.jpg`, untagged file, corrupt placeholder, and `expected_dry_run.json`).
3. Run `cargo test --workspace`. Fix only failures.

### Slice 2 — Shared Contracts & Tauri IPC
1. Create `packages/contracts/src/types.ts` matching all IPC commands in `FIXTURES_AND_IPC.md` (`mount_vault`, `scan_vault`, `search_photos`, `set_photo_tags`, `run_dry_run`, `apply_sort_plan`, `undo_last_run`, `find_duplicates`, `quarantine_photos`).
2. Wire Tauri v2 command handlers with the standard JSON error shape.

### Slice 3 — Eagle-Inspired Desktop UI (No Editing Controls)
1. Build `apps/desktop` (React + Vite + Tailwind) with collapsible left rail (*All Photos*, *Untagged*, *Inbox*, *Folders*, *Tags*, *Smart Views*, *Vault Mount*), virtualized grid, Gmail-style multi-tag chip editor, `Ctrl+K` palette, dry-run diff modal, and undo/quarantine actions.
2. Wire asset filenames from `MANIFEST.txt` via a single `src/assets/assetMap.ts` module (with `placeholder_fallback.png` fallback).
3. Run `npm run build`.

### Slice 4 — Portable Packaging & Windows Handoff
1. Add `scripts/package-portable.ps1` (and Linux build notes) to produce `/PortableVault/` with relative-path vault layout, `rules.json`, `logs/`, and `vault.marker`.
2. Verify zero photo-editing routes, components, or IPC commands exist.

### Slice 5 — Final Verification Report
Output a concise completion summary containing:
- Exact commands run & pass/fail status
- Known limitations (e.g., RAW/HEIC decoding notes, unsigned SmartScreen note)
- Manual Windows USB/drive-letter test checklist (`E:` -> `Z:` mount, unplug recovery, dry-run -> apply -> undo)
