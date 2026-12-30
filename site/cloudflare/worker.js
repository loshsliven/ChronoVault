/**
 * ChronoVault Cloudflare Worker
 * - Serves static landing page from ASSETS (`site/cloudflare/public`)
 * - `/api/track`: server-side country detection -> GAS Sheet webhook (returns ONLY public `{ visits, downloads }`; OS/country/referrer breakdown stays strictly private in the admin Google Sheet!)
 * - `/api/release`: edge-cached (10m) GitHub Releases metadata so Windows/macOS/Linux sizes & links stay auto-synced.
 */
const GITHUB_REPO = 'loshsliven/ChronoVault';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/track') {
      if (request.method === 'GET') return handleGetStats(env);
      if (request.method === 'POST') return handleTrack(request, env);
      return new Response('Method Not Allowed', { status: 405 });
    }
    if (url.pathname === '/api/release') {
      return handleGetRelease();
    }
    return env.ASSETS.fetch(request);
  },
};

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
    const cf = request.cf || {};
    const countryCode = (cf.country || body.countryCode || '').toUpperCase().slice(0, 2);
    let countryName = body.countryName || countryCode || 'Unknown';
    if (countryCode && (!body.countryName || body.countryName === countryCode)) {
      try {
        const dn = new Intl.DisplayNames(['en'], { type: 'region' });
        countryName = dn.of(countryCode) || countryCode;
      } catch (_) {}
    }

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
    const win = pick(/win.*\.zip$/i);
    const mac = pick(/macos.*\.dmg$/i);
    const lin = pick(/linux.*\.AppImage$/i);
    const and = pick(/android.*\.apk$/i);
    const fmt = (a) => (a ? { url: a.browser_download_url, sizeBytes: a.size, fileName: a.name } : null);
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
