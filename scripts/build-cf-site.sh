#!/usr/bin/env bash
# Compiles the GAS template files + Wave 1 Cloudflare enhancements into:
# - site/cloudflare/public/index.html (EN landing page with SEO, JSON-LD, 18s Android reel, Changelog, Feedback Hub & Ko-fi)
# - site/cloudflare/public/bg/index.html (Dedicated Bulgarian SEO landing page)
# - site/cloudflare/public/sitemap.xml & robots.txt
# - site/cloudflare/public/media/chronovault_android_reel_18s.mp4 (+ poster)
#
# Usage:
#   bash scripts/build-cf-site.sh <GITHUB_USER/REPO> [VERSION]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="${1:-loshsliven/ChronoVault}"
VERSION="${2:-2.11.0}"
OUT="$ROOT/site/cloudflare/public"
mkdir -p "$OUT/bg" "$OUT/media"

# Copy 18s Android live-app reel & poster if present
if [[ -f "$ROOT/marketing/video/chronovault_android_reel_18s.mp4" ]]; then
  cp -f "$ROOT/marketing/video/chronovault_android_reel_18s.mp4" "$OUT/media/chronovault_android_reel_18s.mp4"
fi
if [[ -f "$ROOT/marketing/video/chronovault_android_reel_poster.jpg" ]]; then
  cp -f "$ROOT/marketing/video/chronovault_android_reel_poster.jpg" "$OUT/media/chronovault_android_reel_poster.jpg"
fi

node - "$ROOT" "$REPO" "$VERSION" "$OUT" <<'NODE'
const fs = require('fs');
const path = require('path');

const [root, repo, version, outDir] = process.argv.slice(2);
const gasDir = path.join(root, 'site', 'gas');
const cfDir = path.join(root, 'site', 'cloudflare');
const indexHtml = fs.readFileSync(path.join(gasDir, 'Index.html'), 'utf8');
const stylesHtml = fs.readFileSync(path.join(gasDir, 'Styles.html'), 'utf8');
const scriptHtml = fs.readFileSync(path.join(gasDir, 'Script.html'), 'utf8');
const wave1Css = fs.readFileSync(path.join(cfDir, 'wave1-extras.css'), 'utf8');
const wave1Js = fs.readFileSync(path.join(cfDir, 'wave1-extras.js'), 'utf8');

const siteUrl = 'https://chronovault.loshkotel.workers.dev';
const today = new Date().toISOString().slice(0, 10);
const base = `https://github.com/${repo}/releases/download/v${version}`;

const cvData = {
  version,
  released: today,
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
      available: true
    }
  },
  film: {
    youtubeId: '',
    driveId: '1nFxOwXr-qDaXXWrwp3UlH9A-vM944iHU'
  },
  stats: { visits: 0, downloads: 0, downloadsByOs: { windows: 0, macos: 0, linux: 0, android: 0 } }
};

// --- SEO Head Injection (Canonical, hreflang, OG image, JSON-LD SoftwareApplication) ---
const seoHead = `
  <link rel="canonical" href="${siteUrl}/">
  <link rel="alternate" hreflang="en" href="${siteUrl}/">
  <link rel="alternate" hreflang="bg" href="${siteUrl}/bg/">
  <link rel="alternate" hreflang="x-default" href="${siteUrl}/">
  <meta property="og:image" content="${siteUrl}/media/chronovault_android_reel_poster.jpg">
  <meta name="twitter:image" content="${siteUrl}/media/chronovault_android_reel_poster.jpg">
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'ChronoVault',
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Windows, macOS, Linux, Android',
    softwareVersion: version,
    inLanguage: ['en', 'bg'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    url: `${siteUrl}/`,
    downloadUrl: `${siteUrl}/#download`,
    description: '100% offline, free, ad-free photo organizer and exact/similar duplicate photo cleaner for Windows, macOS, Linux, and Android. Portable relative-path SQLite vault with zero photo editing.',
    author: { '@type': 'Person', name: 'Chris' }
  })}</script>
  <style>${wave1Css}</style>
