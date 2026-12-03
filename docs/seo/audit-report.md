# StayMaint production SEO audit and implementation

Audit date: December 3, 2026. Production baseline: `14808e2a` at `https://staymaint.com`. Implementation branch: `feature/production-seo-2026-12`.

StayMaint's audited public URLs are technically crawlable. The strongest verified technical problem is a forced vendor bundle that makes public pages load dashboard export libraries. The growth work is to clarify keyword ownership, improve product evidence and connect useful educational content to the existing commercial URLs. These changes are implemented in an isolated worktree and have not been deployed.

Subsequent release: see [production-release.md](production-release.md) for the owner-authorized deployment and live verification. The findings below retain their original audit-time context.

## 1. Search Console baseline and interpretation

The owner supplied the following summary for September 19–December 1, 2026. This audit did not access the Search Console account or a raw query/page export.

| Metric | Baseline |
|---|---:|
| Clicks | 5 |
| Impressions | 929 |
| CTR | 0.54% |
| Average position | 77.98 |
| Homepage impressions | 762 |
| Homepage share of impressions | 82.02% |
| November impressions | 456 |

The homepage dominates exposure. Average position near 78 suggests limited visibility, but an aggregate average does not establish the rank of any particular keyword. Five clicks are too small a sample for confident conversion or title-test conclusions. The November total alone does not prove month-on-month growth. No search volume, keyword difficulty, index coverage, penalty or conversion rate has been invented.

Evidence: [baseline JSON](evidence/gsc-baseline.json), [production HTTP/HTML audit](evidence/production-audit.json), and [initial public metadata and redirect probes](evidence/production-before.jsonl).

## 2. Repository and production inventory

- Frontend: Next.js 15.5.29 App Router, React 18 and TypeScript; local fonts, Next Image, public metadata routes and a PWA service worker.
- Backend: Django REST Framework with PostgreSQL and Redis. Work orders, property-scoped reports, PM procedures/schedules, equipment records and inventory are verified in the repository. No backend changes are included.
- Hosting: Docker Compose and Nginx, with Cloudflare in front of production. The repository contains canonical-domain redirects and variable-based proxy targets. Environment values and secrets were not copied into the feature branch.
- Reviewed production configuration: frontend Dockerfile, Compose service boundaries, Nginx virtual hosts, Next configuration, public route policy, robots/sitemap generation, metadata layouts, public forms, public demo provenance and CI. Auth, tenant, billing and customer-data implementations were inspected only as needed to establish boundaries and feature claims.
- Existing public SEO inventory: homepage, Contact, Pricing, eight English commercial landing pages and five Thai landing pages: 16 URLs.
- Implementation inventory: the same 16 URLs plus two Knowledge Hub indexes, three English guides and one Thai guide: 22 URLs. No existing public URL is removed or renamed.
- Private and utility routes are excluded from the sitemap. The public demo uses an isolated sample database; demo and guest-report pages are not commercial search landing pages.

The full public URL ownership inventory is in [url-keyword-map.csv](url-keyword-map.csv).

## 3. Verified technical findings

