import assert from 'node:assert/strict';
import test from 'node:test';
const base = { production: true, adsId: 'AW-875711646', analyticsId: 'G-7G6742V1NE' };
const granted = { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' };
async function setup(settings = base, pathname = '/demo/') {
  const calls = [], scripts = [], storage = new Map();
  global.window = { location: { protocol: 'https:', hostname: 'staymaint.com', pathname },
    gtag: (...args) => calls.push(args), localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } };
  function element() {
    const listeners = new Map();
    const script = { dataset: {}, addEventListener: (name, fn) => listeners.set(name, fn),
      remove: () => scripts.splice(scripts.indexOf(script), 1), emit: name => listeners.get(name)?.() };
    return script;
  }
  global.document = { querySelector: () => scripts[0], createElement: element, head: { appendChild: script => scripts.push(script) } };
  const tracking = await import(`../app/lib/analytics/tracking.mjs?test=${Math.random()}`);
  tracking.initializeTracking(settings);
  return { tracking, calls, scripts, storage, load: () => { window.google_tag_manager = {}; scripts[0].emit('load'); }, fail: () => scripts[0].emit('error'), element };
}
const events = calls => calls.filter(call => call[0] === 'event');
test('Demo has denied defaults and no loader or event before explicit consent', async () => {
  const { tracking, calls, scripts } = await setup();
  assert.deepEqual(calls[0], ['consent', 'default', tracking.DENIED_CONSENT]);
  assert.equal(tracking.trackDemoView(), false);
  assert.equal(scripts.length, 0);
});
test('analytics consent sends only one sanitized Demo view and never configures Ads', async () => {
  const { tracking, calls, scripts, load } = await setup();
  tracking.updateTrackingConsent({ analytics_storage: 'granted' });
  assert.equal(tracking.trackDemoView(), false, 'Wait for the SDK before recording a visit');
  load();
  assert.equal(tracking.trackDemoView(), false);
  assert.equal(scripts.length, 1);
  assert.deepEqual(events(calls), [['event', 'demo_view', { send_to: base.analyticsId,
    page_location: 'https://staymaint.com/demo/', page_referrer: '', page_title: 'StayMaint Demo' }]]);
  assert.deepEqual(calls.filter(c => c[0] === 'config').map(c => c[1]), [base.analyticsId]);
});
test('Ads-only consent uses the primary loader and sends a Demo page_view for a URL goal', async () => {
  const { tracking, calls, scripts, load } = await setup();
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-7G6742V1NE');
  load();
  assert.equal(tracking.trackDemoView(), false);
  assert.equal(events(calls)[0][1], 'page_view');
  assert.equal(events(calls)[0][2].send_to, base.adsId);
  assert.deepEqual(calls.filter(c => c[0] === 'config').map(c => c[1]), [base.adsId]);
  assert.ok(!events(calls).some(call => call[1] === 'conversion'));
});
test('analytics and Ads are independent and personalization always remains denied', async () => {
  const { tracking, calls, load } = await setup();
  tracking.updateTrackingConsent({ analytics_storage: 'granted' }); load();
  tracking.updateTrackingConsent(granted); tracking.trackDemoView();
  assert.deepEqual(events(calls).map(c => c[1]), ['demo_view', 'page_view']);
  assert.equal(calls.filter(c => c[0] === 'consent' && c[1] === 'update').at(-1)[2].ad_personalization, 'denied');
  tracking.updateTrackingConsent({}); assert.equal(tracking.trackDemoView(), false);
});
test('reloads, retries, and new tabs share a 30-minute marker, then a later visit can count', async t => {
  let now = 1000000; t.mock.method(Date, 'now', () => now);
  const { tracking, storage, calls, load } = await setup(); tracking.updateTrackingConsent(granted); load();
  const reloaded = await import(`../app/lib/analytics/tracking.mjs?reload=${Math.random()}`);
  reloaded.initializeTracking(base); reloaded.updateTrackingConsent(granted);
  assert.equal(reloaded.trackDemoView(), false); assert.equal(events(calls).length, 2);
  assert.equal(storage.size, 2); now += tracking.DEMO_VIEW_WINDOW_MS + 1;
  assert.equal(reloaded.trackDemoView(), true); assert.equal(events(calls).length, 4);
});
test('home, signup, contact, billing, and Demo subpages never load or send Google events', async () => {
  for (const path of ['/', '/auth/register', '/contact/', '/dashboard/settings/billing', '/demo/jobs/', '/demonstration']) {
    const { tracking, calls, scripts } = await setup(base, path);
    tracking.updateTrackingConsent(granted); assert.equal(tracking.trackDemoView(), false);
    assert.equal(calls.length, 0); assert.equal(scripts.length, 0);
  }
});
test('leaving Demo withdraws Google consent and all old conversion events are unavailable', async () => {
  const { tracking, calls, load } = await setup(); tracking.updateTrackingConsent(granted); load();
  window.location.pathname = '/dashboard/'; tracking.initializeTracking(base); tracking.updateTrackingConsent(granted);
  assert.deepEqual(calls.filter(c => c[0] === 'consent' && c[1] === 'update').at(-1)[2], tracking.DENIED_CONSENT);
  assert.equal(tracking.trackDemoView(), false);
  for (const event of ['sign_up', 'purchase', 'generate_lead', 'demo_start', 'conversion']) assert.deepEqual(tracking.trackingChannels(event), []);
  for (const name of ['trackSignup', 'trackPurchase', 'trackLead', 'trackDemoStart', 'trackEvent']) assert.equal(tracking[name], undefined);
});
test('development, staging, noncanonical and insecure hosts never send events', async () => {
  for (const location of [{ protocol: 'https:', hostname: 'staging.staymaint.com' }, { protocol: 'http:', hostname: 'staymaint.com' }, { protocol: 'http:', hostname: 'localhost' }]) {
    const { tracking, calls, scripts } = await setup(); Object.assign(window.location, location);
    tracking.updateTrackingConsent(granted); assert.equal(tracking.trackDemoView(), false); assert.equal(scripts.length, 0); assert.equal(events(calls).length, 0);
  }
  const { tracking, calls, scripts } = await setup({ ...base, production: false });
  tracking.updateTrackingConsent(granted); assert.equal(tracking.trackDemoView(), false); assert.equal(calls.length, 0); assert.equal(scripts.length, 0);
});
test('blocked storage and invalid destinations fail closed', async () => {
  const { tracking, calls, load } = await setup(); tracking.updateTrackingConsent(granted);
  window.localStorage.setItem = () => { throw Error('blocked'); };
  load();
  assert.equal(tracking.trackDemoView(), false); assert.equal(events(calls).length, 0);
  const invalid = await setup({ ...base, adsId: 'AW-INVALID', analyticsId: '' });
  invalid.tracking.updateTrackingConsent(granted); assert.equal(invalid.tracking.trackDemoView(), false); assert.equal(invalid.scripts.length, 0);
});


