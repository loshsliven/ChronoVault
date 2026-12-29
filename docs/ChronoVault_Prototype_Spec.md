# ChronoVault — Prototype & Architecture Specification

**Version:** 0.2 (Pivot: Dual-Mode Sorting + Gmail-Style Tagging + Portable Windows Vault)  
**Status:** Prototype / Engineering Blueprint  
**Target Platforms:** Windows 10/11 Desktop & Portable Drive Edition (USB / External SSD / HDD)  
**Inspiration:** Simplified, polished synthesis of **digiKam** (metadata/folder discipline) and **Eagle** (visual navigation, sidebar/menu UX, rapid tagging)  
**Explicit Exclusion:** No photo editing (no crops, filters, RAW development, retouching, layers, or non-destructive edit history)

---

## 1. Executive Summary & Strategic Pivot

ChronoVault is a fast, lightweight, local-first photo organization tool designed for users who want **deterministic folder management**, **multi-label searchability**, or **both** without the weight of a full photo editor.

### 1.1 Key Pivot Requirements
1. **Two First-Class Organization Modes (Independent or Hybrid):**
   - **Folder Move Mode (Physical Sorting):** Automatically moves (or copies) photos into predictable folder trees (e.g., `YYYY/MM/Event` or rule-derived albums).
   - **Gmail-Style Tag Mode (Logical Labeling):** Assigns zero, one, or many colored/hierarchical tags to a photo without relocating the file. Supports boolean queries (`AND`, `OR`, negation).
2. **Windows & Portable Drive Support:**
   - Standard Windows desktop installation with Explorer integration and background watch rules.
   - Portable Drive Edition that runs from a USB stick or external drive using relative paths, no registry writes, and drive-letter independence.
3. **Eagle-Inspired UX, digiKam-Grade Discipline:**
   - Adopt Eagle's collapsible left rail, dense thumbnail grid, command palette, and rapid tag workflow.
   - Keep digiKam's respect for filesystem structure, deduplication, and metadata standards while dropping heavy editing modules.

---

## 2. Scope Guardrails (In-Scope vs. Excluded)

### 2.1 In-Scope
- Library ingestion and incremental scanning
- Rule-based and optional AI/assisted auto-sorting (dry-run first)
- Multi-tag assignment, color labels, and saved smart searches
- Exact (`sha256`) and perceptual (`phash`) deduplication with quarantine workflow
- Atomic file moves with rollback and conflict reporting
- Optional XMP sidecar / IPTC/EXIF keyword synchronization
- Portable vault mounting across changing Windows drive letters

### 2.2 Excluded (Non-Goals)
- Image editing, retouching, healing, cloning, or layers
- Color grading, LUTs, curves, or RAW demosaicing/development
- Non-destructive edit stacks or export presets tied to filter graphs

---

## 3. Visual Assets & UI Moment Mapping

The prototype uses the following visual assets across onboarding, states, and modals:

| UI / Workflow Moment | Asset File | Role in Prototype |
| :--- | :--- | :--- |
| Rule clustering & auto-sort convergence | `cluster_converge.gif` | Onboarding splash & batch-sort progress animation |
| Search & multi-tag retrieval | `Code_Generated_Image.jpg` | Empty-search & instant tag-query illustration |
| Non-destructive warning / conflict banner | `Code_Generated_Image (1).jpg` | Duplicate-name, read-only media, or permission alert badge |
| Duplicate & near-match sweep | `dedupe_sweep.jpg` | Deduplication tool card & side-by-side review header |
| Portable drive / vault mount | `drive_mount.gif` | Portable catalog attach & drive-letter remapping indicator |
| Dry-run diff & sync preview | `dry_run_sync.gif` | Pre-commit move/tag simulation modal |
| Export / completion confirmation | `export_done.jpg`, `export_done (1).png` | Batch completion toast & safe-export summary |
| Active indexing / scan pulse | `Gemini_Generated_Gif_0d4897feac9e1aaf.gif`, `Gemini_Generated_Image_0d4897feac9e1aaf.png` | Background watcher & thumbnail cache warmup indicator |

---

## 4. Operating Modes & Workflows

### 4.1 Mode 1: Tag-Only (Gmail-Style Labeling)
- Files stay in their current folders.
- Tags are stored in the vault SQLite database and optionally mirrored to XMP sidecars or embedded keywords (when safe).
- A single photo can carry multiple tags (e.g., `2026`, `Family`, `Beach`, `Favorites`).

### 4.2 Mode 2: Folder Move (Physical Auto-Sorting)
- Moves (or copies) files into templates such as `{yyyy}/{mm}/{primary_tag}/{filename}`.
- Handles filename collisions deterministically (e.g., `_1`, `_2` or content-hash suffix).
- Supports quarantine folders for ambiguous or conflicting matches.

### 4.3 Mode 3: Hybrid (Move + Label)
- Automatically moves raw camera/phone imports into archival date folders while applying Gmail-style labels for cross-cutting discovery.

