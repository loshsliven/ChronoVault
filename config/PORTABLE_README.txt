ChronoVault Portable Index (v2.0 — Link-Only Edition)
=======================================================

Layout:
  ChronoVault.exe          Desktop launcher (link-only portable mode, no registry writes)
  vault.marker             Auto-detection marker (link_only: true, survives E: -> G: drive letter changes)
  runtime/                 Headless CLI helpers (chronovault-cli.exe & chronovault-cli-linux)
  vault/catalog.sqlite     SQLite WAL catalog (index, tags, favorites, collections, flags & hashes)
  vault/thumbs.sqlite      Packed 400px JPEG thumbnail cache (auto-generated on-the-fly, ~40x less RAM)
  vault/rules.json         Editable auto-tag ruleset (tags, colors, favorites & flags only)
  vault/linked_folders.json Linked folders (stores portable relative paths when on the same drive)
  vault/logs/              Dry-run & auto-tag audit logs (JSON/CSV)
  vault/backups/           Automatic rolling catalog.sqlite backups (last 3 kept)

How It Works (Link-Only, Zero Copies):
  - ChronoVault NEVER copies photos into the app, moves files on disk, or deletes original files.
  - Click "Link Folders" to link one main folder (or multiple folders). All nested subfolders are
    indexed recursively and shown as a clean folder tree in the sidebar.
  - Portable Drive Tip: Keep all your photo folders inside one main folder (e.g., AllPhotos/) on
    the same portable drive as ChronoVault. Linking that single folder automatically indexes every
    subfolder and keeps working even if Windows assigns a different drive letter (E:\ -> G:\).
  - Unlink Anytime: Use the Unlink button in the sidebar, right-click menu, or Link & Manage Folders
    modal. Unlinking only removes the folder from the app's index — original files stay untouched.
  - Export (Unchanged): Copy selected photos, tags, Favorites, or date ranges into share-ready folders
    without modifying originals.

Safety Notes:
  - No photo editing features are included (link, index, tag, mark, browse & export only).
  - Unsigned builds may show Windows SmartScreen ("More info" -> "Run anyway") until code-signed.
  - Requires Microsoft Edge WebView2 Runtime (pre-installed on Windows 10/11).
  - Read-only media (SD lock switch / network share) automatically enters browse-only mode.
  - Always click "Flush & Safe Eject" before unplugging USB drives (closing with X also flushes journals cleanly).

Updating ChronoVault (Preserves All Tags, Collections & Linked Folders):
  - All your saved tags, favorites, collections, linked folders, and thumbnails live inside vault/.
  - Automatic update (online): Click "Download & Install Now" in the in-app update popup.
  - Offline / portable drive update: Open ChronoVault from your PC or portable drive, go to
    Settings -> Updates -> "Install Update from File...", and pick the downloaded .zip (or .exe / folder).
  - Manual update: Close ChronoVault first, then copy ONLY ChronoVault.exe (and runtime/chronovault-cli.exe)
    into this folder. Never delete your existing vault/ folder.
