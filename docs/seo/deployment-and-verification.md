# StayMaint SEO release and Search Console verification

This branch is for review. No production deployment is authorized by this runbook itself. The SEO task has not changed production data, authentication, tenant isolation or billing. Only a later explicit release approval should initiate the steps below.

## Review and reproducible validation

1. Review `audit-report.md`, `url-keyword-map.csv`, `metadata-comparison.csv`, the public demo screenshots and `changed-files.txt`.
2. Verify that the changed-file list contains no backend/authentication/tenant/billing/dashboard changes. Review additions to the public route inventory as exact public educational paths only.
3. Use Node 20 as in repository CI, install from the lockfile with `npm ci`, and run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:seo` in `frontend/Lastnext`.
4. Build with `STAYMAINT_LOW_MEMORY_BUILD=1 NODE_OPTIONS=--max-old-space-size=1024 npm run build`. The final local validation may use a lower heap because of host limits; see `validation.md` for the exact successful command.
5. Start `npm run preview:seo`. This serves a local production build on 127.0.0.1:3170 with a public-only plan fixture on port 3171. Every other fixture backend route returns 401. No production account or database is needed.
6. In another terminal run `npm run audit:seo -- http://127.0.0.1:3170 --output /tmp/staymaint-seo-review.json` and `npm run test:seo-browser -- http://127.0.0.1:3170`.
7. CI runs both rendered-HTML and browser checks after the production build. Existing CI billing/auth tests are retained, not replaced. An interactive Contact test uses a mocked 201 response and sends no message.

## Recommended approved production rollout

- Deploy a clean, reviewed commit on the feature branch after the normal merge/release process. Do not build from the original dirty workspace or deploy unrelated billing changes.
- This SEO change needs a frontend image only. No migration, backend restart, billing flag, entitlement change or customer-data update is required.
- Before replacing the frontend, record its current image ID and retain a rollback image tag. The current baseline is the previously released `14808e2a`; inspect the actual running revision again at release time rather than assuming it has not changed.
- Build the frontend from the approved clean source with the existing production public build arguments. Preserve the runtime environment and secrets without printing them.
- Recreate only the frontend using the existing Compose procedure with `--no-deps --no-build --wait`. Keep Nginx, database, Redis and backend running.
- Confirm frontend health, homepage/Pricing/Contact responses and all 22 public sitemap URLs. Confirm private APIs still return 401 anonymously and Jobs Report still requires authentication. Account-specific authorization needs the normal secure account test process; never publish private output in an SEO report.
- Re-run `audit:seo` against production, verify social-image/screenshot URLs and the public templates, and inspect Thai HTML before announcing success. Clear stale public HTML/sitemap cache only if required; do not purge customer media.

## Google Search Console verification checklist

Before changing Search Console:

- [ ] The owner has access to the correct `staymaint.com` Domain property or canonical HTTPS URL-prefix property. The supplied summary has not been independently authenticated by this audit.
- [ ] Save page and query exports for September 19–December 1, 2026, plus current 28-day and 3-month comparisons. Preserve search type, country and device filters.
- [ ] Group brand and non-brand queries. Add the eight priority keyword families from the brief, including management-system synonyms under the homepage owner.
- [ ] For each important query, inspect which pages receive impressions. Confirm a cannibalization hypothesis with page/query data before any consolidation or redirect.

After an approved deployment:

- [ ] Submit or refresh `https://staymaint.com/sitemap.xml`; expect 22 public canonical URLs, not private reports or raw CSV files.
- [ ] Use URL Inspection on the homepage, each priority commercial page, one Thai/English pair and each new educational route.
- [ ] Confirm crawl allowed, successful fetch, rendered content, indexability, user-declared canonical and Google-selected canonical. A successful local 200 is not proof that Google indexed the page.
- [ ] Review reciprocal/self-inclusive hreflang and the corresponding XML sitemap alternatives. Do not invent Thai alternatives for guides that have not been translated.
- [ ] Check Page indexing exclusions and duplicate/alternate canonical classifications. Preserve the intentional noindex state of login, demo, offline, platform and guest-report utility pages.
- [ ] Request indexing only for the approved public URLs after they exist in production. Do not submit dashboard or tenant-specific URLs.
- [ ] Validate Organization/WebPage/Article/Breadcrumb data in the appropriate schema tools. Basic SoftwareApplication data does not meet Google's rich-result requirements without verified price and genuine review/rating data; do not invent either.
- [ ] Inspect mobile field CWV/CrUX data where sufficient samples exist. Monitor LCP, INP and CLS over the reporting window; laboratory samples cannot establish an INP or 75th-percentile result.
- [ ] Annotate the release date and compare equivalent query/page/device/country groups. Do not attribute changes in aggregate CTR to titles without controlling for position and query mix.

## Conversion collection activation

Select an approved provider and retention policy before reporting conversion counts. Subscribe to `staymaint:conversion` or an explicitly configured existing `dataLayer`. The payload contract is exactly `event`, public `page_path` and `placement`. Keep measurement off until consent; respect DNT/GPC; verify opt-out after navigation. Do not attach full URLs, query strings, emails, names, form messages, account IDs or tenant IDs.

`contact_submit_success` represents accepted form submission, not a closed sale. `trial_signup_click` and `demo_request_click` are intent events. Completed trial creation, payment, booking or CRM attribution is outside this branch and requires a separately reviewed integration that respects the authentication/customer-data boundary.

## Rollback

1. If health, public rendering, language metadata or app behavior regresses, restore the recorded frontend image tag using the existing Compose image override/release mechanism.
2. Recreate only the frontend and repeat the health and public/private route probes. No database rollback is required because this change has no migration or customer-data write.
3. Keep current manager/admin grants and billing settings unchanged; they are not part of this SEO branch.
4. For a code rollback, revert the reviewed SEO commit and rebuild the frontend through the normal process. Do not reset the dirty original workspace or remove application volumes.
5. After rollback, verify the sitemap's actual public URL inventory and use Search Console only to reflect that released state. Do not redirect a temporarily unreleased Knowledge Hub to unrelated commercial pages merely to suppress 404s.

## Open release decisions

- Analytics provider, consent policy text and retention settings.
- Customer permission and evidence for a genuine case study.
- Genuine review/offer data for software-app rich-result eligibility, if pursued.
- Native engineering/content review for future Thai translations.
- Search Console raw exports and post-release real-user CWV evidence.
