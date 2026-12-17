// Only a sanitized visit to the public Demo page is sent to Google.
export const DENIED_CONSENT = Object.freeze({
  analytics_storage: 'denied', ad_storage: 'denied',
  ad_user_data: 'denied', ad_personalization: 'denied',
});
export const DEMO_VIEW_WINDOW_MS = 30 * 60 * 1000;
let config = {};
let consent = { ...DENIED_CONSENT };
const configured = new Set();

export function productionAllowed(settings, location) {
  return settings.production === true && location.protocol === 'https:'
    && ['staymaint.com', 'www.staymaint.com'].includes(location.hostname);
}
function eligible() {
  return typeof window !== 'undefined' && productionAllowed(config, window.location)
    && /^\/demo\/?$/.test(window.location.pathname || '');
}
function command(...args) {
  try { window.gtag(...args); } catch { /* Measurement must never affect the Demo. */ }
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
  if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"], script[src*="googletagmanager.com/gtm.js"]')) {
    const script = document.createElement('script');
    script.id = 'staymaint-google-tag';
    script.async = true;
    const loaderId = /^G-[A-Z0-9]+$/.test(config.analyticsId || '') ? config.analyticsId : ids[0];
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(loaderId)}`;
    script.referrerPolicy = 'no-referrer';
    document.head.appendChild(script);
  }
  for (const id of ids) if (!configured.has(id)) {
    command('config', id, {
      send_page_view: false, page_location: 'https://staymaint.com/demo/', page_referrer: '', page_title: 'StayMaint Demo',
      allow_google_signals: false, allow_ad_personalization_signals: false,
      allow_enhanced_conversions: false, ads_data_redaction: true, url_passthrough: false,
    });
    configured.add(id);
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
  const channels = trackingChannels('demo_view');
  let sent = false;
  for (const channel of channels) {
    const key = `staymaint:demo-view:v2:${channel}`;
    const now = Date.now();
    try {
      if (Number(window.localStorage.getItem(key)) > now) continue;
      // Share the marker across reloads, navigation, and tabs; allow a later visit.
      window.localStorage.setItem(key, String(now + DEMO_VIEW_WINDOW_MS));
    } catch { continue; }
    command('event', channel === 'ads' ? 'page_view' : 'demo_view', {
      send_to: channel === 'ads' ? config.adsId : config.analyticsId,
      page_location: 'https://staymaint.com/demo/', page_referrer: '', page_title: 'StayMaint Demo',
    });
    sent = true;
  }
  return sent;
}