| Area | Production finding | Implementation and verification |
|---|---|---|
| HTTP status | All 16 sitemap URLs return 200. | The rendered-HTML crawler checks all 22 preview URLs. |
| Domain redirects | HTTP, WWW and the retired hotelcarepro.com origin redirect to canonical StayMaint; missing trailing slash redirects to the existing slash URL. | Redirect configuration is unchanged. |
| Missing pages | Unknown public URLs and missing public assets return real 404 responses with noindex. | Closed guide routes are added to the existing public-route inventory; unknown guide slugs remain 404. |
| Robots | Public pages are crawlable. Dashboard/API/platform exclusions and the sitemap declaration are present. Cloudflare adds managed crawler rules. | Robots/auth behavior is preserved. Cloudflare account settings are outside this branch. |
| Sitemap | 16 canonical public URLs; no tenant dashboards or private reports. | 22 public URLs with reciprocal language alternatives where translations exist. Download files and private routes are excluded. |
| Rendered HTML | Production HTML contains the public headings and content; it is not just a client loading shell. | Preview HTML checks titles, descriptions, canonical, one H1, language, schema JSON and image alt attributes for every public URL. |
| Canonical | Self-canonical URLs are present. Root URLs with and without the final slash are equivalent and are not reported as duplicate-homepage errors. | Canonical comparisons normalize root/trailing-slash representation; query parameters are not included in canonical targets. |
| International SEO | Five English/Thai commercial pairs have reciprocal, self-inclusive hreflang. Thai HTML uses `lang=th`. | Existing pairs are retained; two Knowledge Hub/PM-guide pairs are added, including sitemap alternatives. English-only guides are not falsely advertised as translated. |
| Titles and H1 | No duplicate title or extra/missing H1 was found in the 16-page inventory. Homepage positioning was broad. | Requested homepage title and H1 are implemented; priority landing pages receive distinct wording. |
| Internal discovery | Existing commercial pages are reachable from the homepage; no orphan page was found within the audited graph. | All 22 URLs are reachable from the homepage through the hub, contextual links and related resources. |
| Public/private boundary | Anonymous Jobs Report redirects to login; jobs and platform-summary APIs return 401. Platform HTML is noindex and contains a Next streamed redirect to login. | Authentication and backend permissions are unchanged; the crawler recognizes the existing streamed redirect instead of mistaking its HTTP 200 for successful access. |
| Mobile layout | Tested public pages render at a 390px viewport without horizontal overflow or browser page errors. | Product images have fixed intrinsic dimensions and responsive sizes. See browser evidence. |
| Structured data | Home has Organization, WebSite and basic SoftwareApplication data. Commercial pages rely on FAQPage. JSON parses. | Organization logo, WebPage/Article and visible BreadcrumbList markup are implemented. FAQ content remains visible; obsolete FAQ rich-result markup is replaced. |
| Analytics | No active GA/GTM/Vercel analytics initialization or conversion collector was found in the reviewed public app. The analytics dependency alone is not tracking. | Opt-in, PII-free conversion events are instrumented. No external collector is installed or activated. |

### Duplicate content and cannibalization

The source landing pages have distinct titles, descriptions and core topic copy, while sharing their navigation and layout. Shared template elements are not by themselves proof of duplicate content. Existing broad maintenance/engineering/CMMS pages can compete for similar queries; this is a **risk**, not a confirmed Search Console finding. Confirmation requires the same-query page export over time and Google's selected canonicals.

The implementation assigns one primary owner per query intent, keeps `hotel maintenance management system` as a secondary homepage topic, and separates commercial PM/work-order pages from educational PM-plan/workflow guides. It does not create another generic maintenance-software landing page. Exact keyword repetition is not used as a substitute for useful content.

### Performance evidence and Core Web Vitals limits

The production vendor bundle is about 2,974 KiB decoded and about 897 KiB when independently gzip-compressed. It contains ExcelJS, jsPDF and html2canvas markers even on public pages. The source cause is the manual all-route `vendor` and `common` split in `next.config.mjs`.

After returning to Next.js route-level splitting, the successful final branch build reported:

| Next build estimate | Production baseline | SEO branch |
|---|---:|---:|
| Homepage First Load JS | about 1.07 MB | about 186 kB |
| Commercial landing First Load JS | about 1.03 MB | about 113 kB |
| Shared First Load JS | about 1.03 MB | about 102 kB |

A same-session browser comparison observed approximately 3.63 million decoded JavaScript bytes on the production homepage versus 0.72 million on the preview homepage, roughly an 80% reduction. These are **decoded JavaScript bytes**, not measured wire-transfer savings. Resource Timing returned no trustworthy transfer-byte values in this environment; those values are stored as null, not zero.