### 4.4 Core User Workflows
1. **Dry-Run Auto-Sort:** Simulate every source-to-destination move and tag change before touching disk; export a CSV/JSON diff log.
2. **Batch Tagging & Instant Search:** Select N photos, apply/remove tags via shortcuts, and filter via boolean queries.
3. **Deduplication Sweep:** Group exact `sha256` matches and `phash` near-duplicates; keep highest resolution or preferred root and move extras to `_Duplicates_Quarantine`.
4. **Portable Handoff:** Export a filtered subset or full vault to an external drive with relative paths and thumbnail caches intact.

---

## 5. Eagle-Inspired Interface Specification

- **Left Sidebar (Collapsible):**
  - Triage views: *All Photos*, *Untagged*, *Inbox*, *Duplicates Quarantine*
  - *Folders Tree*: Physical hierarchy with mode badges (*Managed Move*, *Watched*, *Read-Only*)
  - *Tags & Color Labels*: Nested tags, quick-assign keys (`1–9`), multi-select pills
  - *Smart Views*: Saved boolean queries (e.g., `tag:receipts -folder:Archive`)
  - *Drives & Vaults*: Switch between local Windows catalogs and mounted portable drives
- **Center Canvas:** Virtualized thumbnail grid, zoom slider, format/dimension/tag-count badges, drag-to-tag and drag-to-folder actions.
- **Right Inspector:** Tag chip editor with typeahead, relative path & hash, read-only EXIF summary (camera, date, GPS), and rule-match explanation.
- **Command Palette (`Ctrl+K`):** Jump to tags, switch mode, launch dry-run, or start dedupe sweeps.

---

## 6. Portable Drive Architecture & Filesystem Layout

```text
/PortableVault/
  ChronoVault.exe
  /runtime/                 # Minimal UI shell + native indexer/hasher binaries
  /vault/
    catalog.sqlite          # WAL-mode DB keyed by content hash + relative path
    thumbs/                 # Tiered cache (256px grid, 1200px preview)
    rules.json              # Portable auto-move & auto-tag ruleset
    logs/                   # Dry-run & commit audit logs (JSON/CSV)
  /Photos/                  # User media (relative paths survive drive-letter changes)
```

### 6.1 Portability & Safety Guarantees
- **Drive-Letter Independence:** Store `vault_relative_path`, `sha256`, and `phash`; resolve the active mount root at startup.
- **Filesystem Awareness:** Prefer catalog + optional XMP sidecars on `exFAT`/`FAT32` drives; surface warnings on read-only media.
- **Atomic Operations:** Stage batch moves in a transaction log; roll back on I/O errors and report conflicts without silent overwrites.

---

## 7. Data Model & Rule Engine Contract (Draft)

### 7.1 Core Entities (SQLite Conceptual Schema)
- `photos`: `id`, `sha256`, `phash`, `rel_path`, `size_bytes`, `taken_at`, `width`, `height`, `mime_type`, `status` (`active` | `quarantined` | `missing`)
- `tags`: `id`, `name`, `parent_id`, `color_hex`, `shortcut_key`
- `photo_tags`: `photo_id`, `tag_id`, `source` (`manual` | `rule` | `xmp_sync`)
- `rules`: `id`, `name`, `enabled`, `priority`, `mode` (`tag_only` | `move` | `hybrid`), `predicate_json`, `action_json`
- `audit_runs`: `id`, `started_at`, `dry_run`, `summary_json`

### 7.2 Example Rule Definition (`rules.json`)
```json
{
  "id": "rule-receipts-2026",
  "name": "Receipts -> Label & Optional Archive",
  "enabled": true,
  "priority": 10,
  "mode": "hybrid",
  "conditions": {
    "all": [
      { "field": "filename", "op": "regex", "value": "^(IMG_|SCAN_)?receipt" },
      { "field": "taken_year", "op": "eq", "value": 2026 }
    ]
  },
  "actions": {
    "add_tags": ["Receipts", "2026", "Tax"],
    "move_template": "{yyyy}/{mm}/Receipts/{filename}",
    "on_collision": "suffix_hash_short"
  }
}
```

---

## 8. Phased Implementation Plan

1. **Phase 1 — Core Engine & Portable DB:** SQLite schema, `sha256`/`phash` scanner, relative-path vault mounter, headless dry-run & atomic move executor.
2. **Phase 2 — Eagle-Style Shell:** Windows desktop + portable launcher, virtualized grid, Gmail-style tag bar, FTS5/indexed search.
3. **Phase 3 — Automation & Sync:** Folder watchers, rule builder UI, dedupe review console, optional XMP sidecar sync, CSV/JSON audit exports.

---

## 9. Open Questions & Next Decisions

- Preferred implementation stack (e.g., Rust + Tauri/egui, C#/.NET WinUI, or Electron + native SQLite/hasher).
- Default XMP sidecar policy for RAW files vs. JPEG/PNG.
- Whether AI/local embeddings (e.g., CLIP-style zero-shot tagging) belong in Phase 3+ as an optional offline plugin.
