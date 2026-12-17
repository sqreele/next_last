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
      let failedOnce = false, releaseGoogle;
      const googleGate = options.holdGoogle ? new Promise(resolve => { releaseGoogle = resolve; }) : Promise.resolve();
      await context.addInitScript(({ analyticsKey, adsKey, options }) => {
        // Init scripts can also run in opaque internal documents with no storage.
        try {
          if (options.storedAnalytics) localStorage.setItem(analyticsKey, 'granted');
          if (options.storedAds) localStorage.setItem(adsKey, 'granted');
          if (options.recentView) localStorage.setItem('staymaint:demo-view:v2:ads', String(Date.now() + 1800000));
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
          if (options.failFirstGoogle && !failedOnce) { failedOnce = true; return route.abort(); }
          await googleGate;
          try { return await route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* Google stub: no real network or conversions. */' }); }
          catch (error) { if (!/closed|disposed/i.test(error.message)) throw error; return; }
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
      return { context, requests, errors, google, releaseGoogle: () => releaseGoogle?.(), setReceipt: value => { receipt = value; } };
    }
    for (const locale of ['en', 'th']) for (const width of [320, 1280]) {
      const state = await createContext({ width });
      const page = await state.context.newPage();
      const query = locale === 'th' ? '?locale=th' : '';
      const text = locale === 'th'
        ? { analytics: 'อนุญาตการวัดผล', allow: 'อนุญาตการวัดผล Google Ads', off: 'ปิดการวัดผล Google Ads' }
        : { analytics: 'Allow conversion measurement', allow: 'Allow Google Ads measurement', off: 'Keep Google Ads off' };
      await page.goto(canonical + '/' + query, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: text.analytics, exact: true }).click();
      assert.equal(state.google.length, 0, 'Home never loads Google even after consent');
      assert.equal(state.requests.length, 0);
      await page.getByRole('link', { name: 'Demo fixture page' }).click();
      await page.waitForFunction(() => window.dataLayer?.some(item => item[0] === 'event' && item[1] === 'demo_view'));
      let entries = await calls(page);
      assert.deepEqual(entries.filter(item => item[0] === 'event').map(item => item[1]), ['demo_view']);
      await page.getByRole('button', { name: text.allow, exact: true }).click();
      await page.waitForFunction(() => window.dataLayer?.some(item => item[0] === 'event' && item[1] === 'page_view'));
      entries = await calls(page);
      assert.deepEqual(entries.filter(item => item[0] === 'event').map(item => item[1]), ['demo_view', 'page_view']);
      const adsView = entries.find(item => item[0] === 'event' && item[1] === 'page_view')[2];
      assert.equal(adsView.send_to, 'AW-875711646');
      assert.equal(adsView.page_location, 'https://staymaint.com/demo/');
      assert.equal(conversions(entries).length, 0);
      assert.equal(latestConsent(entries).ad_personalization, 'denied');
      assert.equal(await page.locator('#staymaint-google-tag').count(), 1);
      assert.equal(await page.getByRole('status').innerText(), locale === 'th' ? 'สถานะการยินยอม Google Ads: อนุญาตแล้ว' : 'Google Ads consent: Allowed');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, `demo-view-${locale}-${width}.png`), fullPage: true });
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal((await calls(page)).filter(item => item[0] === 'event').length, 0, 'Refresh never repeats this visit');
      const other = await state.context.newPage();
      await other.goto(canonical + '/demo/' + query, { waitUntil: 'networkidle' });
      assert.equal((await calls(other)).filter(item => item[0] === 'event').length, 0, 'Tabs share the visit marker');
      await page.getByRole('button', { name: text.off, exact: true }).click();
      await other.waitForFunction(() => window.dataLayer.filter(item => item[0] === 'consent' && item[1] === 'update').at(-1)[2].ad_storage === 'denied');
      assert.equal(latestConsent(await calls(page)).analytics_storage, 'granted');
      await page.getByRole('link', { name: 'Next fixture page' }).click();
      await page.waitForFunction(() => /^\/next\/?$/.test(location.pathname));
      await page.waitForFunction(() => window.dataLayer.filter(item => item[0] === 'consent' && item[1] === 'update').at(-1)[2].analytics_storage === 'denied');
      assert.equal(state.requests.length, 0, 'No backend receipts are collected');
      assert.deepEqual(state.errors, []);
      results.push({ locale, width, onlyDemoViews: true, noConversionsOrReceipts: true, reloadAndTabDeduplication: true, crossTabWithdrawal: true });
      await state.context.close();
    }
    for (const signal of ['?_dbg=1', '?gtm_debug=12345']) {
      const state = await createContext({ storedAds: true, recentView: true });
      const page = await state.context.newPage();
      await page.goto(canonical + '/demo/' + signal, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => window.dataLayer?.some(x => x[0] === 'event' && x[1] === 'page_view'));
      await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
      assert.equal((await calls(page)).filter(x => x[0] === 'event' && x[1] === 'page_view').length, 1);
      assert.equal(conversions(await calls(page)).length, 0);
      assert.equal(latestConsent(await calls(page)).analytics_storage, 'denied');
      results.push({ tagAssistantSignal: signal, recentVisitDetectableOnce: true });
      await state.context.close();
    }
    const debugNavigation = await createContext({ storedAds: true, recentView: true });
    const debugPage = await debugNavigation.context.newPage();
    await debugPage.goto(canonical + '/demo/', { waitUntil: 'networkidle' });
    assert.equal((await calls(debugPage)).filter(x => x[0] === 'event').length, 0);
    await debugPage.getByRole('link', { name: 'Debug fixture page' }).click();
    await debugPage.waitForFunction(() => window.dataLayer?.some(x => x[0] === 'event' && x[1] === 'page_view'));
    assert.equal((await calls(debugPage)).filter(x => x[0] === 'event' && x[1] === 'page_view').length, 1);
    results.push({ queryOnlyDebugNavigationDetected: true }); await debugNavigation.context.close();
    const retry = await createContext({ failFirstGoogle: true });
    const retryPage = await retry.context.newPage();
    await retryPage.goto(canonical + '/demo/', { waitUntil: 'networkidle' });
    await retryPage.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    await retryPage.waitForFunction(() => document.querySelector('#staymaint-google-tag')?.dataset.staymaintFailed === 'true');
    assert.equal(await retryPage.evaluate(() => localStorage.getItem('staymaint:demo-view:v2:ads')), null);
    await retryPage.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    await retryPage.waitForFunction(() => window.dataLayer?.some(x => x[0] === 'event' && x[1] === 'page_view'));
    assert.equal(retry.google.length, 2); assert.equal(await retryPage.locator('#staymaint-google-tag').count(), 1);
    assert.equal((await calls(retryPage)).filter(x => x[0] === 'event' && x[1] === 'page_view').length, 1);
    results.push({ failedLoaderDoesNotConsumeVisit: true, retryUsesOneLoader: true }); await retry.context.close();
    for (const leaveDemo of [false, true]) {
      const held = await createContext({ holdGoogle: true });
      const heldPage = await held.context.newPage();
      await heldPage.goto(canonical + '/demo/', { waitUntil: 'networkidle' });
      await heldPage.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
      if (leaveDemo) {
        await heldPage.getByRole('link', { name: 'Next fixture page' }).click();
        await heldPage.waitForFunction(() => /^\/next\/?$/.test(location.pathname));
      } else await heldPage.getByRole('button', { name: 'Keep Google Ads off', exact: true }).click();
      held.releaseGoogle();
      await heldPage.waitForFunction(() => document.querySelector('#staymaint-google-tag')?.dataset.staymaintLoaded === 'true');
      assert.equal((await calls(heldPage)).filter(x => x[0] === 'event').length, 0);
      assert.equal(await heldPage.evaluate(() => localStorage.getItem('staymaint:demo-view:v2:ads')), null);
      results.push({ lateLoadBlockedAfter: leaveDemo ? 'route exit' : 'consent withdrawal' }); await held.context.close();
    }
    const scoped = await createContext({ storedAnalytics: true, storedAds: true });
    for (const path of ['/', '/auth/register/', '/contact/', '/dashboard/', '/demo/jobs/']) {
      const page = await scoped.context.newPage();
      await page.goto(canonical + path, { waitUntil: 'networkidle' });
      assert.equal(scoped.google.length, 0); assert.equal(scoped.requests.length, 0);
      assert.equal((await calls(page)).length, 0);
      await page.close();
    }
    await scoped.context.close(); results.push({ nonDemoPagesNeverLoadGoogle: true });
    for (const privacy of [{ gpc: true }, { dnt: true }]) {
      const state = await createContext({ ...privacy, storedAnalytics: true, storedAds: true });
      const page = await state.context.newPage();
      await page.goto(canonical + '/demo/?_dbg=1', { waitUntil: 'networkidle' });
      await page.getByText('Off: your browser privacy preference is respected.', { exact: true }).waitFor();
      assert.equal(state.google.length, 0); assert.equal(state.requests.length, 0);
      assert.deepEqual(state.errors, []); results.push({ privacy, storedGrantsOverridden: true });
      await state.context.close();
    }
    const blocked = await createContext({ blockAdsWrite: true });
    const page = await blocked.context.newPage();
    await page.goto(canonical + '/demo/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Could not save your choice' }).waitFor();
    assert.equal(blocked.google.length, 0); assert.deepEqual(blocked.errors, []);
    await blocked.context.close(); results.push({ failedStorageWriteDenied: true });
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify({ results, googleNetworkStubbed: true, productionUsersCreated: false }, null, 2));
    console.log(`Demo-only browser fixtures passed: ${results.length} cases; no conversion events or receipt requests.`);
  } finally {
    if (browser) await browser.close();
    if (harness.exitCode === null) {
      const exited = new Promise(resolve => harness.once('exit', resolve));
      try { process.kill(-harness.pid, 'SIGTERM'); } catch {}
      await Promise.race([exited, new Promise(resolve => { const timer = setTimeout(resolve, 5000); timer.unref(); })]);
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
