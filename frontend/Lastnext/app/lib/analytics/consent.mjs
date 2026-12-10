import { ANALYTICS_CONSENT_KEY } from '../conversion-events.mjs';

export const ADS_CONSENT_KEY = 'staymaint-google-ads-consent-v1';
export const CONSENT_PREFERENCES_EVENT = 'staymaint:analytics-consent';
const keys = { analytics: ANALYTICS_CONSENT_KEY, ads: ADS_CONSENT_KEY };
// A failed write must not restore an old grant during client navigation.
const failedWrites = new WeakMap();

export function readConsentPreferences(storage, privacy = {}) {
  const restricted = privacy.doNotTrack === '1' || privacy.globalPrivacyControl === true;
  const denied = { analytics: 'denied', ads: 'denied', restricted };
  if (restricted || !storage) return denied;
  try {
    const blocked = failedWrites.get(storage);
    return {
      analytics: !blocked?.has('analytics') && storage.getItem(keys.analytics) === 'granted' ? 'granted' : 'denied',
      ads: !blocked?.has('ads') && storage.getItem(keys.ads) === 'granted' ? 'granted' : 'denied',
      restricted,
    };
  } catch { return denied; }
}

export function writeConsentPreference(storage, category, value) {
  if (!Object.hasOwn(keys, category) || !storage) return false;
  try {
    storage.setItem(keys[category], value === 'granted' ? 'granted' : 'denied');
    failedWrites.get(storage)?.delete(category);
    return true;
  } catch {
    if (typeof storage === 'object') {
      const blocked = failedWrites.get(storage) || new Set();
      blocked.add(category);
      failedWrites.set(storage, blocked);
    }
    return false;
  }
}

export function googleConsentForPreferences(preferences) {
  const analytics = !preferences?.restricted && preferences?.analytics === 'granted';
  const ads = !preferences?.restricted && preferences?.ads === 'granted';
  return {
    analytics_storage: analytics ? 'granted' : 'denied',
    ad_storage: ads ? 'granted' : 'denied',
    ad_user_data: ads ? 'granted' : 'denied',
    ad_personalization: 'denied',
  };
}
