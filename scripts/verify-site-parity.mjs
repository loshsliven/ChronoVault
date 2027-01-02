#!/usr/bin/env node
/**
 * ChronoVault Truth & Parity Inspector (`node scripts/verify-site-parity.mjs`)
 * Zero-token automated audit ensuring the website, /bg page, sandbox, README,
 * videos, and all 4 OS distros accurately match the real app (no false advertising).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (rel) => {
  const p = path.join(root, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
};

const issues = [];
const warnings = [];
const ok = [];

// 1. Version Parity
const tauriConf = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json') || '{}');
const appVer = tauriConf.version || 'unknown';
const updaterTs = read('apps/desktop/src/utils/updater.ts');
const fallbackMatch = updaterTs.match(/APP_FALLBACK_VERSION\s*=\s*['"]([^'"]+)['"]/);
const fallbackVer = fallbackMatch ? fallbackMatch[1] : 'missing';

const gasCode = read('site/gas/Code.gs');
const gasVerMatch = gasCode.match(/VERSION:\s*['"]([^'"]+)['"]/);
const gasVer = gasVerMatch ? gasVerMatch[1] : 'missing';

const cfEn = read('site/cloudflare/public/index.html');
const cfBg = read('site/cloudflare/public/bg/index.html');
const hasEnVer = cfEn.includes(`v${appVer}`);
const hasBgVer = cfBg.includes(`v${appVer}`);

if (appVer === fallbackVer && hasEnVer && hasBgVer) {
  ok.push(`Version parity OK: v${appVer} across tauri.conf.json, updater.ts, EN site & /bg/ site`);
} else {
  issues.push(`Version drift: tauri.conf=${appVer}, updater=${fallbackVer}, EN_site=${hasEnVer}, BG_site=${hasBgVer}`);
}
if (gasVer !== appVer) {
  warnings.push(`GAS Code.gs CONFIG.VERSION is v${gasVer} (app is v${appVer}) — update on next GAS deploy`);
}

// 2. Theme Count & Name Parity (Single Dark Theme + Light Theme)
const settingsTs = read('apps/desktop/src/utils/settings.ts');
const themeIds = [...settingsTs.matchAll(/id:\s*'(light|obsidian|slate|warm)'/g)].map((m) => m[1]);
const staleThemeTerms = ['4 themes', 'four themes', 'Midnight Slate', 'Warm Film', '4-theme'];
const filesToScan = [
  ['site/cloudflare/public/index.html', cfEn],
  ['site/cloudflare/public/bg/index.html', cfBg],
  ['README.md', read('README.md')],
];
let themeDrift = false;
for (const [fname, content] of filesToScan) {
  for (const term of staleThemeTerms) {
    if (content.toLowerCase().includes(term.toLowerCase())) {
      issues.push(`Stale theme claim in ${fname}: found "${term}" (app now has ${themeIds.length} themes: ${themeIds.join(', ')})`);
      themeDrift = true;
    }
  }
}
if (!themeDrift) {
  ok.push(`Theme parity OK: ${themeIds.length} themes (${themeIds.join(', ')}), no stale multi-dark claims on site/README`);
}

// 3. 4-OS Distribution Parity (Windows, macOS, Linux, Android)
const workerJs = read('site/cloudflare/worker.js');
const releaseYml = read('.github/workflows/release.yml');
const requiredOs = ['windows', 'macos', 'linux', 'android'];
const missingOs = requiredOs.filter(
  (os) => !cfEn.toLowerCase().includes(os) || !cfBg.toLowerCase().includes(os) || !workerJs.toLowerCase().includes(os)
);
if (missingOs.length === 0) {
  ok.push('4-OS parity OK: Windows, macOS, Linux & Android present in EN site, /bg/ site & Worker API');
} else {
  issues.push(`OS parity mismatch: missing [${missingOs.join(', ')}] in site or worker`);
}
if (!releaseYml.includes('android') && !releaseYml.includes('apk')) {
  warnings.push('CI release.yml does not build Android .apk automatically (verify scripts/build-android.sh is run per release)');
}

// 4. Zero-Editing Promise Check
try {
  execSync('bash scripts/verify-no-editing.sh', { cwd: root, stdio: 'pipe' });
  ok.push('Zero-editing promise verified (verify-no-editing.sh passed)');
} catch {
  issues.push('Zero-editing check FAILED (verify-no-editing.sh) — contradicts website promise!');
}

// 5. Visual Assets & Sandbox Freshness Check
const now = Date.now();
const dayMs = 86400000;
const visualFiles = [
  'site/cloudflare/public/media/chronovault_android_reel_18s.mp4',
  'marketing/ingredients/ui_v281_dark.png',
  'site/gas/Script.html',
];
for (const rel of visualFiles) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    issues.push(`Missing visual/sandbox asset: ${rel}`);
    continue;
  }
  const ageDays = Math.floor((now - fs.statSync(full).mtimeMs) / dayMs);
  if (ageDays > 30) {
    warnings.push(`Visual/sandbox may be stale (${ageDays}d old): ${rel} — review & re-record if UI changed`);
  } else {
    ok.push(`Fresh visual/sandbox (${ageDays}d old): ${rel}`);
  }
}

// 6. Ko-fi & Feedback Hub Wiring Check
const fbTab = read('apps/desktop/src/components/FeedbackChangelogTab.tsx');
const gratitudeTs = read('apps/desktop/src/utils/gratitude.ts');
if (
  workerJs.includes('/go/coffee') &&
  workerJs.includes('/api/request') &&
  cfEn.includes('/go/coffee') &&
  (fbTab.includes('/api/request') || gratitudeTs.includes('/api/request'))
) {
  ok.push('Support (/go/coffee) & Feedback Hub (/api/request) wired across Worker, Web & App');
} else {
  issues.push('Missing /go/coffee or /api/request wiring in Worker, Website, or App');
}

// Report
console.log(`\n=== ChronoVault Truth & Parity Inspector (v${appVer}) ===\n`);
ok.forEach((m) => console.log(`  [PASS] ${m}`));
if (warnings.length) {
  console.log('');
  warnings.forEach((m) => console.log(`  [WARN] ${m}`));
}
if (issues.length) {
  console.log('');
  issues.forEach((m) => console.log(`  [FAIL] ${m}`));
  console.log(`\nResult: ${issues.length} parity issue(s) found.\n`);
  process.exit(1);
}
console.log(`\nResult: ALL PARITY CHECKS PASSED (${warnings.length} warning(s)).\n`);
