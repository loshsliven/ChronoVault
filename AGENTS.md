# Antigravity Build Rules — ChronoVault

## Objective
Build **ChronoVault**, a lightweight Windows desktop & portable photo-organization app combining Eagle-style visual UX (collapsible sidebar, command palette, fast multi-tag search) with digiKam-style folder/metadata discipline (dry-run auto-sort, atomic moves, deduplication, portable relative-path vaults). **NO photo editing features.**

## Stack Decision (Locked for Token Efficiency)
- **Backend / Engine:** Rust workspace (`engine` crate + `cli` binary) using `rusqlite` (WAL mode, FTS5), `sha2`, `image` + perceptual hash, `serde`/`serde_json`, `walkdir`.
- **Frontend:** TypeScript + React + Vite + Tailwind CSS (virtualized grid, Eagle-inspired left rail, `Ctrl+K` palette).
- **Desktop Shell:** Tauri v2 (single binary target for Windows installer + portable side-by-side folder layout).

## Non-Negotiable Constraints
1. **No Editing UI/Code:** Do not add crops, filters, curves, RAW sliders, layers, or undo-edit stacks.
2. **Drive-Letter Independence:** Never persist `C:\` or `D:\` paths in `catalog.sqlite`. Always store `vault_relative_path` + `sha256` + `phash` and resolve root at mount time.
3. **Dry-Run First:** Every batch move/quarantine operation must support `dry_run: true` and emit a JSON/CSV audit log before mutating disk.
4. **Atomic Moves & Rollback:** Stage moves in a transaction; on I/O failure, roll back completed steps and report conflicts.
5. **Token-Saving Execution:**
   - Implement vertical slices in order: (1) DB + scanner + dry-run CLI, (2) Tauri IPC commands, (3) Eagle-style shell + tag bar, (4) Dedupe + portable mount.
   - Reuse shared types in `packages/contracts`.
   - Do not regenerate/alter files in `assets/` unless wiring them into the UI.
6. **Automatic GAS Release Sync:** Whenever ChronoVault (`ChronoVault.exe` or portable assets) is updated to a new version:
   - Bump `version` in `apps/desktop/src-tauri/tauri.conf.json`.
   - Rebuild `ChronoVault Portable/ChronoVault.exe` and run `bash scripts/package-release.sh <VERSION>`.
   - Once Linux GTK/WebKit dev headers are installed, also run `bash scripts/build-linux.sh` so `Linux desktop/ChronoVault.AppImage` stays on the same version as Windows.
   - Update the live Google Drive zip in place (`gdrive mutate update 102wzaQ-bkA1pr8miWP2YcGOu-9P4hyPP release/ChronoVault-Portable-v<VERSION>-win-x64.zip` + rename to the new version).
   - Update `VERSION`, `SHA256`, `SIZE_BYTES_FALLBACK`, cache key, and the Changelog entry in `site/gas/Code.gs` + `site/gas/Index.html`, push to Apps Script (`13L267GmehrinAmR_hZtirKg2lw7NuhJ7hJf4oDIvUSK-kvzoz-F4dW8I`), run `clearCache()`, and deploy a new Web App version.

## Verification Gates
- `cargo test --workspace` passes with zero warnings on core engine tests.
- `npm run build` succeeds in the frontend package.
- Headless CLI dry-run on a temp fixture directory produces expected move plan & collision suffixes without modifying source files.