test('failed loader never consumes the visit and a later consent update retries our loader once', async () => {
  const { tracking, calls, scripts, storage, load, fail } = await setup();
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(tracking.trackDemoView(), false); assert.equal(storage.size, 0);
  const first = scripts[0]; fail(); assert.equal(storage.size, 0);
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(scripts.length, 1); assert.notEqual(scripts[0], first);
  assert.equal(events(calls).length, 0); load();
  assert.equal(events(calls).length, 1); assert.equal(events(calls)[0][1], 'page_view');
  tracking.updateTrackingConsent(granted); tracking.trackDemoView();
  assert.equal(events(calls).filter(c => c[1] === 'page_view').length, 1);
});
test('a delayed load cannot emit after withdrawal or leaving Demo', async () => {
  for (const leave of [false, true]) {
    const { tracking, calls, storage, load } = await setup();
    tracking.updateTrackingConsent(granted);
    if (leave) window.location.pathname = '/demo/jobs/';
    tracking.updateTrackingConsent(leave ? granted : {});
    load(); assert.equal(storage.size, 0); assert.equal(events(calls).length, 0);
    assert.equal(calls.filter(call => call[0] === 'config').length, 0);
  }
});
test('Tag Assistant signals can observe a recent visit once per document without bypassing consent', async () => {
  for (const signal of ['?_dbg=1&hotel=private', '?gtm_debug=12345&email=private']) {
    const { tracking, calls, storage, load } = await setup();
    storage.set('staymaint:demo-view:v2:ads', String(Date.now() + 1800000));
    window.location.search = signal;
    assert.equal(tracking.trackDemoView(), false);
    tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' }); load();
    assert.equal(events(calls).length, 1); assert.equal(tracking.trackDemoView(), false);
    tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' }); tracking.trackDemoView();
    assert.equal(events(calls).length, 1); assert.ok(!JSON.stringify(events(calls)).includes('private'));
    const reloaded = await import(`../app/lib/analytics/tracking.mjs?debug-reload=${Math.random()}`);
    reloaded.initializeTracking(base); reloaded.updateTrackingConsent(granted); reloaded.trackDemoView();
    assert.equal(events(calls).filter(c => c[1] === 'page_view').length, 1);
  }
});
test('a client command failure rolls back its marker and can be retried', async () => {
  const { tracking, calls, storage, load } = await setup();
  const working = window.gtag;
  window.gtag = (...args) => { if (args[0] === 'event') throw Error('SDK failure'); working(...args); };
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' }); load();
  assert.equal(storage.size, 0); assert.equal(events(calls).length, 0);
  window.gtag = working; assert.equal(tracking.trackDemoView(), true); assert.equal(events(calls).length, 1);
});
test('an existing host Google loader is observed and reused, never replaced', async () => {
  const { tracking, calls, scripts, element, load, fail } = await setup();
  const host = element(); host.id = 'host-google-tag'; scripts.push(host);
  tracking.updateTrackingConsent(granted); fail(); tracking.updateTrackingConsent(granted);
  assert.equal(scripts.length, 1); assert.equal(scripts[0], host);
  load(); assert.equal(events(calls).length, 2);
});

test('a Tag Assistant namespace or placeholder is not proof that our pending SDK loaded', async () => {
  const { tracking, calls, storage, load } = await setup();
  window.google_tag_manager = {};
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(tracking.trackDemoView(), false); assert.equal(storage.size, 0);
  window.google_tag_manager[base.analyticsId] = {};
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(tracking.trackDemoView(), false); assert.equal(events(calls).length, 0);
  load(); assert.equal(events(calls).length, 1);
});
test('a host SDK arriving after our failed load is reused without adding a duplicate tag', async () => {
  const { tracking, calls, scripts, element, fail } = await setup();
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' }); fail();
  const host = element(); host.id = 'host-google-tag'; host.src = 'https://www.googletagmanager.com/gtag/js?id=G-7G6742V1NE';
  scripts.push(host); window.google_tag_manager = { [base.analyticsId]: {} };
  tracking.updateTrackingConsent({ ad_storage: 'granted', ad_user_data: 'granted' });
  assert.equal(scripts.length, 1); assert.equal(scripts[0], host);
  assert.equal(tracking.trackDemoView(), true); assert.equal(events(calls).length, 1);
});
