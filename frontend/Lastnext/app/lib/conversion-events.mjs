import { getPublicPageLocale } from './public-seo.mjs';
export const ANALYTICS_CONSENT_KEY = 'staymaint-public-analytics';
export const CONVERSION_EVENTS = ['demo_request_click', 'trial_signup_click', 'pricing_click', 'walkthrough_open', 'template_download', 'contact_submit_success'];
const locations = new Set(['navigation', 'hero', 'body', 'footer', 'form']);
export function conversionPayload(event, pathname, location, privacy) {
  if (privacy?.consent !== 'granted' || privacy?.doNotTrack === '1' || privacy?.globalPrivacyControl === true) return null;
  if (!CONVERSION_EVENTS.includes(event) || !locations.has(location)) return null;
  const path = pathname.split('?')[0].split('#')[0];
  if (!getPublicPageLocale(path)) return null;
  return { event, page_path: path, placement: location };
}
export function trackPublicConversion(event, location = 'body') {
  if (typeof window === 'undefined') return false;
  try {
    const payload = conversionPayload(event, window.location.pathname, location, {
      consent: window.localStorage.getItem(ANALYTICS_CONSENT_KEY),
      doNotTrack: window.navigator.doNotTrack,
      globalPrivacyControl: window.navigator.globalPrivacyControl,
    });
    if (!payload) return false;
    // No collector, third-party script, cookies or visitor IDs are installed here.
    // An approved analytics integration can consume this event or an existing dataLayer.
    window.dispatchEvent(new CustomEvent('staymaint:conversion', { detail: payload }));
    if (Array.isArray(window.dataLayer)) window.dataLayer.push(payload);
    return true;
  } catch { return false; }
}
