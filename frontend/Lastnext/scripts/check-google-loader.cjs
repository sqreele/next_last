// Anonymous diagnostic: real Google JavaScript, no receipt claims or measurement hits.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const canonical = 'https://staymaint.com';
const target = process.env.GOOGLE_LOADER_PREVIEW || canonical;
if (![canonical, 'http://127.0.0.1:3499'].includes(target)) throw Error('Unexpected diagnostic target');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(20000);
  const scripts = [], failedScripts = [], errors = [], blockedAdsRequests = [];
  let blockedExternalRequests = 0;
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === canonical) {
      if (url.pathname === '/api/analytics/events/') return route.fulfill({ status: 200, json: { events: [] } });
      if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
      if (target === canonical) return route.continue();
      try { return await route.fulfill({ response: await route.fetch({ url: target + url.pathname + url.search }) }); }
      catch (error) { if (!/disposed|closed/i.test(error.message)) throw error; return; }
    }
    if (url.hostname === 'www.googletagmanager.com' && request.method() === 'GET' && request.resourceType() === 'script') return route.continue();
    if (/googleadservices\.com$|google\.com$/.test(url.hostname)) {
      const label = url.searchParams.get('label');
      if (label) blockedAdsRequests.push({ path: url.pathname, label });
    }
    blockedExternalRequests++;
    return route.abort();
  });
  await context.addInitScript(() => { try { localStorage.setItem('staymaint-demo-language', 'en'); } catch {} });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.hostname === 'www.googletagmanager.com') scripts.push({ path: url.pathname, id: url.searchParams.get('id'), status: response.status() });
  });
  page.on('requestfailed', request => {
    const url = new URL(request.url());
    if (url.hostname === 'www.googletagmanager.com' && request.resourceType() === 'script') failedScripts.push({ path: url.pathname, id: url.searchParams.get('id'), error: request.failure()?.errorText });
  });
  try {
    await page.goto(canonical + '/demo/?gtm_debug=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__staymaintConsentInitialized === true);
    assert.equal(scripts.length, 0, 'No Google loader before consent');
    await page.getByRole('button', { name: 'Allow Google Ads measurement', exact: true }).click();
    await page.waitForFunction(() => !!window.google_tag_manager);
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('#staymaint-google-tag').getAttribute('src'), 'https://www.googletagmanager.com/gtag/js?id=G-7G6742V1NE');
    assert.ok(scripts.some(script => script.id === 'G-7G6742V1NE' && script.status === 200), 'Primary Google script must load successfully');
    const state = await page.evaluate(() => ({
      adsChoice: localStorage.getItem('staymaint-google-ads-consent-v1'),
      commands: (window.dataLayer || []).map(item => Array.from(item)),
      runtimeTags: Object.keys(window.google_tag_manager || {}).filter(key => /^(G-|AW-|GT-)/.test(key)),
    }));
    assert.equal(state.adsChoice, 'granted');
    assert.ok(state.commands.some(command => command[0] === 'event' && command[1] === 'page_view' && command[2].page_location === 'https://staymaint.com/demo/'));
    assert.ok(state.commands.some(command => command[0] === 'config' && command[1] === 'AW-875711646'));
    assert.ok(!state.commands.some(command => command[0] === 'config' && command[1] === 'G-7G6742V1NE'), 'Ads-only consent must not configure Analytics');
    assert.ok(!state.commands.some(command => command[0] === 'event' && command[1] === 'conversion'));
    const expectedDemoLabel = process.env.GOOGLE_DEMO_EXPECTED_LABEL || '6RVYCNyco84dEJ6ZyaED';
    assert.ok(blockedAdsRequests.some(request => request.label === expectedDemoLabel), 'The codeless URL rule must generate the expected Demo View conversion');
    assert.deepEqual(errors, []);
    const report = { target, primaryLoaderPassed: true, realGoogleScripts: true, measurementRequestsBlocked: true, receiptApiStubbedEmpty: true, blockedExternalRequests, blockedAdsRequests, scripts, failedScripts, runtimeTags: state.runtimeTags, adsConsent: state.adsChoice, analyticsConfigured: false, productionUsersCreated: false };
    const output = process.env.GOOGLE_LOADER_REPORT;
    if (output) fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally { await context.unrouteAll({ behavior: 'ignoreErrors' }); await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