Browser LCP/CLS observations are unthrottled laboratory samples. They do not establish real-user 75th-percentile Core Web Vitals, an INP result, a Lighthouse score or a ranking improvement. The provided Search Console summary does not contain CWV data. Obtain Search Console/CrUX or PageSpeed Insights field data after an approved release. Google defines good thresholds as LCP within 2.5 seconds, INP below 200 ms and CLS below 0.1; the relevant field distribution still needs verification.

See [browser evidence](evidence/browser-after.json), [mobile preview](evidence/preview-home-mobile.png), and [final build log](evidence/build.log).

## 4. Prioritized issue list

| Priority | ID | Issue | Status |
|---|---|---|---|
| P0 | SEO-00 | Public crawl/index block or anonymous disclosure of private records | No such issue confirmed by the scoped checks. This is not a full penetration test or an index-coverage certification. |
| P1 | SEO-01 | Public pages download a global export-library vendor bundle | Fixed in branch with route-level splitting; build/browser size evidence recorded. |
| P1 | SEO-02 | Homepage query ownership and related commercial intents are insufficiently distinct | Focused homepage title/H1 and per-URL mapping implemented. Query-level cannibalization remains unverified. |
| P1 | SEO-03 | Some copy claims portfolio visibility, work-order due timestamps or pass/fail checklist semantics that are not supported by the inspected implementation | Copy corrected to property-scoped views, created/updated/completed timestamps and completion status/notes. Unverified fixed trial-duration and credit-card promises removed from the homepage. |
| P1 | SEO-04 | No meaningful public conversion instrumentation or operational collector | Consent-gated events and contact/demo flows implemented; collector selection and activation remain open. |
| P1 | SEO-05 | Index coverage and actual mobile CWV distribution unknown | Search Console verification checklist provided; needs account data and post-release field observations. |
| P2 | SEO-06 | Educational content and downloadable resources lack a dedicated architecture | Knowledge Hub, four guides and three editable CSV templates implemented without duplicating existing commercial landing URLs. |
| P2 | SEO-07 | International content discovery can be strengthened | Existing Thai URLs preserved; translated hub and PM guide, reciprocal alternatives and contextual links implemented. |
| P2 | SEO-08 | FAQPage markup is not a current Google FAQ rich-result opportunity | Replaced with page/article and breadcrumb data; visible FAQ content retained. |
| P2 | SEO-09 | Basic SoftwareApplication markup lacks the price and genuine review/rating required for Google's software-app rich result | Open. No reviews, ratings or offer prices have been fabricated. Schema.org-valid basic entity data is not a claim of Google rich-result eligibility. |
| P2 | SEO-10 | Customer case studies need evidence and publication permission | Open. Only labelled public-demo walkthroughs are used. No customer records were read for content generation. |

## 5. URL to keyword and intent mapping

Primary assignments are editorial hypotheses based on product fit and the owner's priority terms, not measured search volumes. Existing URLs take precedence over new commercial routes.

