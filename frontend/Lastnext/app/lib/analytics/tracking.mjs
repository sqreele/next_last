// Only a sanitized visit to the public Demo page is sent to Google.
export const DENIED_CONSENT = Object.freeze({
  analytics_storage: 'denied', ad_storage: 'denied',
  ad_user_data: 'denied', ad_personalization: 'denied',
});
export const DEMO_VIEW_WINDOW_MS = 30 * 60 * 1000;
let config = {};
let consent = { ...DENIED_CONSENT };
const configured = new Set();
let loaderReady = false;
let observedLoader;

export function productionAllowed(settings, location) {
  return settings.production === true && location.protocol === 'https:'
    && ['staymaint.com', 'www.staymaint.com'].includes(location.hostname);
}
function eligible() {
  return typeof window !== 'undefined' && productionAllowed(config, window.location)
    && /^\/demo\/?$/.test(window.location.pathname || '');
}
function command(...args) {
  try { window.gtag(...args); return true; }
  catch { return false; /* Measurement must never affect the Demo. */ }
}
export function trackingChannels(event) {
  if (!eligible() || event !== 'demo_view') return [];
  const channels = [];
  if (consent.analytics_storage === 'granted' && /^G-[A-Z0-9]+$/.test(config.analyticsId || '')) channels.push('analytics');
  if (consent.ad_storage === 'granted' && consent.ad_user_data === 'granted'
    && /^AW-\d+$/.test(config.adsId || '')) channels.push('ads');
  return channels;
}
function activate() {
  const ids = trackingChannels('demo_view').map(channel => channel === 'ads' ? config.adsId : config.analyticsId);
  if (!ids.length) return;
  const selector = 'script[src*="googletagmanager.com/gtag/js"], script[src*="googletagmanager.com/gtm.js"]';
  let script = document.querySelector(selector);
  // Only replace our own failed loader; never add a second hosting/CMP tag.
  if (script?.id === 'staymaint-google-tag' && script.dataset.staymaintFailed === 'true') {
    script.remove();
    script = document.querySelector(selector);
  }
  const created = !script;
  if (created) {
    script = document.createElement('script');
    script.id = 'staymaint-google-tag';
    script.async = true;
    const loaderId = /^G-[A-Z0-9]+$/.test(config.analyticsId || '') ? config.analyticsId : ids[0];
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(loaderId)}`;
    script.referrerPolicy = 'no-referrer';
  }
  let scriptTagId;
  try { scriptTagId = new URL(script.src, 'https://staymaint.com').searchParams.get('id'); } catch { /* An existing script may have no src. */ }
  const runtimeReady = [config.analyticsId, config.adsId, scriptTagId].some(id => id && window.google_tag_manager?.[id]);
  // Tag Assistant can create the global namespace before our SDK is loaded.
  // A loader we are observing must finish its own load event first.
  loaderReady = script.dataset.staymaintLoaded === 'true'
    || (!created && observedLoader !== script && runtimeReady);
  if (!loaderReady && observedLoader !== script) {
    observedLoader = script;
    script.addEventListener('load', () => {
      if (observedLoader !== script) return;
      script.dataset.staymaintLoaded = 'true';
      loaderReady = true;
      // Recheck the current route and consent after this asynchronous load.
      activate();
      trackDemoView();
    }, { once: true });
    script.addEventListener('error', () => {
      if (observedLoader !== script) return;
      script.dataset.staymaintFailed = 'true';
      loaderReady = false;
    }, { once: true });
  }
  if (created) document.head.appendChild(script);
  if (!loaderReady) return;
  for (const id of ids) if (!configured.has(id)) {
    if (command('config', id, {
      send_page_view: false, page_location: 'https://staymaint.com/demo/', page_referrer: '', page_title: 'StayMaint Demo',
      allow_google_signals: false, allow_ad_personalization_signals: false,
      allow_enhanced_conversions: false, ads_data_redaction: true, url_passthrough: false,
    })) configured.add(id);
  }
}
export function initializeTracking(settings) {
  config = settings;
  if (!eligible()) return;
  if (!window.gtag) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
  }
  if (!window.__staymaintConsentInitialized) {
    command('consent', 'default', DENIED_CONSENT);
    command('set', 'ads_data_redaction', true);
    command('set', 'url_passthrough', false);
    command('js', new Date());
    window.__staymaintConsentInitialized = true;
  }
}
export function updateTrackingConsent(choice) {
  consent = eligible()
    ? Object.fromEntries(Object.keys(DENIED_CONSENT).map(key => [key,
      key !== 'ad_personalization' && choice?.[key] === 'granted' ? 'granted' : 'denied']))
    : { ...DENIED_CONSENT };
  if (typeof window === 'undefined' || !productionAllowed(config, window.location)
    || !window.__staymaintConsentInitialized) return;
  command('consent', 'update', consent);
  activate();
}
export function trackDemoView() {
  if (!loaderReady) return false;
  const channels = trackingChannels('demo_view').filter(channel => configured.has(channel === 'ads' ? config.adsId : config.analyticsId));
  if (!channels.length) return false;
  const params = new URLSearchParams(window.location.search || '');
  const debugging = params.has('gtm_debug') || params.has('_dbg');
  // A real Tag Assistant document needs its own view even after a recent visit.
  // Keep this guard on window so repeated effects/module evaluation cannot replay it.
  const debugViews = window.__staymaintDemoDebugViews || (window.__staymaintDemoDebugViews = new Set());
  let sent = false;
  for (const channel of channels) {
    const key = `staymaint:demo-view:v2:${channel}`;
    const now = Date.now();
    let previous;
    const expires = String(now + DEMO_VIEW_WINDOW_MS);
    try {
      previous = window.localStorage.getItem(key);
      if (debugging ? debugViews.has(channel) : Number(previous) > now) continue;
      // Share the marker across reloads, navigation, and tabs; allow a later visit.
      // Do not mark a visit until the Google library has loaded successfully.
      window.localStorage.setItem(key, expires);
    } catch { continue; }
    if (debugging) debugViews.add(channel);
    const queued = command('event', channel === 'ads' ? 'page_view' : 'demo_view', {
      send_to: channel === 'ads' ? config.adsId : config.analyticsId,
      page_location: 'https://staymaint.com/demo/', page_referrer: '', page_title: 'StayMaint Demo',
    });
    if (queued) sent = true;
    else {
      debugViews.delete(channel);
      try {
        if (window.localStorage.getItem(key) === expires) {
          if (previous === null || previous === undefined) window.localStorage.removeItem(key);
          else window.localStorage.setItem(key, previous);
        }
      } catch { /* A blocked browser store must not affect the Demo. */ }
    }
  }
  return sent;
}
