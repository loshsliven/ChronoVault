/**
 * ChronoVault — public download page & headless analytics webhook (Google Apps Script).
 *
 * Deploy:  Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone.
 * Works both as the live GAS landing page AND as the headless Google Sheet webhook
 * for the migrated Cloudflare Pages site (via doPost / doGet?action=stats).
 */
const CONFIG = {
  VERSION: '2.10.0',
  RELEASED: '2026-12-29',

  // Per-OS release definitions. Set directUrl (e.g. GitHub Releases) or driveId (Google Drive).
  RELEASES: {
    windows: {
      label: 'Windows',
      arch: 'Windows 10/11 · x64',
      format: 'Portable .zip',
      driveId: '102wzaQ-bkA1pr8miWP2YcGOu-9P4hyPP',
      directUrl: '',
      sha256: '24bcabf4de6079b5dc01db2e5ac83fc18e472b9c255fdf705b4ecfe36b9657fa',
      sizeBytes: 39994302,
      fileName: 'ChronoVault-Portable-v2.10.0-win-x64.zip'
    },
    macos: {
      label: 'macOS',
      arch: 'Apple Silicon & Intel',
      format: 'Universal .dmg',
      driveId: '',
      directUrl: 'https://github.com/loshsliven/ChronoVault/releases/download/v2.10.0/ChronoVault-v2.10.0-macos-universal.dmg',
      sha256: '',
      sizeBytes: 0,
      fileName: 'ChronoVault-v2.10.0-macos-universal.dmg'
    },
    linux: {
      label: 'Linux',
      arch: 'x86_64 · AppImage',
      format: 'Portable .AppImage',
      driveId: '',
      directUrl: 'https://github.com/loshsliven/ChronoVault/releases/download/v2.10.0/ChronoVault-v2.10.0-linux-x64.AppImage',
      sha256: '6e0d0cc51dd42325c55b64de6956325aab88d5718d546f90cff60fb43f7e9e22',
      sizeBytes: 115042808,
      fileName: 'ChronoVault-v2.10.0-linux-x64.AppImage'
    },
    android: {
      label: 'Android',
      arch: 'Android 7+ · arm64 & armv7',
      format: 'Signed .apk',
      driveId: '',
      directUrl: 'https://github.com/loshsliven/ChronoVault/releases/download/v2.10.0/ChronoVault-v2.10.0-android-arm64.apk',
      sha256: '87eeec239323a60a9249dfd3fc31bd4210ec743f43036a6ddeb42100cf25d75c',
      sizeBytes: 44505498,
      fileName: 'ChronoVault-v2.10.0-android-arm64.apk'
    }
  },

  // The 1-minute launch film. Prefer an unlisted YouTube video; Drive video is the fallback.
  YOUTUBE_ID: '',
  DRIVE_VIDEO_ID: '1nFxOwXr-qDaXXWrwp3UlH9A-vM944iHU',

  // Optional: real UI screenshots on Drive (Anyone with the link). Empty = interactive 1:1 sandbox.
  SCREENSHOT_IDS: { hero: '', cull: '', search: '', duplicates: '' },

  // Google Drive folder ID where the private "ChronoVault Analytics" Sheet lives.
  ANALYTICS_FOLDER_ID: '1ilKqVeadNpRnqJZyfbP3mW7NwMuXjj25',

  // Bespoke ChronoVault crimson icon hosted on Google Drive (GAS requires a .png/.ico URL suffix).
  FAVICON_URL: 'https://lh3.googleusercontent.com/d/1Drh9JNCMwrOiGNA3yloLeV9TCS8fVG7e#.png'
};

