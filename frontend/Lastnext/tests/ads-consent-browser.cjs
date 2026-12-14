// Always intercept Google and the receipt API: never send synthetic conversions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const preview = new URL(process.env.ADS_CONSENT_PREVIEW_URL || 'http://127.0.0.1:3148');
if (!['127.0.0.1', 'localhost'].includes(preview.hostname)) throw Error('Consent fixtures require a loopback preview');
const canonical = 'https://staymaint.com';
const analyticsKey = 'staymaint-public-analytics', adsKey = 'staymaint-google-ads-consent-v1';
const output = process.env.ADS_CONSENT_TEST_OUTPUT || '/tmp/staymaint-ads-consent-browser';
const calls = page => page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item)));
const conversions = entries => entries.filter(item => item[0] === 'event' && item[1] === 'conversion');
const latestConsent = entries => entries.filter(item => item[0] === 'consent' && item[1] === 'update').at(-1)[2];

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const harness = spawn(process.execPath, [path.join(__dirname, '../scripts/ads-consent-preview.mjs')], {
    env: { ...process.env, ADS_CONSENT_PREVIEW_PORT: preview.port }, stdio: 'inherit', detached: true,
  });
  let browser;
  const results = [];
  try {
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      try { ready = (await fetch(preview, { signal: AbortSignal.timeout(2000) })).ok; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(ready, 'Consent preview must be ready');
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    async function createContext(options = {}) {
      const context = await browser.newContext({ viewport: { width: options.width || 390, height: 844 }, serviceWorkers: 'block' });
      context.setDefaultTimeout(20000);
      if (context.routeWebSocket) await context.routeWebSocket('**/*', route => route.close());
      let receipt = options.receipt || 'fixture-confirmed-signup';
      const requests = [], errors = [], google = [];
      await context.addInitScript(({ analyticsKey, adsKey, options }) => {
        // Init scripts can also run in opaque internal documents with no storage.
        try {
          if (options.storedAnalytics) localStorage.setItem(analyticsKey, 'granted');
          if (options.storedAds) localStorage.setItem(adsKey, 'granted');
        } catch {}
        if (options.gpc) Object.defineProperty(navigator, 'globalPrivacyControl', { value: true });
        if (options.dnt) Object.defineProperty(navigator, 'doNotTrack', { value: '1' });
        if (options.blockAdsWrite) {
          const original = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key === adsKey) throw new Error('Blocked preference write');
            return original.call(this, key, value);
          };
        }
      }, { analyticsKey, adsKey, options });
      context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
      await context.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url());
        if (/googletagmanager|google-analytics|googleadservices|doubleclick/.test(url.hostname)) {
          google.push(url.hostname);
          return route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* Google stub: no real network or conversions. */' });
        }
        if (url.origin !== canonical) return route.abort();
        if (url.pathname === '/api/analytics/events/') {
          const channels = request.postDataJSON().channels;
          requests.push(channels);
          return route.fulfill({ status: 200, json: { events: [{ id: receipt, event: 'sign_up', channels: channels.sign_up || [] }] } });
        }
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort();
        return route.fulfill({ response: await route.fetch({ url: preview.origin + url.pathname + url.search }) });
      });
      return { context, requests, errors, google, setReceipt: value => { receipt = value; } };
    }
    for (const locale of ['en', 'th']) for (const width of [320, 1280]) {
      const state = await createContext({ width, receipt: `fixture-${locale}-${width}` });
      const page = await state.context.newPage();
      const route = locale === 'th' ? '/th/' : '/';
      const text = locale === 'th'
        ? { analytics: 'อนุญาตการวัดผล', allow: 'อนุญาตการวัดผล Google Ads', off: 'ปิดการวัดผล Google Ads' }
        : { analytics: 'Allow conversion measurement', allow: 'Allow Google Ads measurement', off: 'Keep Google Ads off' };
      await page.goto(canonical + route, { waitUntil: 'networkidle' });
      assert.equal(state.google.length, 0);
      assert.equal(state.requests.length, 0);
      assert.equal(await page.getByRole('button', { name: text.off, exact: true }).getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: text.analytics, exact: true }).click();
      await page.waitForFunction(() => window.dataLayer.some(item => item[0] === 'event' && item[1] === 'sign_up'));
      assert.equal(conversions(await calls(page)).length, 0, 'Analytics alone never grants Ads');
      await page.getByRole('button', { name: text.allow, exact: true }).click();
      await page.waitForFunction(() => window.dataLayer.some(item => item[0] === 'event' && item[1] === 'conversion'));
      const entries = await calls(page), sent = conversions(entries);
      assert.equal(sent.length, 1);
      assert.equal(sent[0][2].send_to, 'AW-875711646/plzHCITsrMgdEJ6ZyaED');
      assert.equal(latestConsent(entries).ad_personalization, 'denied');
      assert.equal(await page.locator('#staymaint-google-tag').count(), 1);
      assert.equal(await page.getByRole('status').innerText(), locale === 'th' ? 'สถานะการยินยอม Google Ads: อนุญาตแล้ว' : 'Google Ads consent: Allowed');
      assert.ok(!state.requests.some(request => request.purchase.includes('ads')), 'Missing purchase label disables purchase Ads');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, `consent-${locale}-${width}.png`), fullPage: true });
      await page.getByRole('link', { name: 'Next fixture page' }).click();
      await page.waitForLoadState('networkidle');
      assert.equal(conversions(await calls(page)).length, 1, 'Client navigation never duplicates signup');
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(conversions(await calls(page)).length, 0, 'Refresh never replays the confirmed receipt');
      const other = await state.context.newPage();
      await other.goto(canonical + route, { waitUntil: 'networkidle' });
      assert.equal(conversions(await calls(other)).length, 0, 'A second tab never replays the receipt');
      await page.getByRole('button', { name: text.off, exact: true }).click();
      assert.equal(await page.getByRole('status').innerText(), locale === 'th' ? 'สถานะการยินยอม Google Ads: ปิดอยู่' : 'Google Ads consent: Off');
      await other.waitForFunction(key => localStorage.getItem(key) === 'denied' && window.dataLayer.filter(item => item[0] === 'consent' && item[1] === 'update').at(-1)[2].ad_storage === 'denied', adsKey);
      state.setReceipt(`second-${locale}-${width}`);
      await page.evaluate(() => window.dispatchEvent(new Event('staymaint:analytics-consent')));
      await page.waitForFunction(() => window.dataLayer.some(item => item[0] === 'event' && item[1] === 'sign_up'));
      assert.equal(await other.getByRole('button', { name: text.off, exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(conversions(await calls(page)).length, 0, 'Withdrawal prevents new Ads conversions');
      assert.equal(conversions(await calls(other)).length, 0);
      assert.equal(latestConsent(await calls(page)).analytics_storage, 'granted');
      assert.deepEqual(state.errors, []);
      results.push({ locale, width, independentConsent: true, duplicatePrevention: true, crossTabWithdrawal: true });
      await state.context.close();
    }
    const adsOnly = await createContext();
    const adsPage = await adsOnly.context.newPage();
    await adsPage.goto(canonical, { waitUntil: 'networkidle' });
    await adsPage.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    await adsPage.waitForFunction(() => window.dataLayer.some(item => item[0] === 'event' && item[1] === 'conversion'));
    assert.equal(await adsPage.locator('#staymaint-google-tag').getAttribute('src'), 'https://www.googletagmanager.com/gtag/js?id=G-7G6742V1NE');
    assert.ok(!(await calls(adsPage)).some(item => item[0] === 'config' && item[1] === 'G-7G6742V1NE'));
    assert.equal(latestConsent(await calls(adsPage)).analytics_storage, 'denied');
    assert.deepEqual(adsOnly.errors, []);
    results.push({ adsOnlyUsesPrimaryLoader: true, analyticsRemainsDenied: true });
    await adsOnly.context.close();
    for (const privacy of [{ gpc: true }, { dnt: true }]) {
      const state = await createContext({ ...privacy, storedAnalytics: true, storedAds: true });
      const page = await state.context.newPage();
      await page.goto(canonical, { waitUntil: 'networkidle' });
      await page.getByText('Off: your browser privacy preference is respected.', { exact: true }).waitFor();
      assert.equal(state.google.length, 0);
      assert.equal(state.requests.length, 0);
      assert.equal(await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).count(), 0);
      assert.deepEqual(state.errors, []);
      results.push({ privacy, storedGrantsOverridden: true });
      await state.context.close();
    }
    const blocked = await createContext({ blockAdsWrite: true });
    const page = await blocked.context.newPage();
    await page.goto(canonical, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).getAttribute('aria-pressed'), 'false');
    assert.equal(blocked.google.length, 0);
    await page.getByRole('alert').filter({ hasText: 'Could not save your choice' }).waitFor();
    assert.deepEqual(blocked.errors, []);
    await blocked.context.close();
    results.push({ failedStorageWriteDenied: true });
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify({ results, googleNetworkStubbed: true, productionUsersCreated: false }, null, 2));
    console.log(`Ads consent browser fixtures passed: ${results.length} cases; Google and receipt API fully stubbed.`);
  } finally {
    if (browser) await browser.close();
    if (harness.exitCode === null) {
      const exited = new Promise(resolve => harness.once('exit', resolve));
      try { process.kill(-harness.pid, 'SIGTERM'); } catch {}
      await Promise.race([exited, new Promise(resolve => { const timer = setTimeout(resolve, 5000); timer.unref(); })]);
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