| URL | Primary keyword | Search intent |
|---|---|---|
| `/` | hotel maintenance management software | Commercial investigation: complete product and buyer overview |
| `/hotel-maintenance-software/` | hotel maintenance software | Commercial investigation: daily work orders and PM workflow |
| `/hotel-engineering-management/` | hotel engineering software | Commercial investigation: engineering team coordination and shift handover |
| `/preventive-maintenance-hotel/` | hotel preventive maintenance software | Commercial investigation: recurring procedures and maintenance schedules |
| `/hotel-work-order-system/` | hotel work order software | Commercial investigation: issue capture through completion evidence |
| `/hotel-cmms/` | hotel CMMS software | Commercial investigation: connected maintenance records and system fit |
| `/hotel-asset-management/` | hotel asset management software | Commercial investigation: equipment identity and service history |
| `/hotel-maintenance-checklist/` | hotel maintenance checklist | Hybrid informational/commercial: example structure and editable checklist |
| `/hotel-engineering-report/` | hotel engineering report software | Commercial investigation: property reporting workflow |
| `/pricing/` | StayMaint pricing | Transactional: compare actual public plans |
| `/contact/` | contact StayMaint | Transactional: request information or a demonstration |
| `/th/ระบบบริหารงานซ่อมบำรุงโรงแรม/` | ระบบบริหารงานซ่อมบำรุงโรงแรม | Commercial investigation: Thai hotel engineering teams |
| `/th/ระบบแจ้งซ่อมโรงแรม/` | ระบบแจ้งซ่อมโรงแรม | Commercial investigation: Thai work-order workflow |
| `/th/ระบบบำรุงรักษาเชิงป้องกันโรงแรม/` | ระบบ PM โรงแรม | Commercial investigation: Thai PM scheduling |
| `/th/ระบบจัดการเครื่องจักรโรงแรม/` | ระบบจัดการเครื่องจักรโรงแรม | Commercial investigation: Thai asset records |
| `/th/รายงานงานช่างโรงแรม/` | รายงานงานช่างโรงแรม | Commercial investigation: Thai reporting workflow |
| `/knowledge/` | hotel engineering guides | Informational hub: guide and template discovery |
| `/knowledge/hotel-preventive-maintenance-plan/` | hotel preventive maintenance plan | Informational: build and review a maintenance plan |
| `/knowledge/hotel-work-order-workflow/` | hotel maintenance work order workflow | Informational: define work-order ownership and next actions |
| `/knowledge/hotel-maintenance-kpis/` | hotel maintenance KPIs | Informational: define comparable cohorts and formulas |
| `/th/knowledge/` | คู่มืองานช่างโรงแรม | Informational hub for Thai hotel engineering teams |
| `/th/knowledge/วางแผนบำรุงรักษาโรงแรม/` | แผนบำรุงรักษาโรงแรม | Informational: Thai PM plan and responsible workflow |

The CSV also records secondary queries and ownership rules. Review page/query overlap in Search Console before consolidating or redirecting any existing URL.

## 6. Before and after metadata

| URL | Before title | After title |
|---|---|---|
| `/` | StayMaint \| Smart Hotel Maintenance and Engineering Management Software | Hotel Maintenance Management Software \| StayMaint |
| `/contact/` | Contact \| StayMaint | Contact \| StayMaint |
| `/pricing/` | Pricing \| Hotel Maintenance Plans \| StayMaint | Pricing \| Hotel Maintenance Plans \| StayMaint |
| `/hotel-maintenance-software/` | Hotel Maintenance Software for Engineering Teams \| StayMaint | Hotel Maintenance Software for Engineering Teams \| StayMaint |
| `/hotel-engineering-management/` | Hotel Engineering Management Software \| StayMaint | Hotel Engineering Software for Hotel Teams \| StayMaint |
| `/preventive-maintenance-hotel/` | Preventive Maintenance Software for Hotels \| StayMaint | Hotel Preventive Maintenance Software \| StayMaint |
| `/hotel-work-order-system/` | Hotel Work Order System for Maintenance Teams \| StayMaint | Hotel Work Order Software for Maintenance Teams \| StayMaint |
| `/hotel-cmms/` | Hotel CMMS Software \| StayMaint | Hotel CMMS Software \| StayMaint |
| `/hotel-asset-management/` | Hotel Asset Management Software \| StayMaint | Hotel Asset Management Software \| StayMaint |
| `/hotel-maintenance-checklist/` | Hotel Maintenance Checklist Software \| StayMaint | Hotel Maintenance Checklist and Inspection Workflow \| StayMaint |
| `/hotel-engineering-report/` | Hotel Engineering Report and Dashboard Software \| StayMaint | Hotel Engineering Report and Dashboard Software \| StayMaint |

Homepage H1 changes from **Smart Hotel Maintenance and Engineering Management Software** to **Hotel Maintenance Management Software for Engineering Teams**. The homepage title is exactly **Hotel Maintenance Management Software | StayMaint**.

[metadata-comparison.csv](metadata-comparison.csv) contains the before/after title, H1, description, canonical and language for all 22 implementation URLs, including the six new educational routes. Existing Thai URL identities remain unchanged.

## 7. Content, evidence and conversion changes

