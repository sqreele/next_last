// No form values, user identities, URLs, or operational data belong here.
export const DENIED_CONSENT = Object.freeze({
  analytics_storage: 'denied', ad_storage: 'denied',
  ad_user_data: 'denied', ad_personalization: 'denied',
});
const LABELS = { sign_up: 'signup', demo_start: 'demo', generate_lead: 'lead', purchase: 'purchase' };
const EVENTS = new Set(['demo_view', ...Object.keys(LABELS)]);
let config = {};
let consent = { ...DENIED_CONSENT };
let configured = new Set();
let demoAccessSucceeded = false;

export function productionAllowed(settings, location) {
  return settings.production === true && location.protocol === 'https:'
    && ['staymaint.com', 'www.staymaint.com'].includes(location.hostname);
}

function command(...args) {
  try { window.gtag(...args); } catch { /* Tracking must never interrupt an application action. */ }
}
function eligible() {
  return typeof window !== 'undefined' && productionAllowed(config, window.location);
}
export function trackingChannels(event) {
  if (!eligible() || !EVENTS.has(event)) return [];
  const channels = [];
  if (consent.analytics_storage === 'granted' && /^G-[A-Z0-9]+$/.test(config.analyticsId || '')) channels.push('analytics');
  if (event !== 'demo_view' && consent.ad_storage === 'granted' && consent.ad_user_data === 'granted'
    && /^AW-\d+$/.test(config.adsId || '') && /^[A-Za-z0-9_-]+$/.test(config.labels?.[LABELS[event]] || '')) channels.push('ads');
  return channels;
}

function activate() {
  if (!eligible()) return;
  const ids = new Set();
  for (const event of EVENTS) for (const channel of trackingChannels(event)) ids.add(channel === 'ads' ? config.adsId : config.analyticsId);
  if (!ids.size) return;
  // Reuse an existing Google loader if one is supplied by the hosting layer.
  if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"], script[src*="googletagmanager.com/gtm.js"]')) {
    const script = document.createElement('script');
    script.id = 'staymaint-google-tag';
    script.async = true;
    // Reuse the site's primary Google tag even for Ads-only consent. A linked
    // Ads destination need not have its own loadable standalone tag. Loading
    // this shared library does not configure Analytics without its consent.
    const loaderId = /^G-[A-Z0-9]+$/.test(config.analyticsId || '') ? config.analyticsId : [...ids][0];
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(loaderId)}`;
    script.referrerPolicy = 'no-referrer';
    document.head.appendChild(script);
  }
  for (const id of ids) if (!configured.has(id)) {
    command('config', id, {
      send_page_view: false, page_location: 'https://staymaint.com/', page_referrer: '', page_title: 'StayMaint',
      allow_google_signals: false, allow_ad_personalization_signals: false,
      allow_enhanced_conversions: false,
      ads_data_redaction: true, url_passthrough: false,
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
  activate();
}

// A CMP must call this after an explicit choice and on subsequent page loads.
// Deliberately do not infer consent from authentication or a visited page.
export function updateTrackingConsent(choice) {
  consent = Object.fromEntries(Object.keys(DENIED_CONSENT).map(key => [key, choice?.[key] === 'granted' ? 'granted' : 'denied']));
  if (!eligible()) return;
  command('consent', 'update', consent);
  activate();
  if (demoAccessSucceeded && /^\/demo(?:\/|$)/.test(window.location.pathname || '')) trackDemoStart();
}

export function trackEvent(event, receipt, payment, onlyChannels) {
  if (!EVENTS.has(event) || typeof receipt !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(receipt)) return false;
  if (event === 'purchase' && (!payment || !/^in_[A-Za-z0-9]+$/.test(payment.transaction_id || '')
    || !Number.isFinite(payment.value) || payment.value <= 0 || !['THB', 'USD'].includes(payment.currency))) return false;
  const channels = trackingChannels(event).filter(channel => !onlyChannels || onlyChannels.includes(channel));
  let sent = false;
  for (const channel of channels) {
    const key = `staymaint:conversion:v1:${channel}:${event}:${receipt}`;
    try {
      if (window.localStorage.getItem(key)) continue;
      // Fail closed when storage is unavailable; mark before enqueueing.
      window.localStorage.setItem(key, '1');
    } catch { continue; }
    const params = {
      page_location: `https://staymaint.com/${event === 'demo_view' || event === 'demo_start' ? 'demo/' : ''}`,
      page_referrer: '', page_title: 'StayMaint',
      ...(event === 'purchase' ? { transaction_id: payment.transaction_id, value: payment.value, currency: payment.currency } : {}),
    };
    if (channel === 'analytics') command('event', event, { ...params, send_to: config.analyticsId });
    else command('event', 'conversion', {
      ...params, send_to: `${config.adsId}/${config.labels[LABELS[event]]}`,
      transaction_id: event === 'purchase' ? payment.transaction_id : receipt,
    });
    sent = true;
  }
  return sent;
}

export function trackDemoView() { return trackEvent('demo_view', 'browser'); }
export function trackDemoStart() { demoAccessSucceeded = true; return trackEvent('demo_start', 'browser'); }
export function trackSignup(receipt) { return trackEvent('sign_up', receipt); }
export function trackLead(receipt) { return trackEvent('generate_lead', receipt); }
export function trackPurchase(receipt, payment) { return trackEvent('purchase', receipt, payment); }
