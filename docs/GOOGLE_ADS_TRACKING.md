# StayMaint Google Ads tracking implementation

Superseded by the [Demo page view only release](DEMO_VIEW_TRACKING.md). All earlier website conversion events and labels are retired; the details below are historical.

Current signup destination: `AW-875711646/bDdHCI_Jmc4dEJ6ZyaED` for **สมัครใช้บริการ (1)**. See the [17 December runtime release](GOOGLE_ADS_SIGNUP_LABEL_RELEASE.md). Older release records below retain their historical labels.

GA4 is active after explicit analytics consent. The owner approved a separate, optional Google Ads measurement choice on 10 December 2026. The new frontend implementation permits signup Ads conversions only after that independent choice; existing analytics grants do not grant Ads consent. See [Ads consent release](GOOGLE_ADS_CONSENT_RELEASE.md) for rollout status. Historical release records below describe earlier deployments. The current manual signup destination is `AW-875711646/bDdHCI_Jmc4dEJ6ZyaED`. Public registration uses Auth0, while Django only links pre-provisioned accounts. A successful login or identity link does not establish a new registration. The owner confirmed that signup means successful creation of a new StayMaint account in the backend. A `User.post_save` hook records a receipt only after the creating database transaction commits. Auth0 linking, login, and existing-account updates do not create receipts. Explicit Ads consent remains required before sending an Ads conversion.

The owner approved production deployment on 9 December 2026. Application commit `396d39c7` was pushed to `origin/feature/google-ads-tracking` and initially deployed with tracking disabled. GA4 was subsequently enabled through frontend runtime configuration after consent tests passed; backend receipt recording is now enabled for the confirmed new-account source, while Ads delivery remains blocked by denied Ads consent. See the production release record below. Existing unrelated edits in the original working tree are preserved. The release branch is based on the deployed SEO revision `9bc3c547`, retaining its public pages and metadata.

## Architecture and consent audit

The frontend uses Next.js 15 App Router and a shared `app/layout.tsx`. Django REST Framework handles account access, contact email delivery, demo data, and Stripe webhooks. Auth0 authentication uses a server session in Redis and an opaque browser cookie.

The original checkout contained no active GA4, GTM, gtag.js, or consent UI. The deployed SEO revision additionally contains `PublicAnalytics`, whose existing buttons persist an analytics preference in `staymaint-public-analytics`, respect DNT/GPC, and emit local marketing events without loading a collector. The release preserves this UI and connects its analytics preference to Consent Mode. Ads storage and Ads user data remain denied unless a separate explicit Ads consent choice is supplied. `@vercel/analytics` is installed but has no active component import. Hosting-injected tags and external Google account settings still require Tag Assistant inspection before activation.

The new global component returns no UI. It installs Consent Mode v2 defaults with `analytics_storage`, `ad_storage`, `ad_user_data`, and `ad_personalization` denied. It uses basic consent behavior: Google scripts are not loaded until a configured destination has the necessary consent. Ads measurement requires both ad storage and ad user data consent; personalization stays disabled. Analytics requires analytics storage consent.

The existing public analytics preference is restored after hydration and propagated on same-tab choices and cross-tab storage changes. DNT and GPC override grants. For a separately approved Ads consent provider, dispatch this event after an explicit user choice and whenever that choice changes:

```javascript
window.dispatchEvent(new CustomEvent('staymaint:consent', {
  detail: {
    analytics_storage: 'granted', // Use the user's actual choice for every field.
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'denied',
  },
}));
```

Send `denied` for rejected or withdrawn categories. There is no implicit acceptance and no new banner. The existing public preference grants analytics only; Ads conversions remain inactive without explicit Ads consent. Previous backend receipts can be claimed within 24 hours when consent is later granted; demo access can be tracked when consent arrives while the successfully loaded demo remains open. Failed contact submissions and submissions made without eligible consent are not queued.

Google receives only fixed event names, a fixed sanitized page location and title, opaque conversion receipt IDs, and the Stripe invoice ID, amount, and currency for purchases. The utility does not forward form fields, email, names, Auth0 identifiers, hotel names, operational records, query strings, page titles, or referrer URLs. Automatic page views, enhanced conversions, Google signals, URL passthrough, and advertising personalization are disabled in this integration. If GA4 is configured, disable Enhanced Measurement and automatic user-provided data collection in the Google property as well; external account settings cannot be controlled by these source changes.