- Three English guides explain a PM plan, a work-order handover and maintenance KPI definitions. A Thai PM-plan guide supports Thai hotel engineering teams. The hub links educational intent to the existing commercial landing pages.
- Checklist, handover-log and KPI-definition CSVs contain example placeholders, not production records. The existing checklist URL now offers its template directly. Templates have noindex headers and remain outside the sitemap.
- Product screenshots are actual public-demo captures. Source URLs, capture times and read-only capture restrictions are recorded in `public/screenshots/provenance.json`. Captions explicitly distinguish sample data from customer outcomes. No generated mock screenshot is presented as a real product screen.
- The demo request CTA opens `/contact/?intent=demo` and pre-fills the existing form's product category and subject. It never submits automatically. The public Contact API and backend are unchanged.
- Event names distinguish intent from outcomes: `demo_request_click`, `trial_signup_click`, `pricing_click`, `walkthrough_open`, `template_download`, `contact_submit_success`. A signup click is not a completed trial; a demo click is not a booked meeting. Contact success means the existing API returned 201 and the honeypot was empty.
- Events contain only `event`, public `page_path` and `placement`. No email, form contents, user/tenant identifiers, full URL, query string, fingerprint or analytics cookie is added. Consent is off by default; DNT and Global Privacy Control override consent. The browser test uses a local mocked 201 and sends no email.
- Consumers may subscribe to `staymaint:conversion`; an existing `dataLayer` receives the same allowed payload after consent. No third-party script or new collection endpoint is installed. Selecting a provider, configuring retention and validating actual collection are explicit rollout tasks, not completed analytics measurement.

## 8. Implemented fixes and review boundaries

The complete file inventory is in [changed-files.txt](changed-files.txt). It covers public homepage/landing/contact/pricing presentation, public route manifests and sitemap metadata, the knowledge content, schemas, screenshots/templates, conversion helpers, testing scripts, CI and this report.

No backend, middleware authentication gate, auth route, tenant-isolation rule, billing implementation, dashboard feature or customer-data file is changed in this worktree. The public route inventory gains only explicit educational paths; unknown paths remain closed. Existing quantitative plan rules and user grants are untouched.

## 9. Test and build results

See [validation.md](validation.md) for the final commands, results and failed-attempt history. The evidence directory holds full logs, production/preview crawl output, a public-only Pricing fixture and browser results.

The preview uses an isolated read-only fixture for public commercial plans. All other fixture backend routes return 401, and interactive browser tests mock the Contact response locally. A successful preview is not a test of a real payment, signup completion, customer account or email delivery.

The final production build, 22-page rendered crawl and mobile/conversion browser checks passed. Two earlier final-copy build attempts ended with SIGKILL; the interruption and retry logs are retained. The successful retry used a lower Node heap. A concurrent typecheck was also killed and passed when repeated separately with a lower heap. No OOM cause is inferred without diagnostics. See the validation document for commands and limits.

## 10. Search Console verification and next actions

Use [deployment and verification recommendations](deployment-and-verification.md) after code review and explicit production release approval. It contains the index/canonical/hreflang checklist, conversion activation gates and rollback procedure.

The [90-day content roadmap](90-day-roadmap.md) prioritizes existing URL improvements, genuinely useful templates, Thai localization and evidence-led case studies. No direct production deployment, sitemap submission, Search Console change or customer-data mutation was performed in this SEO task.

## Reference guidance

- [Google canonical guidance](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls).
- [Localized versions and hreflang](https://developers.google.com/search/docs/specialty/international/localized-versions).
- [Core Web Vitals and Google Search](https://developers.google.com/search/docs/appearance/core-web-vitals).
- [Software application structured data requirements](https://developers.google.com/search/docs/appearance/structured-data/software-app): price plus a genuine review/rating are required for that Google rich-result type; none is invented here.
- [Google documentation updates](https://developers.google.com/search/updates): FAQ rich results were deprecated starting May 7, 2026. Visible FAQ answers can still help people; markup is not a promised search enhancement.
