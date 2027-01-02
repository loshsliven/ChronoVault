/**
 * ChronoVault Cloudflare Worker
 * - Serves static landing pages from ASSETS (`site/cloudflare/public`, including `/bg/`)
 * - `/go/coffee?src=<source>`: privacy-safe Ko-fi redirect (`https://ko-fi.com/chris11111`) with anonymous click attribution
 * - `/api/request`: interactive "Request a Change" & "Report a Bug" submission endpoint (text + up to 3 screenshots -> GAS Sheet + Drive)
 * - `/api/track`: server-side country detection -> GAS Sheet webhook (returns ONLY public `{ visits, downloads }`)
 * - `/api/release`: edge-cached (2m) GitHub Releases metadata so Windows/macOS/Linux/Android sizes & links stay auto-synced.
 */
const GITHUB_REPO = 'loshsliven/ChronoVault';
const KOFI_URL = 'https://ko-fi.com/chris11111';

// Lightweight per-isolate rate limiter for /api/request (max 6 submissions per 10 min per IP)
const requestRateMap = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_HITS = 6;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Handle CORS preflight for in-app explicit feedback submission
    if (request.method === 'OPTIONS' && (url.pathname === '/api/request' || url.pathname === '/api/track')) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (url.pathname === '/go/coffee') {
      return handleCoffeeRedirect(request, env, ctx, url);
    }

    if (url.pathname === '/api/request') {
      if (request.method === 'POST') return handleFeedbackRequest(request, env);
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (url.pathname === '/api/track') {
      if (request.method === 'GET') return handleGetStats(env);
      if (request.method === 'POST') return handleTrack(request, env);
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (url.pathname === '/api/release') {
      return handleGetRelease();
    }

    // Normalize `/bg` -> `/bg/`
    if (url.pathname === '/bg') {
      return Response.redirect(`${url.origin}/bg/`, 301);
    }

    return env.ASSETS.fetch(request);
  },
};

function detectCountry(request, fallbackCode = '', fallbackName = '') {
  const cf = request.cf || {};
  const countryCode = (cf.country || fallbackCode || '').toUpperCase().slice(0, 2);
  let countryName = fallbackName || countryCode || 'Unknown';
  if (countryCode && (!fallbackName || fallbackName === countryCode)) {
    try {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      countryName = dn.of(countryCode) || countryCode;
    } catch (_) {}
  }
  return { countryCode, countryName };
}

function detectUaMeta(request) {
  const ua = request.headers.get('User-Agent') || '';
  const device = /Android|iPhone|iPad|Mobile/i.test(ua) ? 'Mobile' : 'Desktop';
  const visitorOs = /Android/i.test(ua)
    ? 'Android'
    : /Windows/i.test(ua)
      ? 'Windows'
      : /Mac OS|Macintosh/i.test(ua)
        ? 'macOS'
        : /Linux/i.test(ua)
          ? 'Linux'
          : 'Unknown';
  const lang = (request.headers.get('Accept-Language') || '').split(',')[0].slice(0, 16);
  return { device, visitorOs, language: lang };
}

function handleCoffeeRedirect(request, env, ctx, url) {
  const src = (url.searchParams.get('src') || 'direct').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'direct';
  const webhook = env.GAS_WEBHOOK_URL;
  if (webhook) {
    const { countryCode, countryName } = detectCountry(request);
    const { device, visitorOs, language } = detectUaMeta(request);
    const referrer = (request.headers.get('Referer') || 'Direct').slice(0, 80);
    const payload = {
      event: 'CoffeeClick',
      src,
      placement: src,
      countryCode,
      countryName,
      visitorOs,
      device,
      language,
      referrer,
    };
    ctx.waitUntil(
      fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'follow',
      }).catch(() => {})
    );
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: KOFI_URL,
      'Cache-Control': 'no-store',
    },
  });
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = requestRateMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    requestRateMap.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= RATE_MAX_HITS) return false;
  entry.count += 1;
  return true;
}

