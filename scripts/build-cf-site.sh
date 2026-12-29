#!/usr/bin/env bash
# Compiles the GAS template files (site/gas/Index.html + Styles.html + Script.html)
# into a standalone static site for Cloudflare Pages (`site/cloudflare/public/index.html`)
# wired to GitHub Releases + `/api/track` (Cloudflare Pages Function -> GAS Sheet webhook).
#
# Usage:
#   bash scripts/build-cf-site.sh <GITHUB_USER/REPO> [VERSION]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="${1:-YOUR_GITHUB_USER/chronovault}"
VERSION="${2:-2.9.0}"
OUT="$ROOT/site/cloudflare/public"
mkdir -p "$OUT"

node - "$ROOT" "$REPO" "$VERSION" "$OUT" <<'NODE'
const fs = require('fs');
const path = require('path');

const [root, repo, version, outDir] = process.argv.slice(2);
const gasDir = path.join(root, 'site', 'gas');
const indexHtml = fs.readFileSync(path.join(gasDir, 'Index.html'), 'utf8');
const stylesHtml = fs.readFileSync(path.join(gasDir, 'Styles.html'), 'utf8');
const scriptHtml = fs.readFileSync(path.join(gasDir, 'Script.html'), 'utf8');

const base = `https://github.com/${repo}/releases/download/v${version}`;
const cvData = {
  version,
  released: new Date().toISOString().slice(0, 10),
  trackEndpoint: '/api/track',
  releases: {
    windows: {
      os: 'windows',
      label: 'Windows',
      arch: 'Windows 10/11 · x64',
      format: 'Portable .zip',
      version,
      fileName: `ChronoVault-Portable-v${version}-win-x64.zip`,
      url: `${base}/ChronoVault-Portable-v${version}-win-x64.zip`,
      available: true
    },
    macos: {
      os: 'macos',
      label: 'macOS',
      arch: 'Apple Silicon & Intel',
      format: 'Universal .dmg',
      version,
      fileName: `ChronoVault-v${version}-macos-universal.dmg`,
      url: `${base}/ChronoVault-v${version}-macos-universal.dmg`,
      available: true
    },
    linux: {
      os: 'linux',
      label: 'Linux',
      arch: 'x86_64 · AppImage',
      format: 'Portable .AppImage',
      version,
      fileName: `ChronoVault-v${version}-linux-x64.AppImage`,
      url: `${base}/ChronoVault-v${version}-linux-x64.AppImage`,
      available: true
    }
  },
  film: {
    youtubeId: '',
    driveId: '1nFxOwXr-qDaXXWrwp3UlH9A-vM944iHU'
  },
  stats: { visits: 0, downloads: 0, downloadsByOs: { windows: 0, macos: 0, linux: 0 } }
};

let html = indexHtml
  .replace("<?!= include('Styles') ?>", () => stylesHtml)
  .replace("<?!= include('Script') ?>", () => scriptHtml)
  .replace("<?!= dataJson ?>", () => JSON.stringify(cvData).replace(/</g, '\\u003c'));

// Add live initial stats hydration from /api/track on Cloudflare Pages
const hydrateSnippet = `<script>fetch('/api/track').then(function(r){return r.json()}).then(function(s){if(!s)return;var v=document.getElementById('statVisits'),d=document.getElementById('statDownloads');if(v&&typeof s.visits==='number')v.textContent=s.visits.toLocaleString();if(d&&typeof s.downloads==='number')d.textContent=s.downloads.toLocaleString();if(s.downloadsByOs){var w=document.getElementById('statWin'),m=document.getElementById('statMac'),l=document.getElementById('statLin');if(w)w.textContent=(s.downloadsByOs.windows||0).toLocaleString();if(m)m.textContent=(s.downloadsByOs.macos||0).toLocaleString();if(l)l.textContent=(s.downloadsByOs.linux||0).toLocaleString();}}).catch(function(){});</script>`;
html = html.replace('</body>', hydrateSnippet + '\n</body>');

fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
console.log(`Built Cloudflare Pages site -> ${path.join(outDir, 'index.html')} (v${version}, repo=${repo})`);
NODE
