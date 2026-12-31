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
VERSION="${2:-2.10.7}"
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
    },
    android: {
      os: 'android',
      label: 'Android',
      arch: 'Android 7+ · arm64 & armv7',
      format: 'Signed .apk',
      version,
      fileName: `ChronoVault-v${version}-android-arm64.apk`,
      url: `${base}/ChronoVault-v${version}-android-arm64.apk`,
      sha256: 'd237b35d64e9ffa0ea6406c77019d7e0525e261295fdb123a9ee44c894fc91b9',
      sizeBytes: 44682608,
      available: true
    }
  },
  film: {
    youtubeId: '',
    driveId: '1nFxOwXr-qDaXXWrwp3UlH9A-vM944iHU'
  },
  stats: { visits: 0, downloads: 0, downloadsByOs: { windows: 0, macos: 0, linux: 0, android: 0 } }
};

let html = indexHtml
  .replace("<?!= include('Styles') ?>", () => stylesHtml)
  .replace("<?!= include('Script') ?>", () => scriptHtml)
  .replace("<?!= dataJson ?>", () => JSON.stringify(cvData).replace(/</g, '\\u003c'));

// Add live initial stats + GitHub Releases auto-sync hydration from /api/track and /api/release
const hydrateSnippet = `<script>
fetch('/api/track').then(function(r){return r.json()}).then(function(s){
  if(!s)return;
  var v=document.getElementById('statVisits'),d=document.getElementById('statDownloads');
  if(v&&typeof s.visits==='number')v.textContent=s.visits.toLocaleString();
  if(d&&typeof s.downloads==='number')d.textContent=s.downloads.toLocaleString();
}).catch(function(){});
fetch('/api/release').then(function(r){return r.json()}).then(function(rel){
  if(!rel||!rel.available)return;
  function fmtB(b){if(!b)return'';var m=b/1048576;return(m>=10?Math.round(m):m.toFixed(1))+' MB';}
  if(rel.version)document.querySelectorAll('[data-cv="version-label"]').forEach(function(el){el.textContent='v'+rel.version;});
  ['windows','macos','linux','android'].forEach(function(k){
    var item=rel[k]; if(!item)return;
    var sz=document.querySelector('[data-os-size="'+k+'"]');
    var btn=document.querySelector('[data-os-dl="'+k+'"]');
    if(sz&&item.sizeBytes)sz.textContent=fmtB(item.sizeBytes)+' · v'+(rel.version||'2.10.7');
    if(btn&&item.url){btn.href=item.url;btn.setAttribute('download',item.fileName||'');btn.classList.remove('soon');}
  });
}).catch(function(){});
</script>`;
html = html.replace('</body>', hydrateSnippet + '\n</body>');

fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
console.log(`Built Cloudflare Pages site -> ${path.join(outDir, 'index.html')} (v${version}, repo=${repo})`);
NODE