`;

// --- Android 18s Live Reel Spotlight ---
const androidReelHtml = `
      <div class="wrap">
        <div class="reel-spotlight reveal">
          <div class="reel-phone-frame">
            <video src="/media/chronovault_android_reel_18s.mp4" poster="/media/chronovault_android_reel_poster.jpg" autoplay muted loop playsinline controls preload="metadata"></video>
          </div>
          <div class="reel-copy">
            <span class="reel-badge">Real App Recording · 18s · Android &amp; Desktop</span>
            <h3>Clean 1,000+ burst &amp; duplicate shots in seconds — 100% offline.</h3>
            <p>Watch the real ChronoVault app find exact duplicates and similar burst shots, auto-keep the sharpest frame, and safely move extras to Trash with instant restore — zero ads, zero accounts, zero cloud uploads.</p>
            <div class="reel-points">
              <span>Free Forever</span>
              <span>Zero Ads &amp; Telemetry</span>
              <span>English &amp; Български</span>
              <span>Safe Trash + Restore</span>
            </div>
            <div class="reel-actions">
              <a class="btn btn-sm btn-primary" data-scroll="#download" href="#download"><svg class="ico"><use href="#i-down"/></svg>Download Free</a>
              <a class="btn btn-sm btn-ghost" href="/bg/">Българска версия (BG)</a>
            </div>
          </div>
        </div>
      </div>