Consent implementation follows [Google's Consent Mode guide](https://developers.google.com/tag-platform/security/guides/consent).

## Environment variables

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | Controls each component independently: frontend `production` permits consented browser tags; backend `production` permits backend receipt creation and claims. Current frontend and backend values are both `production`; actual Ads delivery still requires explicit Ads consent. Use `disabled`, `development`, or `staging` outside production. |
| `GOOGLE_ADS_ID` | Supplied Ads destination: `AW-875711646`. IDs are validated as `AW-` followed by digits. |
| `GOOGLE_ADS_SIGNUP_LABEL` | Current manual signup label: `bDdHCI_Jmc4dEJ6ZyaED`. |
| `GOOGLE_ADS_DEMO_LABEL` | Leave blank until the demo conversion label is provided. |
| `GOOGLE_ADS_LEAD_LABEL` | Leave blank until the lead conversion label is provided. |
| `GOOGLE_ADS_PURCHASE_LABEL` | Leave blank until the purchase conversion label is provided. |
| `GOOGLE_ANALYTICS_ID` | Optional GA4 measurement ID, formatted `G-…`. Analytics-only events use the supplied destination `G-7G6742V1NE`, recorded in the root `.env` and frontend environment example. |

The frontend also requires `NODE_ENV=production`, HTTPS, and the exact hostname `staymaint.com` or `www.staymaint.com`. A production Next.js build alone does not activate staging tracking.

Variables are read at runtime on the server. A small allowlisted configuration object is passed to the client through Next.js server component props. No new `NEXT_PUBLIC_*` variables or secrets are exposed, and no build arguments are required. Docker Compose explicitly forwards these frontend variables; the backend receives `APP_ENV` through its existing root `.env` configuration.

## Event triggers

| Event | Trigger | Google Ads status |
| --- | --- | --- |
| `demo_view` | Global route observer sees exactly `/demo` or `/demo/`. | Always analytics only. |
| `demo_start` | `DemoProvider.refresh` successfully reads `/api/demo/`. | Requires its own demo label. |
| `sign_up` | A new StayMaint `User` row is created and its enclosing transaction commits; the app signal records one receipt for that user. | Uses the supplied signup label only after explicit Ads consent. Auth0 login and identity linking never create this receipt. |
| `generate_lead` | Backend accepts the contact email and returns an opaque receipt; client handles HTTP 201 with that receipt. | Requires its own lead label. Honeypot and duplicate responses contain no conversion receipt. |
| `purchase` | Signature-verified Stripe `invoice.paid` webhook completes billing validation and records a live, paid, positive-value, non-offline invoice bound to a local tenant. | Requires its own purchase label. Test-mode payments are excluded. |

Stripe billing is currently restricted to test keys in Django settings and billing services. This restriction is preserved. Live purchase conversions remain inactive until a separately approved live billing implementation exists. USD and THB use authoritative minor-unit totals divided by 100; unsupported currencies fail closed. Trials, zero-value invoices, checkout redirects, and success query parameters never create purchase receipts.

Signup and purchase receipts are claimed by the authenticated browser through a same-origin Next.js proxy. Purchases require billing access to the receipt's tenant. The global component checks on route entry and consent updates; billing routes also check every 15 seconds for delayed payment webhooks. An eligible billing user must return to the app within the 24-hour receipt window for a browser conversion to be sent. Renewal invoices also qualify as purchases if they meet the same verification rules.

Each Ads conversion is sent as:

```javascript
gtag('event', 'conversion', {
  send_to: conversionId + '/' + conversionLabel,
  transaction_id: opaqueReceiptOrStripeInvoiceId,
  // Verified purchases also include value and currency.
});
```

Missing or invalid labels disable the respective Ads conversion without disabling eligible GA4 events. The utility loads one Google script and reuses a discovered gtag.js or GTM loader. The supplied `gtm.js?id=G-7G6742V1NE` snippet is supported by [Google's current unified tag documentation](https://developers.google.com/tag-platform/gtagjs); the prepared integration uses the compatible gtag.js loader and does not add the raw snippet separately, preserving consent defaults and duplicate prevention.

## Duplicate prevention and delivery limits

Backend signup and purchase receipts have unique source keys. Database row locks atomically claim analytics and Ads delivery independently, preventing duplicate claims across tabs, users, retries, navigation, and page refreshes. Persistent browser markers provide an additional guard for every event. Contact retries are suppressed by the existing backend duplicate check and do not receive a second receipt. Demo view and demo start are recorded once per browser storage lifetime, including repeated navigation and React rerenders.

Delivery is intentionally at most once. Claims and browser markers are written before enqueueing a Google event. A blocked script, lost HTTP response after a claim, or a receipt-recording failure can lose a conversion; no delivery guarantee or automatic retry is claimed. Disabled browser storage fails closed. Clearing browser storage can allow a new demo event; signup and purchase database claims still prevent replay. Keep receipt source rows for deduplication rather than deleting them to retry conversions. Analytics failures do not interrupt registration, contact handling, demo access, or billing.

## Modified files

Frontend paths are relative to `frontend/Lastnext/`:

- `app/layout.tsx`: mounts the global observer with runtime configuration.
- `app/components/analytics/GoogleTracking.tsx`: consent bridge, route observer, and backend receipt collection.
- `app/components/marketing/PublicAnalytics.tsx`: propagates the existing preference choice without changing its UI.
- `app/lib/analytics/config.ts`: server-only runtime configuration.
- `app/lib/analytics/tracking.mjs`: reusable Google tag, consent, event, privacy, and deduplication utility.
- `app/lib/analytics/tracking.d.mts`: utility types.
- `app/api/analytics/events/route.ts`: authenticated same-origin receipt proxy and configuration gates.
- `app/demo/DemoProvider.tsx`: demo access success hook.
- `app/contact/ContactPageClient.tsx`: accepted lead hook.
- `env.example`: configuration template.
- `tests/google-tracking.test.mjs`: tracking behavior tests.

Backend paths are relative to `backend/myLubd/src/myappLubd/`:

- `conversion_tracking/models.py`: durable conversion receipts in an independent Django app.
- `analytics.py`: verified receipt creation, tenant authorization, and atomic claims.
- `conversion_tracking/apps.py`, `conversion_tracking/__init__.py`, and `conversion_tracking/migrations/__init__.py`: app and signal registration.
- `conversion_tracking/signals.py`: creates signup receipts after a new account transaction commits; skips fixtures, demo, and non-production environments.
- `conversion_tracking/migrations/0001_initial.py`: creates the receipt table without depending on unrelated billing changes.
- `../myLubd/settings.py`: adds the isolated app to installed apps.
- `urls.py`: authenticated receipt endpoint.
- `view_modules/authentication.py`: the earlier legacy-only hook was removed in favor of the account creation signal, preventing premature or duplicate recording.
- `billing/stripe_service.py`: records verified payments after webhook processing.
- `contact.py`: opaque receipt only after accepted email delivery.
- `tests_analytics.py`: consent channel claims, authorization, receipt expiry, stage gates, and payment verification tests.
- `tests_contact.py`: checks the successful response receipt.

Repository files: the local root `.env` records the supplied GA4 destination without enabling `APP_ENV`; `docker-compose.yml` forwards runtime configuration, and `docs/GOOGLE_ADS_TRACKING.md` provides this handoff. Some touched files already contained unrelated edits; preserve and review those separately. The separate `conversion_tracking` migration depends only on committed core migration 0109, so unrelated billing migration 0110 is not included in this release.

## Verification

From `frontend/Lastnext/`:

```sh
npm test
npm run lint
npm run typecheck
STAYMAINT_LOW_MEMORY_BUILD=1 npm run build
```

Focused tracking checks:

```sh
node --test tests/google-tracking.test.mjs tests/contact-page.test.mjs tests/contact-route.test.mjs tests/public-demo.test.mjs tests/public-seo.test.mjs
```

From an isolated backend test environment containing the edited source:

```sh
python manage.py test myappLubd.tests_analytics myappLubd.tests_contact myappLubd.tests_auth0_identity myappLubd.tests_auth_hardening myappLubd.tests_stripe_billing
```

Use a separate test database. Ensure Django's test mode is enabled if invoking `call_command` directly. The running backend container may use a different checkout; running tests against that checkout does not validate these edits.

Results:

- All 433 frontend tests passed in the production-based isolated release; the initial sandbox date/time failure was caused by `spawnSync EPERM`.
- All 104 selected backend tests passed against an isolated copy of the edited source and a separate PostgreSQL test database. The test database was destroyed afterward.
- The five focused frontend test files passed. Tracking tests were rerun successfully after the final utility change.
- Lint passed with 182 existing warnings and no errors. TypeScript checking passed. `git diff --check` passed.
- Production build passed on the isolated production-based release with `STAYMAINT_LOW_MEMORY_BUILD=1` and a 768 MB Node heap. Earlier attempts on the older checkout failed from memory pressure; the deployed SEO revision preserves its improved route splitting.

## Activation steps after deployment

1. The Ads ID, signup label, and registration definition are confirmed. Use only receipts for a newly created backend StayMaint account after commit; login and identity linking remain excluded.
2. The existing public analytics preference is connected and verified for GA4. Connect explicit Ads consent before enabling Ads conversions. Leave all Ads labels empty until supplied.
3. The independent tracking migration and production release are already deployed; unrelated workspace changes were excluded. Review any further code changes and rerun the relevant checks before another release.
4. Retain the existing database backup and rollback images while validating activation.
5. Frontend `APP_ENV=production` is already configured for GA4. The backend registration source is now confirmed and its receipt gate is `production`. Supply the real Ads ID and signup label only after Ads consent is connected. Recreate the relevant containers with the updated deployment environment; a plain restart does not reload a Compose `.env` change. These runtime values do not need a new client build. The private release override contains the effective configuration and must be updated alongside the host environment.
6. Use Google Tag Assistant on the canonical production domain. Verify one loader, four denied consent defaults before configuration, no Google requests before consent, and correct updates on acceptance and withdrawal. Use the consent provider's real controls rather than granting consent through the browser console for other users.
7. Complete one controlled backend-confirmed registration. Verify one signup event and one Ads conversion addressed to the supplied signup label, with no user data. Refresh, navigate, retry collection, and use a second tab to verify no duplicate claim. Existing-user logins, rejected registration, unprovisioned Auth0 accounts, and registration-page views must produce no signup conversion.
8. Confirm demo visits create only analytics `demo_view` and successful demo access creates `demo_start`; only accepted contact email responses create leads. Keep their Ads labels blank until each label is separately provided.
9. Keep purchase conversions inactive while billing remains test-only. After a separately approved live billing release and purchase label, verify a controlled paid invoice has its Stripe transaction ID, exact value, and currency and that retrying the webhook does not duplicate the receipt.

Set `APP_ENV=disabled` and recreate the relevant services with that environment to disable this integration. Revoke consent to stop subsequent browser events. Preserve receipt rows for deduplication and leave existing application flows intact.


## Production release on 9 December 2026

The deployment is complete and healthy. GA4 destination `G-7G6742V1NE` now loads after explicit analytics consent. The supplied Ads ID and signup label are configured and backend receipt tracking is enabled; demo, lead, and purchase Ads labels remain empty. Ads delivery remains inactive without explicit Ads consent. The registration source is confirmed as backend account creation. Ads delivery still requires explicit Ads consent.

- Application commit: `396d39c7`, on `feature/google-ads-tracking`, based on deployed SEO revision `9bc3c547`.
- Frontend image: `staymaint-frontend:tracking-396d39c7` (`sha256:17546bf391e1756e1e45304b5d1a1d53d791f704b0ebcb24ef8ca92696732e95`).
- Backend image: `staymaint-backend:tracking-396d39c7` (`sha256:a5a4d73c9393a1e0104800af57f8204d3652620039c25800db5472ce106d0342`).
- Migration `conversion_tracking.0001_initial` was applied after a compressed database backup; Django system checks passed afterward.
- All 433 frontend tests and 104 selected backend tests passed. Lint, TypeScript, migration consistency checks, and the production build passed.
- The exact image passed a 22-page public/SEO crawl and a four-route browser smoke test before the switch. The initial disabled-mode production checks also passed with no page errors or Google tracking requests, including after allowing the existing analytics preference. The later GA4 activation verification is recorded below.
- All original frontend/backend environment values were preserved apart from tracking configuration. Database, Redis, Nginx, and demo container IDs remained unchanged. The temporary preview was removed.
- The production disk had only about 2.7 GB free before preparation. Removing unused Docker build cache reclaimed 2.643 GB while retaining containers, images, rollback images, and database volumes.

[Sanitized deployment verification](tracking/deployment-verification.json) contains the results. Full local build/audit artifacts, a database backup, and private release/rollback Compose overrides are retained in `/tmp/staymaint-tracking-artifacts/`; these private files must stay outside Git.

This rollout preserves the live backend baseline by layering only the tracking app and reviewed hooks over its previous image. Existing billing changes in that baseline are not included in the tracking source commit. Preserve this baseline image or first reconcile that existing production billing source before rebuilding the backend entirely from the tracking branch.

The later [workspace reconciliation](WORKSPACE_RECONCILIATION.md) commits that billing source alongside migration 0110 and merges the released tracking source into the main branch. The reconciled main source therefore closes this baseline gap for a future full backend build; the deployment description above remains the historical image-overlay record.

Rollback images are `staymaint-frontend:rollback-before-tracking-396d39c7` and `staymaint-backend:rollback-before-tracking-396d39c7`. The private rollback override preserves the previous runtime environment. To roll back application images under the same Compose project:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-tracking-artifacts/rollback-compose.private.json \
  up -d --no-deps --no-build --wait backend frontend
```

The receipt migration is additive and can remain applied during application rollback. Do not restore the full database merely to roll back these application images.


## GA4 activation and tag detection

The initial Google installer warning was caused by frontend `APP_ENV=disabled`, which blocked all Google loaders. The frontend was recreated with `APP_ENV=production` and `GOOGLE_ANALYTICS_ID=G-7G6742V1NE`; the application image did not change and no rebuild or database operation was needed. Backend tracking remains disabled, and all Google Ads IDs and labels remain blank.

A preview using the production hostname context, with Google network calls stubbed, verified no loader before consent, exactly one correct loader after consent, consent revocation, GPC overriding a stored grant, and no Ads conversion. The subsequent isolated production browser session verified zero Google requests before consent, a real HTTP 200 response for the GA4 loader after consent, one loader, a queued `demo_view` event, and no Ads conversion or page error. This verifies browser tag loading, not Google Analytics reporting or account ownership.

Evidence: [consent preview](tracking/ga4-consent-preview.json) and [production GA4 verification](tracking/ga4-live-verification.json).

For Google Tag Assistant, open `https://staymaint.com/`, choose **Allow conversion measurement** in the existing analytics preference controls, then inspect the connected tag `G-7G6742V1NE`. Visit `/demo/` to test its analytics event. With basic consent behavior, a fresh scanner or browser that has not granted consent will not load the tag; this is expected. Do not bypass consent to make an automatic scanner detect the loader. See [Google's consent debugging guidance](https://developers.google.com/tag-platform/security/guides/consent-debugging).

The private `ga4-disabled-rollback-compose.private.json` override retains the prior disabled frontend environment. Recreate only the frontend with that override to disable GA4 again while retaining the deployed image. The temporary GA4 preview container was removed after verification.


## Confirmed signup conversion

The owner supplied conversion `AW-875711646/plzHCITsrMgdEJ6ZyaED` and confirmed that signup means a newly created StayMaint account in the backend. The signup receipt hook now runs from the new-account signal after database commit, covering normal admin/API creation without changing authentication or account creation behavior. An existing-user save or login does not count. Rolled-back creation, fixture loads, demo mode, and non-production creation do not count. Unique receipt source keys and atomic channel claims remain the duplicate protection.

A receipt belongs to the newly created user, not the administrator who created it. The conversion is delivered when that user authenticates and grants the relevant consent within the existing 24-hour receipt window. Creating the account does not immediately send a request to Google. The backend regression run passed 55 tests, including the commit, rollback, existing-user, and demo/staging cases. An offline gtag spy confirmed the exact supplied `send_to`, one conversion per receipt, and no demo, lead, or purchase Ads conversion with their labels empty. No synthetic conversion was sent to Google.

The existing analytics preference does not grant Ads consent. A separate consent choice or CMP connection is still needed; no Ads permission is inferred from analytics consent. The owner subsequently approved a separate Ads preference; see the 10 December consent release for its implementation and verification.


## Signup backend release on 9 December 2026

Application commit `d9ac02a3` was pushed and deployed as backend image `staymaint-backend:signup-d9ac02a3` (`sha256:d1e2d2cfca034375f2380e23654a86e46a89a79c2dbce77d5ab8978601739610`). The frontend continues to use its existing image with runtime `GOOGLE_ADS_ID=AW-875711646` and `GOOGLE_ADS_SIGNUP_LABEL=plzHCITsrMgdEJ6ZyaED`; no frontend rebuild or schema migration was needed. Both services became healthy after the update.

Backend `APP_ENV=production` enables receipt recording for newly committed StayMaint accounts. Read-only production checks confirmed the new-account receiver and tracking app are registered, and the user model is unchanged. No production user was created to test tracking. The exact image passed Django checks and reported no planned migration operations before deployment.

A browser check with Google network calls stubbed confirmed that analytics-only consent still configures GA4 without configuring AW or emitting any Ads conversion, even with the supplied ID and signup label present. [Signup consent verification](tracking/signup-config-consent-verification.json). Actual Ads delivery remains blocked until a separate explicit Ads consent mechanism is selected. Demo, lead, and purchase Ads conversions remain disabled by their empty labels.

The private `before-backend-signup-compose.private.json` override retains the previous backend image and receipt gate for rollback; `before-signup-config-compose.private.json` additionally retains the prior frontend configuration without the supplied Ads destination.