const CACHE_KEY = 'page-data-v10';
const SHEET_HEADERS = [
  'Timestamp (UTC)',
  'Event',
  'Flag',
  'Country',
  'Code',
  'Download OS',
  'Visitor OS',
  'Device',
  'Language',
  'Referrer',
  'Placement',
  'Sandbox',
  'Version'
];

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action === 'stats') {
    return ContentService
      .createTextOutput(JSON.stringify(getStats_()))
      .setMimeType(ContentService.MimeType.JSON);
  }

  const t = HtmlService.createTemplateFromFile('Index');
  const data = getPageData_();
  data.stats = getStats_();
  t.dataJson = JSON.stringify(data).replace(/</g, '\\u003c');
  const out = t.evaluate()
    .setTitle('ChronoVault — Your photo library, finally in order')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  if (CONFIG.FAVICON_URL) {
    try { out.setFaviconUrl(CONFIG.FAVICON_URL); } catch (err) {}
  }
  return out;
}

/**
 * Headless webhook endpoint for Cloudflare Pages / external frontends.
 * Accepts JSON body: { event: 'Visit' | 'Download', countryCode, countryName, downloadOs, visitorOs, device, language, referrer, placement, sandbox }
 */
function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    var ev = String(payload.event || 'Visit');
    var stats;
    if (ev === 'Download') {
      stats = recordDownload(payload);
    } else {
      stats = recordVisit(payload);
    }
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, stats: stats }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/** Template helper: <?!= include('Styles') ?> */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function buildOsRelease_(key, cfg) {
  var id = cfg.driveId || '';
  var hasId = id && id.indexOf('PASTE_') !== 0;
  var url = cfg.directUrl || (hasId ? 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id) : '');
  var rel = {
    os: key,
    label: cfg.label,
    arch: cfg.arch,
    format: cfg.format,
    version: CONFIG.VERSION,
    released: CONFIG.RELEASED,
    sha256: cfg.sha256 || '',
    sizeBytes: cfg.sizeBytes || 0,
    fileName: cfg.fileName,
    url: url,
    available: Boolean(url)
  };
  if (hasId && !cfg.directUrl) {
    try {
      var f = DriveApp.getFileById(id);
      rel.sizeBytes = f.getSize();
      rel.fileName = f.getName();
      rel.released = Utilities.formatDate(f.getLastUpdated(), 'UTC', 'yyyy-MM-dd');
    } catch (err) {
      console.warn('Drive metadata unavailable for ' + key + ', using CONFIG fallbacks: ' + err);
    }
  }
  return rel;
}

function getPageData_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CACHE_KEY);
  if (hit) return JSON.parse(hit);

  const releases = {};
  Object.keys(CONFIG.RELEASES).forEach(function (k) {
    releases[k] = buildOsRelease_(k, CONFIG.RELEASES[k]);
  });

  const shots = {};
  Object.keys(CONFIG.SCREENSHOT_IDS).forEach(function (k) {
    const sid = CONFIG.SCREENSHOT_IDS[k];
    if (sid) shots[k] = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(sid);
  });

  const data = {
    version: CONFIG.VERSION,
    released: CONFIG.RELEASED,
    release: releases.windows, // backward compatibility
    releases: releases,
    film: {
      youtubeId: CONFIG.YOUTUBE_ID,
      driveId: CONFIG.DRIVE_VIDEO_ID
    },
    screenshots: shots
  };
  cache.put(CACHE_KEY, JSON.stringify(data), 600);
  return data;
}

/** Run once from the editor after changing CONFIG to bust the 10-minute cache. */
function clearCache() {
  CacheService.getScriptCache().remove(CACHE_KEY);
}

function getStats_() {
  const props = PropertiesService.getScriptProperties();
  return {
    visits: parseInt(props.getProperty('CV_VISITS') || '0', 10),
    downloads: parseInt(props.getProperty('CV_DOWNLOADS') || '0', 10),
    downloadsByOs: {
      windows: parseInt(props.getProperty('CV_DOWNLOADS_WIN') || props.getProperty('CV_DOWNLOADS') || '0', 10),
      macos: parseInt(props.getProperty('CV_DOWNLOADS_MAC') || '0', 10),
      linux: parseInt(props.getProperty('CV_DOWNLOADS_LINUX') || '0', 10),
      android: parseInt(props.getProperty('CV_DOWNLOADS_ANDROID') || '0', 10)
    }
  };
}