`;

// --- On-Page Changelog + Interactive Feedback Hub (EN) ---
const changelogAndFeedbackHtml = `
    <!-- ===================== ON-PAGE CHANGELOG ===================== -->
    <section class="section changelog-sec" id="changelog">
      <div class="wrap">
        <div class="sec-head reveal">
          <span class="eyebrow">What&apos;s New · Active Indie Development</span>
          <h2>Changelog &amp; recent updates.</h2>
          <p class="sec-sub">Every release is built openly with zero bloat and zero photo-editing creep.</p>
        </div>
        <div class="cl-timeline reveal d1">
          <article class="cl-entry is-latest">
            <div class="cl-entry-head">
              <div class="cl-entry-ver">
                <span>v${version}</span>
                <span class="cl-pill-latest">Latest</span>
                <span class="cl-pill-req">Community Hub</span>
              </div>
              <span class="cl-entry-date mono">${today}</span>
            </div>
            <ul>
              <li><strong>Largest Files &amp; Videos Bucket (Desktop + Android):</strong> Sort active media largest-first with 1-tap <em>All · Videos · ≥ 10 MB · ≥ 50 MB · Photos</em> filters and safe Trash.</li>
              <li><strong>Android 1-Tap Action Home:</strong> Launch straight into <em>Duplicates · Largest Files · Quick Clean · Browse</em> with live reclaimable space.</li>
              <li><strong>Quick Month Swipe Clean:</strong> Swipe through any month 1-by-1 (left = Trash, right = Keep, up = Favorite) with instant Undo and zero accidental deletions.</li>
              <li><strong>Light Android UX Polish:</strong> Smooth thumbnail fade-ins, file-size card badges, and 100% EN + BG localization.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.14 – v2.10.15</span></div>
              <span class="cl-entry-date mono">2027-01-01</span>
            </div>
            <ul>
              <li><strong>In-App Changelog &amp; Interactive Feedback Hub:</strong> Browse release notes, <em>Request a Change</em>, or <em>Report a Bug</em> (with optional screenshots) directly from Settings or this website.</li>
              <li><strong>Post-Cleanup &ldquo;Space Freed&rdquo; Celebration &amp; Lifetime Counter:</strong> See how many gigabytes ChronoVault has saved you offline after emptying Trash.</li>
              <li><strong>100% BG Settings &amp; Single Calibrated Dark Theme (Obsidian):</strong> Complete Bulgarian Settings coverage and streamlined Light + Obsidian Darkroom themes.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.13</span></div>
              <span class="cl-entry-date mono">2027-01-01</span>
            </div>
            <ul>
              <li><strong>100% Bulgarian (BG) Localization Verified:</strong> Zero missing UI strings across every desktop and Android screen, modal, and filter.</li>
              <li><strong>Native Android DownloadManager Updater:</strong> In-app APK updates download and trigger Android&apos;s installer cleanly in place without losing tags.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.10</span></div>
              <span class="cl-entry-date mono">2026-12-31</span>
            </div>
            <ul>
              <li><strong>Android Native UX Overhaul:</strong> 48px touch controls, Simple vs. Full mode switcher, dedicated Duplicates &amp; Trash bottom tabs, and 1-by-1 Guided duplicate review.</li>
              <li><strong>Permanent Keep-All &amp; Scroll-Preserving Trash Restore:</strong> Stable content-derived cluster IDs so kept photos are never accidentally rejected.</li>
            </ul>
          </article>
        </div>
        <div id="clExtraList" class="cl-timeline" hidden style="margin-top:16px">
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.4 – v2.10.7</span></div>
              <span class="cl-entry-date mono">Dec 2026</span>
            </div>
            <ul>
              <li>Built-in 1-click Self-Updater (Windows/macOS/Linux) + offline <em>Install Update from File</em>, Original Location bar in Inspector, and clean top-of-grid scroll reset.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.9.0 – v2.10.0</span></div>
              <span class="cl-entry-date mono">Dec 2026</span>
            </div>
            <ul>
              <li>Customizable Keyboard Shortcuts, separate Exact Duplicates vs. Similar Shots tabs, scalable Sidebar Tags, and Android background Foreground Service.</li>
            </ul>
          </article>
        </div>
        <div class="cl-more-wrap">
          <button type="button" class="btn btn-sm btn-ghost" id="clToggleMore">Show older releases ↓</button>
        </div>
      </div>
    </section>

    <!-- ===================== INTERACTIVE FEEDBACK HUB ===================== -->
    <section class="section feedback-sec" id="feedback">
      <div class="wrap">
        <div class="sec-head reveal">
          <span class="eyebrow">Direct Line to the Developer</span>
          <h2>Shape ChronoVault — Request a Change or Report a Bug.</h2>
          <p class="sec-sub">Pick an option below, write a quick note, and optionally drop or paste screenshots (<kbd>Ctrl+V</kbd>). Every submission goes straight to Chris.</p>
        </div>

        <div class="fb-shell reveal d1">
          <div class="fb-choice-grid" role="group" aria-label="Choose feedback type">
            <button type="button" class="fb-choice-card active" data-fb-mode="change" aria-pressed="true">
              <span class="fb-choice-ico" aria-hidden="true">✨</span>
              <span class="fb-choice-body">
                <strong>Request a Change</strong>
                <span>Suggest a workflow improvement, new cleanup bucket, shortcut, or UX tweak.</span>
              </span>
              <span class="fb-choice-check" aria-hidden="true">✓</span>
            </button>
            <button type="button" class="fb-choice-card" data-fb-mode="bug" aria-pressed="false">
              <span class="fb-choice-ico" aria-hidden="true">🐞</span>
              <span class="fb-choice-body">
                <strong>Report a Bug</strong>
                <span>Spotted a glitch, crash, or layout bug? Tell me what happened and attach a screenshot.</span>
              </span>
              <span class="fb-choice-check" aria-hidden="true">✓</span>
            </button>
          </div>

          <div class="fb-guardrail" id="fbGuardrail">
            <span>🛡️</span>
            <span><strong>Scope note:</strong> ChronoVault is a pure photo organizer &amp; duplicate cleaner (zero photo editing — no crops, filters, or color sliders).</span>
          </div>

          <div class="fb-chips-wrap">
            <div class="fb-chips-label">Quick starters (click to fill):</div>
            <div class="fb-chips" id="fbChips"></div>
          </div>

          <form id="cvFeedbackForm" class="fb-form-grid" novalidate>
            <!-- Honeypot spam trap -->
            <input type="text" id="fbWebsite" name="website" autocomplete="off" tabindex="-1" style="position:absolute;left:-9999px;opacity:0;height:0;width:0">

            <div class="fb-field">
              <label>Platform</label>
              <div class="fb-plat-pills" role="group" aria-label="Platform">
                <button type="button" class="fb-plat-btn" data-fb-plat="Android">Android</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="Windows">Windows</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="macOS">macOS</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="Linux">Linux</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="All">All Platforms</button>
              </div>
            </div>

            <div class="fb-row-2">
              <div class="fb-field">
                <label for="fbTitle">Short Summary</label>
                <input class="fb-input" id="fbTitle" type="text" maxlength="140" placeholder="e.g. Add a Largest Videos &amp; Files cleanup view">
              </div>
              <div class="fb-field">
                <label for="fbContact">Optional Contact (Email / Reddit / GitHub)</label>
                <input class="fb-input" id="fbContact" type="text" maxlength="120" placeholder="Only if you want a reply when it ships">
              </div>
            </div>

            <div class="fb-field">
              <label for="fbDetails">Details</label>
              <textarea class="fb-textarea" id="fbDetails" maxlength="4000" placeholder="Describe your idea — how would this save you time?"></textarea>
            </div>

            <div class="fb-field">
              <label>Screenshots / Images (Optional · up to 3)</label>
              <div class="fb-dropzone" id="fbDropzone">
                <input type="file" id="fbFiles" accept="image/*" multiple>
                <div class="fb-dz-title">📎 Drop screenshots here, click to upload, or press Ctrl+V to paste</div>
                <div class="fb-dz-sub">PNG, JPG, or WebP · auto-compressed for fast upload</div>
              </div>
              <div class="fb-previews" id="fbPreviews"></div>
            </div>

            <div class="fb-submit-row">
              <div class="fb-status" id="fbStatus" role="status" aria-live="polite"></div>
              <button type="submit" class="btn btn-lg btn-primary" id="fbSubmitBtn">✨ Submit Change Request</button>
            </div>
          </form>
        </div>
      </div>
    </section>
