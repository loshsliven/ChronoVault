# ChronoVault — Test Fixtures, Tauri IPC Contract & Cross-Platform Build Guide

**Build Host:** Linux Mint (Antigravity / Rust + Tauri v2 + React/Vite)  
**Test Target:** Windows 10/11 (x64) + Portable External Drives (USB / SSD / HDD, PC & Portable Vaults)

---

## 1. Cross-Platform & Portable Drive Rules (Linux Mint -> Windows)

1. **Relative Vault Paths Only:** Never store `C:\`, `D:\`, `/media/...`, or `/mnt/...` in `catalog.sqlite`. Store `rel_path` using forward slashes (`/`) relative to `vault_root` (e.g., `Photos/2026/01/receipt.jpg`) and normalize at the OS boundary.
2. **Portable Vault Marker:** Place a `vault.marker` (or `ChronoVault.vault.json`) at the root of any portable library so the app can auto-detect the vault regardless of Windows drive letter (`E:`, `F:`, `G:`) or Linux mount point.
3. **Filesystem Safety (exFAT / FAT32 / NTFS / ext4):**
   - Avoid NTFS-only ADS (Alternate Data Streams) as the primary tag store; keep `catalog.sqlite` (WAL mode) as the source of truth.
   - Support optional `.xmp` sidecars for portable interoperability without failing on read-only media.
   - Handle case-insensitive collisions (`IMG_001.JPG` vs `img_001.jpg`) during dry-runs so Windows moves never silently overwrite.
4. **Dual-Mode Behavior:**
   - **Tag-Only Mode:** Mutates `photo_tags` (and optional `.xmp`), leaves `rel_path` untouched.
   - **Folder-Move Mode:** Stages atomic moves under `vault_relative_media_root` with collision suffixes (`_1`, `_2`, or short hash).
   - **Hybrid Mode:** Moves incoming files into date/rule folders and attaches Gmail-style multi-tags.
5. **No Editing Scope:** Reject or omit any crop, filter, LUT, RAW-development, or layer APIs.

---

## 2. Test Fixtures Checklist (`tests/fixtures/`)

Create these deterministic fixtures before running `cargo test --workspace`:

| Fixture File | Purpose | Expected Behavior |
| :--- | :--- | :--- |
| `inbox/receipt_2026_01.jpg` | Rule match test | Matches `rule-receipts-2026` (`Receipts`, `2026`, `Tax` + dry-run move template) |
| `inbox/beach_01.jpg` | Multi-tag candidate | Supports 2+ tags (`Vacation`, `2026`, `Favorites`) in Tag-Only mode |
| `inbox/beach_01_exact_dup.jpg` | Exact `sha256` duplicate | Grouped in dedupe sweep; eligible for `_Duplicates_Quarantine` |
| `inbox/beach_01_near.jpg` | Perceptual `phash` near-match | Flagged as near-duplicate (never auto-quarantined without review) |
| `inbox/untagged_note.png` | Triage inbox item | Appears in *Untagged* & *Inbox* counters |
| `inbox/corrupt_placeholder.jpg` | Unreadable/corrupt file | Surfaces `placeholder_fallback.png` + non-fatal warning in scan report |
| `expected_dry_run.json` | Golden diff fixture | Asserts planned moves, collision suffixes, and zero disk mutation when `dry_run: true` |

---

## 3. Tauri IPC Command Contract (Rust <-> TypeScript)

Keep all IPC payloads aligned with `packages/contracts/src/types.ts`.

### 3.1 Commands
- `mount_vault(vault_root: string, portable: boolean) -> VaultStatus`
  - Validates/creates `/vault/catalog.sqlite`, resolves relative root, checks writable/read-only state.
- `scan_vault(vault_root: string, incremental: boolean) -> ScanSummary`
  - Computes `sha256` + `phash`, updates FTS5 index, reports missing/corrupt items.
- `search_photos(query: SearchQuery) -> Page<PhotoRecord>`
  - Supports FTS5 text, `includeTags` (AND/OR), `excludeTags`, `folderPrefix`, and `status`.
- `set_photo_tags(photo_ids: number[], add_tags: string[], remove_tags: string[], sync_xmp: boolean) -> TagUpdateResult`
  - Gmail-style multi-label assignment without moving files.
- `run_dry_run(mode: SortMode, rule_ids?: string[]) -> DryRunReport`
  - Simulates moves/tags, detects collisions, writes JSON/CSV audit log under `/vault/logs/`.
- `apply_sort_plan(run_id: string, confirm_moves: boolean) -> AuditRunResult`
  - Executes staged moves with transaction rollback on error; records journal entry for `undo_last_run`.
- `undo_last_run(run_id: string) -> AuditRunResult`
  - Reverts last committed move batch using the audit journal (`journal_revert.gif` / `undo_shield.png`).
- `find_duplicates(phash_threshold: number) -> DuplicateGroupsReport`
  - Returns exact `sha256` clusters and near-match `phash` pairs.
- `quarantine_photos(photo_ids: number[], reason: string) -> AuditRunResult`
  - Moves selected duplicates to `_Duplicates_Quarantine` (`quarantine_pulse.gif`).

### 3.2 Standard Error Shape
```json
{
  "code": "IO_CONFLICT | READ_ONLY_VAULT | MISSING_FILE | INVALID_RULE | DB_BUSY",
  "message": "Human-readable summary",
  "relPath": "optional/vault/relative/path.jpg",
  "recoverable": true
}
```

---

## 4. Asset-to-UI Slot Wiring Map

- `cluster_converge.gif` -> Auto-sort rule execution modal
- `Code_Generated_Image.png` -> Empty search / tag filter state
- `Code_Generated_Image (1).png` -> Read-only drive / conflict banner
- `dedupe_sweep.gif` -> Duplicate cluster scan header
- `drive_mount.gif` -> Portable vault mount / drive-letter switch indicator
- `dry_run_sync.gif` -> Pre-commit dry-run diff banner
- `export_done.gif` / `export_done.png` -> Portable handoff / batch complete toast
- `Gemini_Generated_Gif_0d4897feac9e1aaf.gif` / `Gemini_Generated_Image_0d4897feac9e1aaf.png` -> Background watcher & thumb warmup
- `journal_revert.gif` -> Rollback-in-progress indicator
- `ocr_sweep.gif` -> Metadata/OCR indexing badge
- `placeholder_fallback.png` -> Broken/unreadable thumbnail fallback
- `quarantine_pulse.gif` -> Quarantine queue badge
- `undo_shield.png` -> Undo / rollback toolbar button

---

## 5. Antigravity Execution Order (Linux Mint -> Windows Validation)

1. **Linux Mint Build & Unit Tests:** `cargo test --workspace` + `npm run build` using `tests/fixtures/`.
2. **Headless Dry-Run & Rollback Check:** Verify `run_dry_run` leaves source hashes unchanged; verify `apply_sort_plan` + `undo_last_run` round-trips cleanly.
3. **Windows Cross-Compile / Packaging:** Build Windows desktop installer + portable folder layout (`/PortableVault/`), copy to a test USB/SSD, assign different drive letters (`E:`, `Z:`), and confirm `mount_vault` + search + tags work without re-indexing.