function incrementStat_(key, extraKey) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(4000);
    const props = PropertiesService.getScriptProperties();
    const next = parseInt(props.getProperty(key) || '0', 10) + 1;
    props.setProperty(key, String(next));
    if (extraKey) {
      const nextExtra = parseInt(props.getProperty(extraKey) || '0', 10) + 1;
      props.setProperty(extraKey, String(nextExtra));
    }
    return getStats_();
  } catch (e) {
    return getStats_();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function countryFlag_(code) {
  if (!code || code.length !== 2) return '🌍';
  var c = code.toUpperCase();
  return String.fromCodePoint(127397 + c.charCodeAt(0), 127397 + c.charCodeAt(1));
}

function ensureInsightsSheet_(ss) {
  var ins = ss.getSheetByName('Insights');
  if (!ins) {
    ins = ss.insertSheet('Insights');
  }
  if (ins.getRange('A1').getValue() === 'ChronoVault Live Analytics Insights') return;

  ins.clear();
  ins.getRange('A1').setValue('ChronoVault Live Analytics Insights').setFontSize(14).setFontWeight('bold');
  ins.getRange('A3:B3').setValues([['Metric', 'Value']]).setFontWeight('bold').setBackground('#14161c').setFontColor('#ffffff');
  ins.getRange('A4:B13').setValues([
    ['Total Visits', '=COUNTIF(\'Visits & Downloads\'!B2:B,"Visit")'],
    ['Total Downloads', '=COUNTIF(\'Visits & Downloads\'!B2:B,"Download")'],
    ['Conversion Rate', '=IFERROR(B5/B4,0)'],
    ['Windows Downloads', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Download",\'Visits & Downloads\'!F2:F,"Windows")'],
    ['macOS Downloads', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Download",\'Visits & Downloads\'!F2:F,"macOS")'],
    ['Linux Downloads', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Download",\'Visits & Downloads\'!F2:F,"Linux")'],
    ['Android Downloads', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Download",\'Visits & Downloads\'!F2:F,"Android")'],
    ['Desktop Visits', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Visit",\'Visits & Downloads\'!H2:H,"Desktop")'],
    ['Mobile / Tablet Visits', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Visit",\'Visits & Downloads\'!H2:H,"<>Desktop")'],
    ['Downloads After Sandbox', '=COUNTIFS(\'Visits & Downloads\'!B2:B,"Download",\'Visits & Downloads\'!L2:L,"<>No")']
  ]);
  ins.getRange('B6').setNumberFormat('0.0%');

  ins.getRange('D3').setValue('Top Countries (Downloads)').setFontWeight('bold');
  ins.getRange('D4').setFormula('=IFERROR(QUERY(\'Visits & Downloads\'!A2:M,"select D, count(B) where B=\'Download\' group by D order by count(B) desc limit 15 label D \'Country\', count(B) \'Downloads\'",0),"No downloads yet")');

  ins.getRange('G3').setValue('Top Referrers (Visits)').setFontWeight('bold');
  ins.getRange('G4').setFormula('=IFERROR(QUERY(\'Visits & Downloads\'!A2:M,"select J, count(B) where B=\'Visit\' group by J order by count(B) desc limit 15 label J \'Referrer\', count(B) \'Visits\'",0),"No visits yet")');
}

function getOrCreateAnalyticsSheet_() {
  var props = PropertiesService.getScriptProperties();
  var sid = props.getProperty('CV_ANALYTICS_SHEET_ID') || '1QCm2OuIKB6zP7HHMs7y2JSiM2CWxfHyGNIOYZ4-4hv0';
  var ss = null;
  if (sid) {
    try { ss = SpreadsheetApp.openById(sid); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('ChronoVault Analytics');
    var sh = ss.getActiveSheet();
    sh.setName('Visits & Downloads');
    sh.appendRow(SHEET_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, SHEET_HEADERS.length).setFontWeight('bold').setBackground('#14161c').setFontColor('#ffffff');
    ensureInsightsSheet_(ss);
    try {
      var file = DriveApp.getFileById(ss.getId());
      var folder = DriveApp.getFolderById(CONFIG.ANALYTICS_FOLDER_ID);
      file.moveTo(folder);
    } catch (e) {}
    props.setProperty('CV_ANALYTICS_SHEET_ID', ss.getId());
    return sh;
  }
  var sheet = ss.getSheetByName('Visits & Downloads') || ss.getActiveSheet();
  // Seamlessly upgrade older 6-column sheets to the new 13-column schema.
  if (sheet.getLastColumn() < SHEET_HEADERS.length) {
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length)
      .setValues([SHEET_HEADERS])
      .setFontWeight('bold')
      .setBackground('#14161c')
      .setFontColor('#ffffff');
  }
  ensureInsightsSheet_(ss);
  return sheet;
}

function normalizePayload_(arg1, arg2, arg3) {
  if (arg1 && typeof arg1 === 'object') return arg1;
  return { countryCode: arg1 || '', countryName: arg2 || '', downloadOs: arg3 || '' };
}

function cleanStr_(val, maxLen, fallback) {
  var s = String(val || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!s) return fallback || '—';
  return s.slice(0, maxLen || 60);
}

function logEventToSheet_(eventName, payload) {
  try {
    var code = String(payload.countryCode || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
    var flag = countryFlag_(code);
    var name = cleanStr_(payload.countryName || code, 48, 'Unknown');
    var dlOs = eventName === 'Download' ? cleanStr_(payload.downloadOs, 20, 'Windows') : '—';
    var visitorOs = cleanStr_(payload.visitorOs, 20, 'Unknown');
    var device = cleanStr_(payload.device, 16, 'Desktop');
    var lang = cleanStr_(payload.language, 16, '—');
    var referrer = cleanStr_(payload.referrer, 80, 'Direct');
    var placement = eventName === 'Download' ? cleanStr_(payload.placement, 24, 'os-card') : '—';
    var sandbox = cleanStr_(payload.sandbox, 24, 'No');
    var ts = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd HH:mm:ss');
    var sheet = getOrCreateAnalyticsSheet_();
    sheet.appendRow([
      ts,
      eventName,
      flag,
      name,
      code || '—',
      dlOs,
      visitorOs,
      device,
      lang,
      referrer,
      placement,
      sandbox,
      'v' + CONFIG.VERSION
    ]);
  } catch (err) {
    console.warn('Analytics sheet log skipped: ' + err);
  }
}

/** Run once from editor to initialize/upgrade the private Google Sheet and print its URL. */
function initAnalyticsSheet() {
  var sh = getOrCreateAnalyticsSheet_();
  var url = sh.getParent().getUrl();
  console.log('ChronoVault Analytics Sheet URL: ' + url);
  return url;
}

/** Called once per browser session from the client to increment visitor count & log analytics. */
function recordVisit(payloadOrCode, countryName) {
  var payload = normalizePayload_(payloadOrCode, countryName);
  logEventToSheet_('Visit', payload);
  return incrementStat_('CV_VISITS');
}

/** Called when a user clicks Download for Windows / macOS / Linux. */
function recordDownload(payloadOrCode, countryName, downloadOs) {
  var payload = normalizePayload_(payloadOrCode, countryName, downloadOs);
  var osKey = String(payload.downloadOs || 'Windows').toLowerCase();
  var extraProp = osKey.indexOf('mac') >= 0
    ? 'CV_DOWNLOADS_MAC'
    : osKey.indexOf('lin') >= 0
      ? 'CV_DOWNLOADS_LINUX'
      : osKey.indexOf('and') >= 0
        ? 'CV_DOWNLOADS_ANDROID'
        : 'CV_DOWNLOADS_WIN';
  logEventToSheet_('Download', payload);
  return incrementStat_('CV_DOWNLOADS', extraProp);
}
