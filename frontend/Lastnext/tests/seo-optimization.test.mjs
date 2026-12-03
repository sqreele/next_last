import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import sharp from 'sharp';
import { KNOWLEDGE_ROUTES, KNOWLEDGE_LANGUAGE_PAIRS, getKnowledgeAlternates } from '../app/lib/knowledge-routes.mjs';
import { getPublicPageLocale, isMissingPublicPage } from '../app/lib/public-seo.mjs';
import { conversionPayload } from '../app/lib/conversion-events.mjs';
const source = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
async function load(path, imports = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(await source(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, URL, require(name) { if (name in imports) return imports[name]; throw Error('Unexpected import ' + name); },
  });
  return exports;
}
const { seoConfig } = await load('app/lib/seo-config.ts');
const { englishGuides, thaiGuides, guidePath } = await load('app/lib/knowledge-content.ts');
const { publicPageSchema, schemaJson } = await load('app/lib/public-schema.ts', { './seo-config': { seoConfig } });

test('homepage uses the requested distinct primary title and H1', async () => {
  const page = await source('app/page.tsx');
  const home = await source('app/HomepageClient.tsx');
  assert.match(page, /absolute: "Hotel Maintenance Management Software \| StayMaint"/);
  assert.match(home, /Hotel Maintenance Management Software for Engineering Teams/);
  assert.doesNotMatch(home, /Join thousands|14-day free trial/);
});

test('every new knowledge URL is public in the correct language and unknown slugs stay 404', () => {
  for (const route of KNOWLEDGE_ROUTES) {
    assert.equal(getPublicPageLocale(route.path), route.locale);
    assert.equal(isMissingPublicPage(route.path), false);
  }
  for (const path of ['/knowledge/missing/', '/th/knowledge/missing/', '/knowledge/private/customer/']) assert.equal(isMissingPublicPage(path), true);
  for (const path of ['/dashboard/jobs-report/', '/platform/', '/auth/login/', '/report/property/room/']) assert.equal(getPublicPageLocale(path), null);
});

test('knowledge language pairs are reciprocal, self-inclusive and canonical', () => {
  for (const pair of KNOWLEDGE_LANGUAGE_PAIRS) {
    const en = getKnowledgeAlternates(pair.en, 'https://staymaint.com');
    const th = getKnowledgeAlternates(pair.th, 'https://staymaint.com');
    assert.deepEqual(en.languages, th.languages);
    assert.equal(en.canonical, en.languages.en);
    assert.equal(th.canonical, th.languages.th);
  }
  assert.equal(getKnowledgeAlternates('/knowledge/hotel-maintenance-kpis/', 'https://staymaint.com').languages, undefined);
});

test('guides have distinct primary intent, substantial sections, templates and contextual product links', async () => {
  const guides = [...Object.values(englishGuides), ...Object.values(thaiGuides)];
  assert.equal(new Set(guides.map(guide => guide.primaryKeyword)).size, guides.length);
  for (const guide of guides) {
    assert.ok(KNOWLEDGE_ROUTES.some(route => route.path === guidePath(guide)));
    assert.ok(guide.sections.length >= 4);
    assert.ok(guide.sections.every(section => section.paragraphs.length >= 2));
    assert.ok(guide.related.some(link => !link.href.includes('/knowledge/')));
    await access(new URL('../public' + guide.template.href, import.meta.url));
  }
});

test('schema matches canonical pages, visible breadcrumb order and uses no fabricated ratings', () => {
  const graph = publicPageSchema('/knowledge/hotel-maintenance-kpis/', 'Hotel Maintenance KPIs', 'Definitions', 'en', true);
  assert.equal(graph['@graph'][0]['@type'], 'Article');
  assert.equal(graph['@graph'][0].url, 'https://staymaint.com/knowledge/hotel-maintenance-kpis/');
  const crumbs = graph['@graph'][1].itemListElement;
  assert.equal(crumbs.length, 3);
  assert.deepEqual(Array.from(crumbs, crumb => crumb.position), [1, 2, 3]);
  assert.equal(crumbs[2].item, graph['@graph'][0].url);
  assert.doesNotMatch(schemaJson(graph), /aggregateRating|ratingValue|reviewCount/);
});

test('structured data escapes closing script tags without changing content', () => {
  const value = { title: '</script><script>alert(1)</script>' };
  const serialized = schemaJson(value);
  assert.equal(serialized.includes('<'), false);
  assert.deepEqual(JSON.parse(serialized), value);
});

test('measurement is opt-in and browser privacy preferences override consent', () => {
  assert.equal(conversionPayload('demo_request_click', '/', 'hero', { consent: 'denied' }), null);
  assert.equal(conversionPayload('demo_request_click', '/', 'hero', {}), null);
  assert.equal(conversionPayload('demo_request_click', '/', 'hero', { consent: 'granted', doNotTrack: '1' }), null);
  assert.equal(conversionPayload('demo_request_click', '/', 'hero', { consent: 'granted', globalPrivacyControl: true }), null);
});

test('conversion payload excludes identifiers, queries and private routes', () => {
  assert.deepEqual(conversionPayload('demo_request_click', '/contact/?email=private@example.test&token=secret#name', 'hero', { consent: 'granted' }), { event: 'demo_request_click', page_path: '/contact/', placement: 'hero' });
  assert.equal(conversionPayload('contact_submit_success', '/dashboard/profile/', 'form', { consent: 'granted' }), null);
  assert.equal(conversionPayload('unknown_event', '/', 'hero', { consent: 'granted' }), null);
});

test('downloads are editable BOM UTF-8 templates with example placeholders', async () => {
  for (const name of ['hotel-maintenance-checklist.csv', 'hotel-work-order-log.csv', 'hotel-engineering-kpi-sheet.csv']) {
    const csv = await source('public/templates/' + name);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.match(csv, /Example property/);
    assert.ok(csv.split('\n').length >= 3);
    assert.doesNotMatch(csv, /(?:^|,)=[A-Z]/m);
  }
});

test('product screenshots are authentic public demo captures with no customer attribution', async () => {
  const provenance = JSON.parse(await source('public/screenshots/provenance.json'));
  assert.equal(provenance.length, 2);
  for (const record of provenance) {
    assert.match(record.source, /^https:\/\/staymaint\.com\/demo\/(jobs|report)\/$/);
    assert.equal(record.customer_case_study, false);
    const image = await readFile(new URL('../public/screenshots/' + record.file, import.meta.url));
    const dimensions = await sharp(image).metadata();
    assert.equal(dimensions.width, 1280);
    assert.equal(dimensions.height, 900);
  }
});

test('public pages do not force dashboard exports into a global vendor bundle', async () => {
  const config = await source('next.config.mjs');
  assert.doesNotMatch(config, /name: 'vendor'/);
  assert.doesNotMatch(config, /runtimeChunk: 'single'/);
});