`;

const coffeeToastHtml = `
  <!-- Peak Gratitude Download-Started Toast -->
  <div class="coffee-toast" id="coffeeToast" role="status" aria-live="polite">
    <div class="ct-head">
      <div class="ct-title">🎉 Your download has started!</div>
      <button type="button" class="ct-close" id="coffeeToastClose" aria-label="Dismiss">×</button>
    </div>
    <p class="ct-body">ChronoVault is <strong>100% free with zero ads</strong>. If it saves you time or gigabytes of storage, you can buy Chris a coffee to support future updates.</p>
    <div class="ct-actions">
      <a class="ct-coffee-btn" href="/go/coffee?src=download_toast" target="_blank" rel="noopener">☕ Buy me a coffee</a>
      <a class="ct-fb-link" href="#feedback">Request a change / bug</a>
    </div>
  </div>
`;

let html = indexHtml
  .replace("<?!= include('Styles') ?>", () => stylesHtml)
  .replace("<?!= include('Script') ?>", () => scriptHtml)
  .replace("<?!= dataJson ?>", () => JSON.stringify(cvData).replace(/</g, '\\u003c'))
  .replace('</head>', seoHead + '\n</head>')
  .replace(
    '<a data-scroll="#compare" href="#compare">Why ChronoVault</a>',
    '<a data-scroll="#compare" href="#compare">Why ChronoVault</a>\n        <a data-scroll="#changelog" href="#changelog">Changelog</a>\n        <a data-scroll="#feedback" href="#feedback">Feedback</a>'
  )
  .replace(
    '<a class="btn btn-sm btn-primary" data-scroll="#download" href="#download"><svg class="ico"><use href="#i-down"/></svg>Download</a>',
    `<div class="nav-right-group">
        <a class="nav-lang-pill" href="/bg/" title="Българска версия">🇧🇬 BG</a>
        <a class="nav-coffee-pill" href="/go/coffee?src=site_nav" target="_blank" rel="noopener" title="Support Chris on Ko-fi">☕ <span class="hide-sm">Support</span></a>
        <a class="btn btn-sm btn-primary" data-scroll="#download" href="#download"><svg class="ico"><use href="#i-down"/></svg>Download</a>
      </div>`
  )
  .replace('<!-- Focal 1-minute product film in a sleek ChronoVault cinema frame -->', androidReelHtml + '\n      <!-- Focal 1-minute product film in a sleek ChronoVault cinema frame -->')
  .replace('<!-- ===================== TRUST & QUICK FAQ ===================== -->', changelogAndFeedbackHtml + '\n    <!-- ===================== TRUST & QUICK FAQ ===================== -->')
  .replace(
    '<button type="button" class="foot-cl" id="openChangelogFoot">Release Notes</button>',
    '<a class="foot-cl" href="#changelog">Changelog</a> · <a class="foot-cl" href="#feedback">Request / Bug</a> · <a class="foot-cl" href="/go/coffee?src=site_footer" target="_blank" rel="noopener">☕ Buy Chris a Coffee</a> · <a class="foot-cl" href="https://github.com/' + repo + '" target="_blank" rel="noopener">GitHub</a>'
  )
  .replace(/v2\.10\.7/g, 'v' + version);

// Add live initial stats + GitHub Releases auto-sync + Wave 1 interactive script
const hydrateSnippet = `${coffeeToastHtml}
<script>${wave1Js}</script>
<script>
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
    if(sz&&item.sizeBytes)sz.textContent=fmtB(item.sizeBytes)+' · v'+(rel.version||'${version}');
    if(btn&&item.url){btn.href=item.url;btn.setAttribute('download',item.fileName||'');btn.classList.remove('soon');}
  });
}).catch(function(){});
</script>`;
html = html.replace('</body>', hydrateSnippet + '\n</body>');

fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');

// --- Build Dedicated Bulgarian SEO Landing Page (/bg/index.html) ---
const bgHtml = `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ChronoVault — Безплатна офлайн програма за изтриване на дублирани снимки (Android, Windows, macOS, Linux)</title>
  <meta name="description" content="Безплатно 100% офлайн приложение на български за чистене на дублирани и почти еднакви снимки на Android, Windows, macOS и Linux. Без реклами, без абонамент, без качване в облака.">
  <link rel="canonical" href="${siteUrl}/bg/">
  <link rel="alternate" hreflang="bg" href="${siteUrl}/bg/">
  <link rel="alternate" hreflang="en" href="${siteUrl}/">
  <link rel="alternate" hreflang="x-default" href="${siteUrl}/">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="bg_BG">
  <meta property="og:title" content="ChronoVault — Безплатно офлайн приложение за дублирани и подобни снимки">
  <meta property="og:description" content="Изчисти гигабайти дубликати и почти еднакви снимки на телефона и компютъра — 100% офлайн, на български и английски, без реклами.">
  <meta property="og:url" content="${siteUrl}/bg/">
  <meta property="og:image" content="${siteUrl}/media/chronovault_android_reel_poster.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='3' y='3' width='58' height='58' rx='15' fill='%23e11d48'/%3E%3Ccircle cx='32' cy='32' r='9' fill='none' stroke='%23fecdd3' stroke-width='4.2'/%3E%3Ccircle cx='32' cy='32' r='3.6' fill='%23fff'/%3E%3C/svg%3E">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&family=Plus+Jakarta+Sans:wght@700;800&display=swap" rel="stylesheet">
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'ChronoVault',
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Android, Windows, macOS, Linux',
    softwareVersion: version,
    inLanguage: ['bg', 'en'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'BGN' },
    url: `${siteUrl}/bg/`,
    description: 'Безплатна 100% офлайн програма на български за подреждане и изтриване на дублирани и подобни снимки за Android, Windows, macOS и Linux.'
  })}</script>
  ${stylesHtml}
  <style>${wave1Css}
    .bg-hero{padding:64px 0 36px;text-align:center}
    .bg-hero h1{font-size:clamp(34px,5.6vw,64px);line-height:1.08;margin:14px auto 16px;max-width:900px}
    .bg-grid-4{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:26px}
    @media (max-width:900px){.bg-grid-4{grid-template-columns:repeat(2,1fr)}}
    @media (max-width:540px){.bg-grid-4{grid-template-columns:1fr}}
    .bg-dl-card{padding:22px;border-radius:18px;background:var(--glass);border:1px solid var(--line);display:flex;flex-direction:column;gap:10px;text-align:left}
    .bg-dl-card h3{margin:0;font-size:19px}
    .bg-dl-card p{margin:0;color:var(--muted);font-size:13.5px}
    .bg-apk-note{margin-top:18px;padding:16px 20px;border-radius:16px;background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.3);font-size:14px;color:var(--text);text-align:left}
    .bg-feat-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:24px}
    @media (max-width:820px){.bg-feat-grid{grid-template-columns:1fr}}
    .bg-feat{padding:22px;border-radius:18px;background:var(--glass);border:1px solid var(--line);text-align:left}
    .bg-feat h3{margin:0 0 6px;font-size:17px}
    .bg-feat p{margin:0;font-size:14px;color:var(--muted)}
  </style>
