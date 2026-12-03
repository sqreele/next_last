import { writeFile } from 'node:fs/promises';
import { getPublicPageLocale } from '../app/lib/public-seo.mjs';
const origin = process.argv[2] || 'https://staymaint.com';
const outputIndex = process.argv.indexOf('--output');
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : null;
const canonicalOrigin = 'https://staymaint.com';
const attr = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)].map(match => [match[1].toLowerCase(), match[3].replace(/&amp;/g, '&')]));
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().replace(/&amp;/g, '&');
function key(url) { const parsed = new URL(url, canonicalOrigin); return parsed.origin + (decodeURI(parsed.pathname).replace(/\/$/, '') || '/'); }
async function get(path, redirect = 'follow') {
  const url = new URL(new URL(path, canonicalOrigin).pathname + new URL(path, canonicalOrigin).search, origin);
  const started = performance.now();
  const response = await fetch(url, { redirect, signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'StayMaint-Public-SEO-Audit/1.0' } });
  return { response, html: await response.text(), elapsed_ms: Math.round(performance.now() - started) };
}
const issues = [];
const check = (condition, type, url) => { if (!condition) issues.push({ type, url }); };
const robots = await get('/robots.txt');
check(robots.response.status === 200, 'robots_status', '/robots.txt');
check(robots.html.includes('Sitemap: https://staymaint.com/sitemap.xml'), 'sitemap_not_advertised', '/robots.txt');
const sitemap = await get('/sitemap.xml');
check(sitemap.response.status === 200, 'sitemap_status', '/sitemap.xml');
const urls = [...sitemap.html.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
check(urls.length > 0 && new Set(urls).size === urls.length, 'empty_or_duplicate_sitemap', '/sitemap.xml');
const pages = [];
for (const url of urls) {
  const { response, html, elapsed_ms } = await get(url);
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => attr(match[0]));
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => attr(match[0]));
  const canonical = links.filter(link => link.rel === 'canonical');
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map(match => text(match[1]));
  const title = text(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const description = metas.find(meta => meta.name === 'description')?.content;
  const lang = attr(html.match(/<html\b[^>]*>/i)?.[0] || '').lang;
  const alternates = links.filter(link => link.hreflang).map(link => ({ locale: link.hreflang, href: link.href }));
  const schemas = [];
  let schemaErrors = 0;
  for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const data = JSON.parse(match[1]); schemas.push(...(data['@graph'] || [data])); } catch { schemaErrors++; }
  }
  const anchors = [...html.matchAll(/<a\b[^>]*>/gi)].map(match => attr(match[0])).filter(anchor => anchor.href).map(anchor => new URL(anchor.href, url));
  const publicLinks = anchors.filter(target => target.origin === canonicalOrigin && getPublicPageLocale(target.pathname)).map(target => target.href);
  const robotsValues = metas.filter(meta => /^(robots|googlebot)$/.test(meta.name)).map(meta => meta.content).concat(response.headers.get('x-robots-tag') || '');
  check(response.status === 200, 'public_status', url);
  check(getPublicPageLocale(new URL(url).pathname), 'unexpected_sitemap_path', url);
  check(title && description, 'missing_title_or_description', url);
  check(h1.length === 1, 'h1_count', url);
  check(canonical.length === 1 && key(canonical[0].href) === key(url), 'canonical_mismatch', url);
  check(lang === getPublicPageLocale(new URL(url).pathname), 'language_mismatch', url);
  check(!robotsValues.some(value => /noindex/i.test(value)), 'public_noindex', url);
  check(schemaErrors === 0, 'schema_json_invalid', url);
  const images = [...html.matchAll(/<img\b[^>]*>/gi)].map(match => attr(match[0]));
  check(images.every(image => 'alt' in image), 'missing_image_alt', url);
  pages.push({ url: decodeURI(url), status: response.status, title, description, canonical: canonical[0]?.href, lang, h1, alternates, schemas, publicLinks, html_bytes: Buffer.byteLength(html), elapsed_ms });
}
const pagesByKey = new Map(pages.map(page => [key(page.url), page]));
for (const page of pages) {
  for (const alternate of page.alternates) {
    const target = pagesByKey.get(key(alternate.href));
    check(target?.alternates.some(link => key(link.href) === key(page.url)), 'hreflang_not_reciprocal', page.url);
  }
  check(!pages.some(other => other.url !== page.url && other.title === page.title), 'duplicate_title', page.url);
}
const reached = new Set([key(canonicalOrigin)]);
let changed = true;
while (changed) {
  changed = false;
  for (const page of pages) if (reached.has(key(page.url))) for (const link of page.publicLinks) if (!reached.has(key(link))) { reached.add(key(link)); changed = true; }
}
for (const page of pages) check(reached.has(key(page.url)), 'orphan_from_homepage', page.url);
const probes = [];
for (const [path, expected] of [['/__seo-regression-missing/', 404], ['/knowledge/missing/', 404], ['/auth/login/', 200], ['/offline/', 200], ['/demo/', 200], ['/dashboard/jobs-report/', 307], ['/platform/', 307], ['/api/v1/jobs/', 401], ['/api/v1/platform/summary/', 401]]) {
  const { response, html } = await get(path, 'manual');
  const noindex = /<meta name="robots" content="noindex/.test(html) || /noindex/.test(response.headers.get('x-robots-tag') || '');
  const streamedRedirect = response.status === 200 && noindex && [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => attr(match[0])).some(meta => meta.id === '__next-page-redirect' && meta['http-equiv'] === 'refresh' && /^\d+;url=\/auth\/login(?:[?\/]|$)/.test(meta.content || ''));
  const isPrivateRedirect = [307, 308, 302, 303].includes(response.status) || streamedRedirect;
  check(response.status === expected || (expected === 307 && isPrivateRedirect), 'probe_status', path);
  if ([200, 404].includes(expected)) check(noindex, 'nonpublic_missing_noindex', path);
  probes.push({ path, streamed_redirect: streamedRedirect, status: response.status, noindex, location: response.headers.get('location') });
}
const report = { checked_at: new Date().toISOString(), origin, public_pages: pages.length, issues, pages, probes, caveat: 'HTTP/HTML audit only. Index coverage, rankings and field Core Web Vitals require Search Console/CrUX data.' };
if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ public_pages: pages.length, issues, probes, output }, null, 2));
if (issues.length) process.exitCode = 1;
