/**
 * Cloudflare Pages Function: /api/track
 *
 * - Reads visitor country & city directly from Cloudflare edge headers (`request.cf.country`, `request.cf.city`),
 *   so ad-blockers never block geo detection and zero third-party IP APIs are needed.
 * - Forwards the privacy-friendly event payload to your private GAS webhook (`GAS_WEBHOOK_URL` env var),
 *   which appends the row to your existing Google Sheet and returns live visit/download counters.
 * - GET /api/track returns current live counters (cached briefly at edge or fetched from GAS).
 */
export async function onRequestGet({ env }) {
  const webhook = env.GAS_WEBHOOK_URL;
  if (!webhook) {
    return json({ visits: 0, downloads: 0, downloadsByOs: { windows: 0, macos: 0, linux: 0 } });
  }
  try {
    const res = await fetch(`${webhook}?action=stats`, { redirect: 'follow' });
    const data = await res.json();
    return json(data, 200, 'public, max-age=30');
  } catch (err) {
    return json({ error: 'Stats temporarily unavailable' }, 502);
  }
}

export async function onRequestPost({ request, env }) {
  const webhook = env.GAS_WEBHOOK_URL;
  if (!webhook) {
    return json({ ok: false, error: 'GAS_WEBHOOK_URL not configured' }, 500);
  }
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
    return json(data);
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}

function json(data, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}
