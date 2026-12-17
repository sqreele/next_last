import assert from 'node:assert/strict';
import test from 'node:test';
import { ANALYTICS_CONSENT_KEY } from '../app/lib/conversion-events.mjs';
import { ADS_CONSENT_KEY, readConsentPreferences, writeConsentPreference, googleConsentForPreferences } from '../app/lib/analytics/consent.mjs';

function storage(values = {}) {
  const entries = new Map(Object.entries(values));
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
}

test('existing analytics consent never grants Ads permission', () => {
  const preferences = readConsentPreferences(storage({ [ANALYTICS_CONSENT_KEY]: 'granted' }));
  assert.deepEqual(googleConsentForPreferences(preferences), {
    analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
});

test('Ads opt-in and withdrawal are independent of analytics and never personalize ads', () => {
  const saved = storage();
  assert.equal(writeConsentPreference(saved, 'ads', 'granted'), true);
  assert.deepEqual(googleConsentForPreferences(readConsentPreferences(saved)), {
    analytics_storage: 'denied', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied',
  });
  writeConsentPreference(saved, 'analytics', 'granted');
  writeConsentPreference(saved, 'ads', 'denied');
  assert.deepEqual(readConsentPreferences(saved), { analytics: 'granted', ads: 'denied', restricted: false });
  writeConsentPreference(saved, 'ads', 'granted');
  writeConsentPreference(saved, 'analytics', 'denied');
  assert.equal(readConsentPreferences(saved).ads, 'granted');
});

test('DNT and GPC override saved grants for both destinations', () => {
  const saved = storage({ [ANALYTICS_CONSENT_KEY]: 'granted', [ADS_CONSENT_KEY]: 'granted' });
  for (const privacy of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    assert.deepEqual(googleConsentForPreferences(readConsentPreferences(saved, privacy)), {
      analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    });
  }
});

test('missing, corrupt or inaccessible storage never grants consent', () => {
  for (const saved of [null, storage({ [ADS_CONSENT_KEY]: 'true' }), { getItem() { throw new Error('blocked'); } }]) {
    assert.equal(readConsentPreferences(saved).ads, 'denied');
  }
  assert.deepEqual(googleConsentForPreferences(), {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
});

test('failed writes suppress an old grant until a choice can be saved successfully', () => {
  const saved = storage({ [ADS_CONSENT_KEY]: 'granted' });
  const setItem = saved.setItem;
  saved.setItem = () => { throw new Error('blocked'); };
  assert.equal(writeConsentPreference(saved, 'ads', 'denied'), false);
  assert.equal(readConsentPreferences(saved).ads, 'denied');
  assert.equal(readConsentPreferences(saved).ads, 'denied');
  saved.setItem = setItem;
  assert.equal(writeConsentPreference(saved, 'ads', 'granted'), true);
  assert.equal(readConsentPreferences(saved).ads, 'granted');
});

test('Ads choice permits only the Demo page view, never a signup conversion', async () => {
  const calls = [], saved = storage();
  global.window = { location: { protocol: 'https:', hostname: 'staymaint.com', pathname: '/demo/' }, gtag: (...args) => calls.push(args), google_tag_manager: {}, localStorage: saved };
  global.document = { querySelector: () => ({ dataset: { staymaintLoaded: 'true' } }), createElement: () => ({}), head: { appendChild() {} } };
  const tracking = await import(`../app/lib/analytics/tracking.mjs?consent=${Math.random()}`);
  tracking.initializeTracking({ production: true, adsId: 'AW-875711646', analyticsId: 'G-7G6742V1NE' });
  tracking.updateTrackingConsent(googleConsentForPreferences(readConsentPreferences(saved)));
  assert.equal(tracking.trackDemoView(), false);
  writeConsentPreference(saved, 'ads', 'granted');
  tracking.updateTrackingConsent(googleConsentForPreferences(readConsentPreferences(saved)));
  assert.equal(tracking.trackDemoView(), true); assert.equal(tracking.trackDemoView(), false);
  writeConsentPreference(saved, 'ads', 'denied');
  tracking.updateTrackingConsent(googleConsentForPreferences(readConsentPreferences(saved)));
  assert.equal(tracking.trackDemoView(), false);
  const events = calls.filter(call => call[0] === 'event');
  assert.equal(events.length, 1); assert.equal(events[0][1], 'page_view');
  assert.equal(events[0][2].send_to, 'AW-875711646');
  assert.deepEqual(tracking.trackingChannels('sign_up'), []);
});
