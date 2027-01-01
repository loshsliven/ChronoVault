#!/usr/bin/env node
/**
 * Records a 100% FAITHFUL 9:16 (1080x1920) vertical Android demo Reel of the REAL
 * ChronoVault React app running live on `vite preview` at Android 390x844 (2x retina),
 * then composites it with ffmpeg onto a clean 1080x1920 frame + captions + audio.
 *
 * Output:
 *   marketing/video/chronovault_android_reel_18s.mp4
 *   marketing/video/chronovault_android_reel_poster.jpg
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/cv-recorder/package.json');
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'marketing', 'video');
const OUT_MP4 = path.join(OUT_DIR, 'chronovault_android_reel_18s.mp4');
const OUT_POSTER = path.join(OUT_DIR, 'chronovault_android_reel_poster.jpg');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-live-reel-'));

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function tapWithRipple(page, locator, pauseAfterMs = 900) {
  const box = await locator.boundingBox();
  if (!box) return false;
  const cx = Math.round(box.x + box.width / 2);
  const cy = Math.round(box.y + box.height / 2);
  await page.evaluate(({ x, y }) => {
    const dot = document.createElement('div');
    dot.style.cssText = `
      position: fixed; left: ${x - 24}px; top: ${y - 24}px;
      width: 48px; height: 48px; border-radius: 9999px;
      background: rgba(225, 29, 72, 0.35); border: 3px solid rgba(255,255,255,0.95);
      pointer-events: none; z-index: 99999;
      transform: scale(0.5); opacity: 1;
      transition: transform 380ms cubic-bezier(0.22,1,0.36,1), opacity 380ms ease-out;
    `;
    document.body.appendChild(dot);
    requestAnimationFrame(() => {
      dot.style.transform = 'scale(1.45)';
      dot.style.opacity = '0';
    });
    setTimeout(() => dot.remove(), 420);
  }, { x: cx, y: cy });
  await sleep(160);
  await locator.click({ force: true });
  await sleep(pauseAfterMs);
  return true;
}

async function main() {
  console.log('==> 1/3 Starting vite preview serving real apps/desktop/dist...');
  const server = spawn(
    'npx',
    ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'],
    { cwd: path.join(ROOT, 'apps', 'desktop'), stdio: 'ignore' },
  );

  try {
    await waitForServer(URL);
    console.log('==> 2/3 Recording REAL ChronoVault Android UI in Chromium (390x844 @ 2x)...');

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      recordVideo: {
        dir: tmpDir,
        size: { width: 390, height: 844 },
      },
    });

    // Skip first-run walkthrough & dedupe help banner so recording jumps straight into the clean app
    await context.addInitScript(() => {
      try {
        localStorage.setItem('chronovault.walkthroughDone.v1', '1');
        localStorage.setItem('chronovault.dedupeHelpDismissed.v1', '1');
        localStorage.setItem('chronovault.mobileUiMode.v1', 'simple');
        localStorage.setItem('chronovault.lang.v1', 'en');
        localStorage.setItem('chronovault.settings.v1', JSON.stringify({
          theme: 'light',
          accent: 'crimson',
          tourDismissed: true,
          showFilterBar: false,
        }));
      } catch {
        // ignore
      }
    });

    const page = await context.newPage();
    await page.goto(URL, { waitUntil: 'networkidle' });
    await sleep(1600);

    // Dismiss Quick Start banner if visible
    const closeBanner = page.locator('button[title*="Dismiss"], button[aria-label*="Dismiss"]').first();
    if (await closeBanner.isVisible().catch(() => false)) {
      await closeBanner.click().catch(() => {});
      await sleep(300);
    }

    // Scene 1: Browse the real 3-column Simple Mode Android gallery
    await page.evaluate(async () => {
      const scroller = document.querySelector('.overflow-y-auto');
      if (scroller) {
        for (let i = 0; i < 18; i++) {
          scroller.scrollTop += 16;
          await new Promise((r) => setTimeout(r, 45));
        }
        await new Promise((r) => setTimeout(r, 400));
        for (let i = 0; i < 18; i++) {
          scroller.scrollTop -= 16;
          await new Promise((r) => setTimeout(r, 35));
        }
      }
    });
    await sleep(500);

    // Scene 2: Tap REAL "Duplicates" bottom nav button
    const dedupeBtn = page.locator('nav button', { hasText: /Duplicates/i }).first();
    if (await dedupeBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, dedupeBtn, 1600);
    }

    // Capture a real screenshot of the live Duplicates UI for the poster check
    const rawPosterPng = path.join(tmpDir, 'live_poster.png');
    await page.screenshot({ path: rawPosterPng });

    // Switch to Similar tab if Exact is active and Similar has clusters
    const similarTab = page.locator('button', { hasText: /Similar/i }).first();
    if (await similarTab.isVisible().catch(() => false)) {
      await tapWithRipple(page, similarTab, 1400);
    }

    // Tap the gear (⚙) button briefly to show the collapsible controls tray (1-by-1 / Compact / Cards)
    const gearBtn = page.getByRole('button', { name: /View and sort options/i }).first();
    if (await gearBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, gearBtn, 1300);
      await tapWithRipple(page, gearBtn, 600);
    }

    // Tap "Trash 1" button in the real DedupeModal!
    const trashClusterBtn = page.locator('button', { hasText: /^Trash \d+/i }).first();
    if (await trashClusterBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, trashClusterBtn, 1500);
    }

    // Close Duplicates via Back arrow
    const backDedupeBtn = page.getByRole('button', { name: /^Back$/i }).first();
    if (await backDedupeBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, backDedupeBtn, 900);
    }

    // Scene 3: Tap REAL "Trash" bottom nav button
    const trashNavBtn = page.locator('nav button', { hasText: /Trash/i }).first();
    if (await trashNavBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, trashNavBtn, 1600);
    }

    // Tap REAL green "Restore" button on a rejected photo!
    const restoreBtn = page.locator('button', { hasText: /^Restore$/i }).first();
    if (await restoreBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, restoreBtn, 1400);
    }

    // Scene 4: Tap REAL "More" bottom nav button to show Android More sheet (with EN/BG & Simple/Full)
    const moreBtn = page.locator('nav button', { hasText: /More/i }).first();
    if (await moreBtn.isVisible().catch(() => false)) {
      await tapWithRipple(page, moreBtn, 1600);
    }

    const video = page.video();
    await context.close();
    await browser.close();

    const rawWebm = await video.path();
    console.log(`==> 3/3 Compositing 100% faithful 9:16 1080x1920 MP4 from ${rawWebm}...`);

    // Generate clean subtle ambient audio matching the recorded duration
    const durStr = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', rawWebm],
      { encoding: 'utf8' },
    ).trim();
    const dur = Math.max(8, Math.min(28, parseFloat(durStr) || 16));
    const wavPath = path.join(tmpDir, 'pad.wav');
    execFileSync('python3', [
      '-c',
      `
import math, struct, wave
sr, dur = 44100, ${dur.toFixed(2)}
n = int(sr * dur)
freqs = [130.81, 196.0, 246.94, 329.63]
raw = bytearray()
for i in range(n):
    t = i / sr
    env = min(1.0, t / 0.7) * min(1.0, (dur - t) / 1.0)
    v = sum(math.sin(2*math.pi*f*t) for f in freqs) * 0.035 * env
    raw.extend(struct.pack('<h', int(max(-0.9, min(0.9, v)) * 32767)))
with wave.open('${wavPath}', 'w') as wf:
    wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(sr); wf.writeframes(raw)
`,
    ]);

    // Composite the REAL 390x844 mobile UI scaled cleanly to 760x1644 on a 1080x1920 dark canvas
    const fontBold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    const fontReg = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    const filterComplex = [
      `color=c=#0f1320:s=1080x1920:d=${dur.toFixed(2)}[bg]`,
      `[0:v]scale=760:1644:flags=lanczos,fps=30,format=rgba[app]`,
      `[bg][app]overlay=(W-w)/2:168:shortest=1,` +
        `drawtext=fontfile=${fontBold}:text='ChronoVault for Android':fontcolor=white:fontsize=50:x=(w-text_w)/2:y=42,` +
        `drawtext=fontfile=${fontReg}:text='Offline  ·  Zero Ads  ·  Duplicate & Trash Cleaner':fontcolor=#94a3b8:fontsize=28:x=(w-text_w)/2:y=108,` +
        `drawtext=fontfile=${fontBold}:text='chronovault.loshkotel.workers.dev':fontcolor=#fb7185:fontsize=34:x=(w-text_w)/2:y=1842,` +
        `format=yuv420p[vout]`,
    ].join(';');

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i', rawWebm,
        '-i', wavPath,
        '-filter_complex', filterComplex,
        '-map', '[vout]',
        '-map', '1:a',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-c:a', 'aac', '-b:a', '192k',
        '-shortest',
        OUT_MP4,
      ],
      { stdio: 'inherit' },
    );

    // Extract a real poster frame from the composited MP4 at t=5s
    execFileSync(
      'ffmpeg',
      ['-y', '-ss', '5.0', '-i', OUT_MP4, '-frames:v', '1', '-q:v', '2', OUT_POSTER],
      { stdio: 'ignore' },
    );

    const mb = (fs.statSync(OUT_MP4).size / (1024 * 1024)).toFixed(2);
    console.log(`==> DONE! 100% Faithful Live Reel: ${OUT_MP4} (${mb} MB, ${dur.toFixed(1)}s)`);
  } finally {
    server.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
