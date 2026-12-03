# SEO validation results — December 3, 2026

Implementation: `feature/production-seo-2026-12`, isolated worktree based on `14808e2a`. No production deployment, Search Console submission, customer-data write or remote CI run was performed. Commands below run in `frontend/Lastnext` unless specified. Local Node version: 24.19.0; repository CI uses Node 20, so that environment still needs its normal CI run.

| Check | Final result | Evidence |
|---|---|---|
| `npm test` | PASS: 427 tests, 8 suites, zero failures/skips | [tests.log](evidence/tests.log) |
| `npm run test:seo` | PASS: 17 SEO regression tests | [seo-tests.log](evidence/seo-tests.log) |
| `npm run lint` | PASS under existing 184-warning budget: zero errors, 182 existing warnings | [lint.log](evidence/lint.log) |
| `NODE_OPTIONS='--max-old-space-size=512 --max-semi-space-size=8' npm run typecheck` | PASS, exit 0 | [typecheck.log](evidence/typecheck.log) |
| Production Next build | PASS, 105 static pages generated | [build.log](evidence/build.log) |
| Production public crawl | PASS: 16 public URLs, zero reported crawler issues | [production-audit.json](evidence/production-audit.json) |
| Final local production-preview crawl | PASS: 22 public URLs, zero reported crawler issues | [preview-after.json](evidence/preview-after.json) |
| Mobile/browser and conversion regressions | PASS: homepage, English and Thai landing pages; five conversion/privacy checks | [browser-after.json](evidence/browser-after.json) |
| `git diff --check` at repository root | PASS | No whitespace errors |

Exact successful final build command:

```sh
NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_VALIDATION=true STAYMAINT_LOW_MEMORY_BUILD=1 NODE_OPTIONS='--max-old-space-size=768 --max-semi-space-size=8' npm run build
```

The rendered crawler checks status, SSR content, title/description, exactly one H1, canonical, language, reciprocal hreflang, JSON-LD parsing, image alt attributes and graph reachability. It also probes intentional noindex utilities, real missing-page 404s, anonymous Jobs Report redirect, the platform streamed redirect and private API 401 responses. This is scoped regression coverage, not a penetration test or proof of Google indexing.

The browser test uses a 390×844 mobile viewport, checks overflow/page errors and compares read-only production homepage resources with the local build. Observed homepage decoded JavaScript: 3,632,515 bytes before and 721,519 after (about 80% less). ResourceTiming transfer bytes were unavailable and remain null. LCP and CLS are unthrottled lab samples; no field CWV, INP, Lighthouse score or ranking result is claimed. The [mobile screenshot](evidence/preview-home-mobile.png) was visually inspected.

Conversion checks verify default-off measurement, demo CTA/form prefill, one allowed PII-free event after a locally mocked contact 201, checklist download with opt-out preserved across navigation, and GPC overriding prior consent. No form email, production POST or account mutation was sent. Public product screenshots were captured from the existing isolated demo and visually inspected; provenance is in `frontend/Lastnext/public/screenshots/provenance.json`.

## Failed and corrected attempts

- The first full test attempt hit sandbox `spawnSync EPERM` for a date/time subprocess. Running the authorized checks with the necessary execution permission passed. A pricing navigation source assertion initially rejected the added tracking attributes; it was corrected to retain the same href/visibility checks while permitting attributes.
- The first crawler expected an HTTP 307 for `/platform/`. Production inspection verified its actual Next streamed redirect inside HTTP 200 HTML, plus noindex and private API 401. The checker now recognizes that behavior. Authentication was not modified.
- Initial screenshot response-body access failed. A separate read-only GET captured the public demo successfully; no private page was substituted.
- A sandboxed local preview could not bind its port (`EPERM`). The permitted preview then ran on loopback only, with a public-plan fixture and all other fixture routes returning 401.
- Two final-copy builds ended with SIGKILL. [Interrupted log](evidence/build-interrupted.log) and [retry log](evidence/build-sigkill-retry.log) are retained. The lower-heap final build passed. One concurrent final typecheck was killed; a separate lower-heap retry passed. No definitive host/OOM diagnosis is asserted.

## Remaining validation and measurement limits

- Remote Node 20 CI, backend tests and authenticated role-by-role app flows were not run for this public frontend change. Existing CI app/billing/auth checks remain present. No backend or authorization code changed.
- The owner-supplied Search Console totals were not independently authenticated. Index coverage, selected canonicals, query/page cannibalization, search volumes and actual conversion rates require account exports.
- No field Core Web Vitals dataset was available. Validate after an approved release using Search Console/CrUX where sample sizes permit.
- Event instrumentation is ready, but no analytics collector/provider was activated. Actual trial completion, booked demos, email delivery and payment outcomes are outside this test.
- Basic SoftwareApplication markup still lacks Google's genuine offer/review inputs for rich-result eligibility. No rating, customer count, review or outcome was invented. Case studies require evidence and publication permission.

The release, Search Console verification and rollback checklist is in [deployment-and-verification.md](deployment-and-verification.md).