</head>
<body>
  <header class="nav scrolled" id="top">
    <div class="wrap nav-inner">
      <a class="brand" href="/bg/"><span>ChronoVault</span></a>
      <nav class="nav-links">
        <a href="#download">Изтегли</a>
        <a href="#features">Функции</a>
        <a href="#changelog">Промени</a>
        <a href="#feedback">Идея / Бъг</a>
      </nav>
      <div class="nav-right-group">
        <a class="nav-lang-pill" href="/" title="English version">🇬🇧 EN</a>
        <a class="nav-coffee-pill" href="/go/coffee?src=bg_site" target="_blank" rel="noopener">☕ <span class="hide-sm">Подкрепи</span></a>
        <a class="btn btn-sm btn-primary" href="#download">Изтегли безплатно</a>
      </div>
    </div>
  </header>

  <main>
    <section class="bg-hero">
      <div class="wrap">
        <span class="pill"><span class="pill-dot"></span><span data-cv="version-label">v${version}</span> · 100% Офлайн · На Български и Английски</span>
        <h1>Подреди снимките си и изчисти дубликатите — <span class="grad">безплатно и офлайн.</span></h1>
        <p class="lead">Намира точни дубликати и почти еднакви серийни снимки на <strong>Android, Windows, macOS и Linux</strong>. <strong>Без реклами, без абонамент и без качване в облака.</strong></p>

        <div class="reel-spotlight" style="margin-top:32px">
          <div class="reel-phone-frame">
            <video src="/media/chronovault_android_reel_18s.mp4" poster="/media/chronovault_android_reel_poster.jpg" autoplay muted loop playsinline controls preload="metadata"></video>
          </div>
          <div class="reel-copy">
            <span class="reel-badge">Реален запис на приложението · 18 сек</span>
            <h3>Освободи гигабайти място за минути — със сигурно Кошче.</h3>
            <p>ChronoVault автоматично запазва най-ясната снимка и премества излишните дубликати в Кошче с мигновено възстановяване. Оригиналните ти файлове никога не се променят или копират.</p>
            <div class="reel-points">
              <span>Напълно безплатно</span>
              <span>Нула реклами</span>
              <span>100% Български език</span>
              <span>Преносимо на USB</span>
            </div>
            <div class="reel-actions">
              <a class="btn btn-sm btn-primary" href="#download">Изтегли за Android / PC</a>
              <a class="btn btn-sm btn-ghost" href="/">Try Interactive Demo (EN)</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="download" style="padding:48px 0">
      <div class="wrap">
        <div class="sec-head">
          <span class="eyebrow">Изтегляне · <span data-cv="version-label">v${version}</span></span>
          <h2>Избери твоето устройство</h2>
        </div>
        <div class="bg-grid-4">
          <article class="bg-dl-card">
            <h3>Android</h3>
            <p>Android 7+ · Подписан .apk</p>
            <div class="mono" style="font-size:12.5px;color:var(--dim)" data-os-size="android">v${version}</div>
            <a class="btn btn-sm btn-primary" data-os-dl="android" href="${base}/ChronoVault-v${version}-android-arm64.apk">Изтегли .apk</a>
          </article>
          <article class="bg-dl-card">
            <h3>Windows</h3>
            <p>Windows 10/11 · Преносим .zip</p>
            <div class="mono" style="font-size:12.5px;color:var(--dim)" data-os-size="windows">v${version}</div>
            <a class="btn btn-sm btn-primary" data-os-dl="windows" href="${base}/ChronoVault-Portable-v${version}-win-x64.zip">Изтегли .zip</a>
          </article>
          <article class="bg-dl-card">
            <h3>macOS</h3>
            <p>Apple Silicon &amp; Intel · .dmg</p>
            <div class="mono" style="font-size:12.5px;color:var(--dim)" data-os-size="macos">v${version}</div>
            <a class="btn btn-sm btn-primary" data-os-dl="macos" href="${base}/ChronoVault-v${version}-macos-universal.dmg">Изтегли .dmg</a>
          </article>
          <article class="bg-dl-card">
            <h3>Linux</h3>
            <p>x86_64 · Преносим .AppImage</p>
            <div class="mono" style="font-size:12.5px;color:var(--dim)" data-os-size="linux">v${version}</div>
            <a class="btn btn-sm btn-primary" data-os-dl="linux" href="${base}/ChronoVault-v${version}-linux-x64.AppImage">Изтегли .AppImage</a>
          </article>
        </div>
        <div class="bg-apk-note">
          <strong>📱 Бързо инсталиране на Android (2 стъпки):</strong> 1) Изтегли <code>.apk</code> файла и го отвори от Изтегляния. 2) Ако Android попита, разреши <em>„Инсталиране от този източник“</em> (ако Play Protect попита, избери <em>Сканирай</em> или <em>Инсталирай въпреки това</em>). Бъдещите обновления се инсталират директно без загуба на данни!
        </div>
      </div>
    </section>

    <section class="section" id="features" style="padding:36px 0">
      <div class="wrap">
        <div class="sec-head">
          <span class="eyebrow">Защо ChronoVault</span>
          <h2>Създадено за скорост, ред и пълна поверителност.</h2>
        </div>
        <div class="bg-feat-grid">
          <div class="bg-feat">
            <h3>🔍 Точни дубликати и Подобни снимки</h3>
            <p>Открива 100% еднакви копия (SHA-256) и почти еднакви серийни кадри с плъзгач за точност и автоматичен избор на най-острата снимка.</p>
          </div>
          <div class="bg-feat">
            <h3>🛡️ 100% Офлайн · Нула реклами</h3>
            <p>Снимките ти никога не напускат телефона или компютъра. Без регистрация, без проследяване и без месечни такси за облак.</p>
          </div>
          <div class="bg-feat">
            <h3>💾 Преносимо на USB и SD карти</h3>
            <p>Работи с относителни пътища — премести диска на друг компютър и всички етикети, любими и колекции остават непокътнати.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section changelog-sec" id="changelog">
      <div class="wrap">
        <div class="sec-head">
          <span class="eyebrow">История на версиите</span>
          <h2>Какво ново в ChronoVault</h2>
        </div>
        <div class="cl-timeline">
          <article class="cl-entry is-latest">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v${version}</span><span class="cl-pill-latest">Нова</span></div>
              <span class="cl-entry-date mono">${today}</span>
            </div>
            <ul>
              <li><strong>Най-големи файлове и видеа (Десктоп + Android):</strong> Сортиране по размер с филтри <em>Всички · Видеа · ≥ 10 MB · ≥ 50 MB · Снимки</em> и сигурно Кошче.</li>
              <li><strong>Начален екран с 1 докосване за Android:</strong> Бърз старт към <em>Дубликати · Най-големи файлове · Бързо чистене · Разглеждане</em>.</li>
              <li><strong>Бързо чистене по месец:</strong> Плъзни наляво за Кошче, надясно за Запази, нагоре за Любими — с мигновена отмяна.</li>
              <li><strong>Лек UX финес за Android:</strong> Плавно зареждане на миниатюри, етикети с размер и 100% превод.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.14 – v2.10.15</span></div>
              <span class="cl-entry-date mono">2027-01-01</span>
            </div>
            <ul>
              <li><strong>История на промените и Обратна връзка в приложението и сайта:</strong> Предлагай нови идеи или докладвай проблеми (със скрийншоти) за секунди.</li>
              <li><strong>Карта „Освободено място“:</strong> Виж колко гигабайта си спестил офлайн веднага след изпразване на Кошчето.</li>
              <li><strong>100% български превод в Настройки:</strong> Пълно покритие и единична калибрирана тъмна тема Obsidian.</li>
            </ul>
          </article>
          <article class="cl-entry">
            <div class="cl-entry-head">
              <div class="cl-entry-ver"><span>v2.10.13</span></div>
              <span class="cl-entry-date mono">2027-01-01</span>
            </div>
            <ul>
              <li><strong>100% превод на български език:</strong> Проверено покритие на всеки екран, бутон и меню за Android и десктоп.</li>
              <li><strong>Вградено обновяване за Android:</strong> Автоматично изтегляне и стартиране на новата версия без загуба на подредбата.</li>
            </ul>
          </article>
        </div>
      </div>
    </section>

    <section class="section feedback-sec" id="feedback">
      <div class="wrap">
        <div class="sec-head">
          <span class="eyebrow">Директна връзка с разработчика (Крис)</span>
          <h2>Предложи промяна или докладвай проблем</h2>
          <p class="sec-sub">Избери действие по-долу, напиши кратко описание и по желание прикачи или постави скрийншот (<kbd>Ctrl+V</kbd>).</p>
        </div>

        <div class="fb-shell">
          <div class="fb-choice-grid" role="group" aria-label="Избери тип обратна връзка">
            <button type="button" class="fb-choice-card active" data-fb-mode="change" aria-pressed="true">
              <span class="fb-choice-ico" aria-hidden="true">✨</span>
              <span class="fb-choice-body">
                <strong>Предложи промяна</strong>
                <span>Имаш идея за нова функция, по-бързо чистене или удобство?</span>
              </span>
              <span class="fb-choice-check" aria-hidden="true">✓</span>
            </button>
            <button type="button" class="fb-choice-card" data-fb-mode="bug" aria-pressed="false">
              <span class="fb-choice-ico" aria-hidden="true">🐞</span>
              <span class="fb-choice-body">
                <strong>Докладвай проблем (Бъг)</strong>
                <span>Нещо не работи както трябва? Опиши го и прикачи снимка на екрана.</span>
              </span>
              <span class="fb-choice-check" aria-hidden="true">✓</span>
            </button>
          </div>

          <div class="fb-guardrail" id="fbGuardrail">
            <span>🛡️</span>
            <span><strong>Важно:</strong> ChronoVault е чисто приложение за подреждане и чистене на дубликати (без фото-редакция, филтри или изрязване).</span>
          </div>

          <div class="fb-chips-wrap">
            <div class="fb-chips-label">Бързи предложения (натисни за попълване):</div>
            <div class="fb-chips" id="fbChips"></div>
          </div>

          <form id="cvFeedbackForm" class="fb-form-grid" novalidate>
            <input type="text" id="fbWebsite" name="website" autocomplete="off" tabindex="-1" style="position:absolute;left:-9999px;opacity:0;height:0;width:0">
            <div class="fb-field">
              <label>Платформа</label>
              <div class="fb-plat-pills">
                <button type="button" class="fb-plat-btn" data-fb-plat="Android">Android</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="Windows">Windows</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="macOS">macOS</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="Linux">Linux</button>
                <button type="button" class="fb-plat-btn" data-fb-plat="All">Всички</button>
              </div>
            </div>
            <div class="fb-row-2">
              <div class="fb-field">
                <label for="fbTitle">Кратко заглавие</label>
                <input class="fb-input" id="fbTitle" type="text" maxlength="140">
              </div>
              <div class="fb-field">
                <label for="fbContact">Контакт (по желание)</label>
                <input class="fb-input" id="fbContact" type="text" maxlength="120" placeholder="Имейл или профил, ако искаш отговор">
              </div>
            </div>
            <div class="fb-field">
              <label for="fbDetails">Подробности</label>
              <textarea class="fb-textarea" id="fbDetails" maxlength="4000"></textarea>
            </div>
            <div class="fb-field">
              <label>Скрийншоти / Снимки (по желание · до 3 файла)</label>
              <div class="fb-dropzone" id="fbDropzone">
                <input type="file" id="fbFiles" accept="image/*" multiple>
                <div class="fb-dz-title">📎 Провлачи снимки тук, натисни за избор или постави с Ctrl+V</div>
                <div class="fb-dz-sub">PNG, JPG или WebP · автоматично оптимизиране</div>
              </div>
              <div class="fb-previews" id="fbPreviews"></div>
            </div>
            <div class="fb-submit-row">
              <div class="fb-status" id="fbStatus" role="status" aria-live="polite"></div>
              <button type="submit" class="btn btn-lg btn-primary" id="fbSubmitBtn">✨ Изпрати предложение</button>
            </div>
          </form>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="wrap foot-inner">
      <div class="brand"><span>ChronoVault</span></div>
      <div class="foot-links">
        <span>Безплатен офлайн софтуер · <span data-cv="version-label">v${version}</span></span> ·
        <a class="foot-cl" href="/">English</a> ·
        <a class="foot-cl" href="/go/coffee?src=bg_site" target="_blank" rel="noopener">☕ Почерпи Крис с кафе</a>
      </div>
      <a class="btn btn-sm btn-ghost" href="#top">Нагоре ↑</a>
    </div>
  </footer>

  <div class="coffee-toast" id="coffeeToast" role="status" aria-live="polite">
    <div class="ct-head">
      <div class="ct-title">🎉 Изтеглянето започна!</div>
      <button type="button" class="ct-close" id="coffeeToastClose" aria-label="Затвори">×</button>
    </div>
    <p class="ct-body">ChronoVault е <strong>100% безплатно и без реклами</strong>. Ако ти спести време или гигабайти място, може да почерпиш Крис с кафе.</p>
    <div class="ct-actions">
      <a class="ct-coffee-btn" href="/go/coffee?src=download_toast" target="_blank" rel="noopener">☕ Почерпи с кафе</a>
      <a class="ct-fb-link" href="#feedback">Предложи промяна / бъг</a>
    </div>
  </div>

  <script>${wave1Js}</script>
  <script>
  fetch('/api/release').then(function(r){return r.json()}).then(function(rel){
    if(!rel||!rel.available)return;
    function fmtB(b){if(!b)return'';var m=b/1048576;return(m>=10?Math.round(m):m.toFixed(1))+' MB';}
    if(rel.version)document.querySelectorAll('[data-cv="version-label"]').forEach(function(el){el.textContent='v'+rel.version;});
    ['windows','macos','linux','android'].forEach(function(k){
      var item=rel[k]; if(!item)return;
      var sz=document.querySelector('[data-os-size="'+k+'"]');
      var btn=document.querySelector('[data-os-dl="'+k+'"]');
      if(sz&&item.sizeBytes)sz.textContent=fmtB(item.sizeBytes)+' · v'+(rel.version||'${version}');
      if(btn&&item.url){btn.href=item.url;btn.setAttribute('download',item.fileName||'');}
    });
  }).catch(function(){});
  try{
    if(!sessionStorage.getItem('cv_visited')){
      sessionStorage.setItem('cv_visited','1');
      fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event:'Visit',language:'bg',referrer:document.referrer||'Direct',device:/Android|iPhone|Mobile/i.test(navigator.userAgent)?'Mobile':'Desktop'}),keepalive:true}).catch(function(){});
    }
  }catch(_){}
  </script>
</body>
</html>`;

fs.writeFileSync(path.join(outDir, 'bg', 'index.html'), bgHtml, 'utf8');

// --- Generate sitemap.xml & robots.txt ---
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${siteUrl}/</loc>
    <xhtml:link rel="alternate" hreflang="en" href="${siteUrl}/"/>
    <xhtml:link rel="alternate" hreflang="bg" href="${siteUrl}/bg/"/>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${siteUrl}/bg/</loc>
    <xhtml:link rel="alternate" hreflang="bg" href="${siteUrl}/bg/"/>
    <xhtml:link rel="alternate" hreflang="en" href="${siteUrl}/"/>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
</urlset>
`;
fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml, 'utf8');

const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap.xml
`;
fs.writeFileSync(path.join(outDir, 'robots.txt'), robotsTxt, 'utf8');

console.log(`Built Cloudflare site -> ${outDir} (EN + /bg + sitemap.xml + robots.txt, v${version}, repo=${repo})`);
NODE
