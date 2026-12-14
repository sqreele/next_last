import assert from 'node:assert/strict';
import test from 'node:test';

const base = { production: true, adsId: 'AW-1234567890', analyticsId: 'G-TEST123', labels: { signup: 'Signup_test', demo: '', lead: '', purchase: '' } };
async function setup(settings = base) {
  const calls = [], scripts = [], storage = new Map();
  global.window = {
    location: { protocol: 'https:', hostname: 'staymaint.com', pathname: '/demo/' },
    gtag: (...args) => calls.push(args),
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  };
  global.document = { querySelector: () => scripts[0], createElement: () => ({}), head: { appendChild: script => scripts.push(script) } };
  const tracking = await import(`../app/lib/analytics/tracking.mjs?test=${Math.random()}`);
  tracking.initializeTracking(settings);
  return { tracking, calls, scripts, storage };
}
const granted = { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied' };
const events = calls => calls.filter(args => args[0] === 'event');

test('Ads-only consent loads the primary Google tag without granting Analytics', async () => {
  const settings = { ...base, adsId: 'AW-875711646', analyticsId: 'G-7G6742V1NE' };
  const { tracking, calls, scripts } = await setup(settings);
  assert.equal(scripts.length, 0);
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-7G6742V1NE');
  assert.deepEqual(calls.filter(c => c[0] === 'config').map(c => c[1]), ['AW-875711646']);
  assert.deepEqual(tracking.trackingChannels('sign_up'), ['ads']);
  assert.deepEqual(tracking.trackingChannels('demo_view'), []);
});

test('Ads consent uses its destination loader when no valid primary Google tag is configured', async () => {
  for (const analyticsId of ['', 'invalid']) {
    const { tracking, scripts } = await setup({ ...base, analyticsId });
    tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
    assert.equal(scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=AW-1234567890');
  }
});

test('consent defaults precede configuration and no loader or event runs before consent', async () => {
  const { tracking, calls, scripts } = await setup();
  assert.deepEqual(calls[0], ['consent', 'default', tracking.DENIED_CONSENT]);
  assert.equal(tracking.trackSignup('receipt'), false);
  assert.equal(scripts.length, 0);
  tracking.updateTrackingConsent(granted);
  tracking.initializeTracking(base);
  assert.equal(scripts.length, 1);
  assert.equal(calls.filter(c => c[0] === 'config').length, 2);
});

test('signup sends separate analytics and Ads events once across retries and module reloads', async () => {
  const { tracking, calls } = await setup();
  tracking.updateTrackingConsent(granted);
  assert.equal(tracking.trackSignup('opaque-receipt'), true);
  assert.equal(tracking.trackSignup('opaque-receipt'), false);
  const sent = events(calls);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][1], 'sign_up');
  assert.equal(sent[1][2].send_to, 'AW-1234567890/Signup_test');
  const reloaded = await import(`../app/lib/analytics/tracking.mjs?refresh=${Math.random()}`);
  reloaded.initializeTracking(base);
  reloaded.updateTrackingConsent(granted);
  assert.equal(reloaded.trackSignup('opaque-receipt'), false);
});

test('demo_view is analytics only; empty labels disable all other Ads conversions', async () => {
  const { tracking, calls } = await setup();
  tracking.updateTrackingConsent(granted);
  tracking.trackDemoView(); tracking.trackDemoStart(); tracking.trackLead('lead-receipt');
  assert.deepEqual(events(calls).map(c => c[1]), ['demo_view', 'demo_start', 'generate_lead']);
});

test('development, staging, localhost and non-HTTPS hosts never track', async () => {
  for (const location of [
    { protocol: 'https:', hostname: 'staging.staymaint.com' },
    { protocol: 'http:', hostname: 'staymaint.com' },
    { protocol: 'http:', hostname: 'localhost' },
  ]) assert.equal((await setup()).tracking.productionAllowed(base, location), false);
  const { tracking, calls, scripts } = await setup({ ...base, production: false });
  tracking.updateTrackingConsent(granted); tracking.trackSignup('receipt');
  assert.equal(calls.length, 0); assert.equal(scripts.length, 0);
});

test('consent revocation, missing storage, invalid configuration and unsupported events fail closed', async () => {
  const { tracking, calls } = await setup();
  tracking.updateTrackingConsent(granted);
  window.localStorage.setItem = () => { throw new Error('disabled'); };
  assert.equal(tracking.trackSignup('receipt'), false);
  tracking.updateTrackingConsent({});
  assert.equal(tracking.trackSignup('receipt'), false);
  assert.equal(tracking.trackEvent('hotel_job', 'receipt'), false);
  assert.equal(events(calls).length, 0);
  const invalid = await setup({ ...base, adsId: 'AW-XXXXXXXXXX', analyticsId: '' });
  invalid.tracking.updateTrackingConsent(granted);
  assert.equal(invalid.tracking.trackSignup('receipt'), false);
});

test('purchase accepts only allowlisted verified receipt fields, never copies arbitrary payload data', async () => {
  const { tracking, calls } = await setup({ ...base, labels: { ...base.labels, purchase: 'Purchase_test' } });
  tracking.updateTrackingConsent(granted);
  assert.equal(tracking.trackPurchase('payment', { transaction_id: 'in_123', value: 0, currency: 'USD' }), false);
  assert.equal(tracking.trackPurchase('payment', { transaction_id: 'in_123', value: 20, currency: 'USD', email: 'private@example.com', hotel: 'Private' }), true);
  assert.equal(tracking.trackPurchase('payment', { transaction_id: 'in_123', value: 20, currency: 'USD' }), false);
  assert.equal(events(calls).length, 2);
  assert.equal(events(calls)[1][2].transaction_id, 'in_123');
  assert.doesNotMatch(JSON.stringify(calls), /private@example.com|Private/);
});
