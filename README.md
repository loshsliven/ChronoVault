# ChronoVault

**Free, 100% offline, ad-free photo organizer & duplicate/similar-shot cleaner for Windows, macOS, Linux, and Android (English & Bulgarian).**

[![Download](https://img.shields.io/badge/Download-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Android-e11d48?style=for-the-badge)](https://chronovault.loshkotel.workers.dev/#download)
[![Latest Release](https://img.shields.io/github/v/release/loshsliven/ChronoVault?style=for-the-badge&color=10b981)](https://github.com/loshsliven/ChronoVault/releases/latest)
[![Support on Ko-fi](https://img.shields.io/badge/Support%20on-Ko--fi-f59e0b?style=for-the-badge&logo=ko-fi&logoColor=white)](https://chronovault.loshkotel.workers.dev/go/coffee?src=github_readme)

- **Website (EN):** https://chronovault.loshkotel.workers.dev
- **Уебсайт (BG):** https://chronovault.loshkotel.workers.dev/bg/
- **Request a Change / Report a Bug:** https://chronovault.loshkotel.workers.dev/#feedback

---

## Why ChronoVault?

Most photo tools either lock your library into a \$10/month cloud subscription, flood your phone with ads, or bloat into heavy photo editors. **ChronoVault is strictly an organizer & duplicate cleaner — zero photo editing, zero telemetry, zero accounts.**

| Feature | ChronoVault | Typical Cloud / Cleaner Apps |
|---|---|---|
| **Price & Ads** | **100% Free · Zero Ads** | Subscriptions or aggressive ads |
| **Privacy** | **100% Offline · Zero Telemetry** | Uploads photos or tracks usage |
| **Exact & Similar Duplicates** | **SHA-256 + Perceptual Hash (pHash)** with sharpest-frame auto-keep | Often exact-only or paywalled |
| **Link-Only Indexing** | **0 files copied or moved** — indexes folders in place | Forces import/duplication |
| **Portable USB / SD Vault** | **Relative paths** (never `C:\` or `D:\`) — plug into any PC | Breaks when drive letter changes |
| **Safe Trash & Restore** | **Reversible Trash + instant restore** + dry-run audit logs | Risky 1-tap permanent deletes |
| **Languages** | **English & Български (100% coverage)** | English-only |

---

## Key Highlights

- **Exact Duplicates & Similar Burst Shots:** Separate tabs for 100% identical files (`SHA-256`) and near-duplicate burst/family shots (`pHash` similarity slider), with automatic sharpest-shot selection and Guided 1-by-1 review on Android.
- **Eagle-Style Visual Browsing + Lightroom-Style Culling:** Fast virtualized grid, collapsible sidebar, `Ctrl+K` command palette, multi-tag AND/OR/NOT search (SQLite FTS5), customizable hotkeys, and zero-editing focus.
- **Built for Android & Desktop:** Native 48px touch controls, Simple vs. Full mode switcher, dedicated Duplicates & Trash tabs on Android, plus portable builds for Windows (`.zip`), macOS Universal (`.dmg`), and Linux (`.AppImage`).
- **In-App Changelog & Feedback Hub:** Browse release notes, **Request a Change**, or **Report a Bug** (with screenshots) straight from Settings or the website.

---

## Downloads

Get the latest signed release from the [ChronoVault Download Hub](https://chronovault.loshkotel.workers.dev/#download) or [GitHub Releases](https://github.com/loshsliven/ChronoVault/releases/latest):

- **Windows (x64):** `ChronoVault-Portable-v*-win-x64.zip` (Portable, zero install)
- **macOS (Apple Silicon & Intel):** `ChronoVault-v*-macos-universal.dmg`
- **Linux (x86_64):** `ChronoVault-v*-linux-x64.AppImage`
- **Android (7+ arm64):** `ChronoVault-v*-android-arm64.apk`

---

## Development & Verification

Built with **Rust** (`rusqlite` WAL + FTS5, `sha2`, `image` + pHash), **React + TypeScript + Tailwind CSS**, and **Tauri v2**.

```bash
cargo test --workspace
bash scripts/verify-no-editing.sh
npm run build
```

---

## Support Development

ChronoVault is built by **Chris** and is **free forever** with zero ads. If it saved you time or gigabytes of storage, you can optionally support future updates:

☕ **[Buy Chris a coffee on Ko-fi](https://chronovault.loshkotel.workers.dev/go/coffee?src=github_readme)**