async function handleFeedbackRequest(request, env) {
  const webhook = env.GAS_WEBHOOK_URL;
  if (!webhook) return json({ ok: false, error: 'Webhook not configured' }, 500);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkRateLimit(ip)) {
    return json({ ok: false, error: 'Too many submissions. Please try again in a few minutes.' }, 429);
  }

  try {
    const body = await request.json();

    // Honeypot spam trap: bots fill hidden `website` field
    if (body && typeof body.website === 'string' && body.website.trim().length > 0) {
      return json({ ok: true, accepted: true });
    }

    const type = String(body.type || 'change').toLowerCase().includes('bug') ? 'bug' : 'change';
    const title = String(body.title || '').trim().slice(0, 140);
    const details = String(body.details || '').trim().slice(0, 4000);
    if (!details && !title) {
      return json({ ok: false, error: 'Please describe your idea or bug before submitting.' }, 400);
    }

    const attachments = [];
    if (Array.isArray(body.attachments)) {
      for (const att of body.attachments.slice(0, 3)) {
        if (!att || typeof att.dataBase64 !== 'string') continue;
        const mime = String(att.mimeType || 'image/png');
        if (!mime.startsWith('image/')) continue;
        // ~5 MB raw ≈ 6.8M base64 chars
        if (att.dataBase64.length > 7_000_000) {
          return json({ ok: false, error: 'Each screenshot must be under 5 MB.' }, 413);
        }
        attachments.push({
          name: String(att.name || 'screenshot').slice(0, 64),
          mimeType: mime,
          dataBase64: att.dataBase64,
        });
      }
    }

    const { countryCode, countryName } = detectCountry(request, body.countryCode, body.countryName);
    const payload = {
      event: 'Request',
      type,
      title: title || (type === 'bug' ? 'Bug report' : 'Change request'),
      details,
      platform: String(body.platform || 'All').slice(0, 24),
      language: String(body.language || 'EN').slice(0, 12).toUpperCase(),
      contact: String(body.contact || '').trim().slice(0, 120),
      version: String(body.version || '').trim().slice(0, 24),
      countryCode,
      countryName,
      attachments,
    };

    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });
    const data = await res.json().catch(() => ({ ok: res.ok }));
    if (!res.ok || data.ok === false) {
      return json({ ok: false, error: data.error || 'Could not save submission' }, 502);
    }
    return json({ ok: true, type, attachmentCount: attachments.length });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 400);
  }
}

function publicStatsOnly(raw) {
  return {
    visits: typeof raw?.visits === 'number' ? raw.visits : 0,
    downloads: typeof raw?.downloads === 'number' ? raw.downloads : 0,
  };
}

async function handleGetStats(env) {
  const webhook = env.GAS_WEBHOOK_URL;
  if (!webhook) return json({ visits: 0, downloads: 0 });
  try {
    const res = await fetch(`${webhook}?action=stats`, { redirect: 'follow' });
    const data = await res.json();
    return json(publicStatsOnly(data), 200, 'public, max-age=30');
  } catch (_) {
    return json({ visits: 0, downloads: 0 }, 200, 'no-store');
  }
}

async function handleTrack(request, env) {
  const webhook = env.GAS_WEBHOOK_URL;
  if (!webhook) return json({ ok: false }, 500);
  try {
    const body = await request.json();
    const { countryCode, countryName } = detectCountry(request, body.countryCode, body.countryName);

    const enriched = {
      event: body.event === 'Download' ? 'Download' : 'Visit',
      countryCode,
      countryName,
      downloadOs: body.downloadOs || '',
      visitorOs: body.visitorOs || '',
      device: body.device || 'Desktop',
      language: body.language || '',
      referrer: body.referrer || 'Direct',
      placement: body.placement || '',
      sandbox: body.sandbox || 'No',
    };

    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(enriched),
      redirect: 'follow',
    });
    const data = await res.json();
    return json({ ok: true, stats: publicStatsOnly(data?.stats || data) });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}

async function handleGetRelease() {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { 'User-Agent': 'ChronoVault-Worker', Accept: 'application/vnd.github+json' },
      cf: { cacheTtl: 120, cacheEverything: true },
    });
    if (!res.ok) return json({ available: false }, 200, 'public, max-age=60');
    const rel = await res.json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const pick = (re) => assets.find((a) => re.test(a.name || ''));
    const shaAsset = pick(/^SHA256SUMS\.txt$/i);
    const shaMap = {};
    if (shaAsset && shaAsset.browser_download_url) {
      try {
        const sRes = await fetch(shaAsset.browser_download_url, {
          headers: { 'User-Agent': 'ChronoVault-Worker' },
          cf: { cacheTtl: 120, cacheEverything: true },
        });
        if (sRes.ok) {
          const text = await sRes.text();
          for (const line of text.split(/\r?\n/)) {
            const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
            if (m) shaMap[m[2].trim()] = m[1].toLowerCase();
          }
        }
      } catch (_) {}
    }
    const win = pick(/win.*\.zip$/i);
    const mac = pick(/macos.*\.dmg$/i);
    const lin = pick(/linux.*\.AppImage$/i);
    const and = pick(/android.*\.apk$/i);
    const fmt = (a) =>
      a
        ? {
            url: a.browser_download_url,
            sizeBytes: a.size,
            fileName: a.name,
            sha256: shaMap[a.name] || '',
          }
        : null;
    return json(
      {
        available: true,
        version,
        released: (rel.published_at || '').slice(0, 10),
        notes: typeof rel.body === 'string' ? rel.body.slice(0, 4000) : '',
        releaseUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases/tag/v${version}`,
        windows: fmt(win),
        macos: fmt(mac),
        linux: fmt(lin),
        android: fmt(and),
      },
      200,
      'public, max-age=120'
    );
  } catch (_) {
    return json({ available: false }, 200, 'public, max-age=60');
  }
}

function json(data, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'Access-Control-Allow-Origin': '*',
    },
  });
}
