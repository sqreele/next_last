# Demo View conversion audit — 17 December 2026

**Release update:** The user subsequently authorized commit, push and frontend-only production deployment. Application commit `06b20e0c` is now deployed and live checks passed. See the release result below; the intervening audit sections record the earlier predeployment state.

This fix is pending deployment. The production frontend remains `staymaint-frontend:demo-view-a3f64816`. No Google Ads account settings, production containers, consent choices, authentication, billing, Demo UI or backend migrations were changed during this audit.

## Findings

The shared Google tag loads `gtag/js?id=G-7G6742V1NE` after consent. This is gtag.js, not a separate GTM container. Ads consent configures `AW-875711646`; Ads-only consent does not configure GA4. Defaults for all four Consent Mode v2 fields are denied. Ads requires both `ad_storage` and `ad_user_data`; personalization stays denied. Analytics consent is separate. DNT, GPC and unavailable browser storage fail closed.

The account's existing **Demo View** action, ID `7948783196`, is enabled, primary, `WEBPAGE_CODELESS`, and counts `ONE_PER_CLICK`. Its downloaded Google rule matches a Demo page view and generates label `6RVYCNyco84dEJ6ZyaED`. A fresh production visit generated requests for this exact label in a real-Google-JavaScript browser diagnostic. Every measurement request was intercepted and aborted before transmission.

Two application issues reproduced the detection failure:

1. The normal 30-minute visit marker suppressed a fresh Tag Assistant diagnostic document after a recent visit, even though the SDK loaded successfully.
2. The marker was consumed before the asynchronous SDK loaded. A blocked/failed load therefore lost the visit, and repeating the consent action could not retry the failed loader.

The primary Google SDK returned HTTP 200. No JavaScript page errors or enforcing CSP header were observed in the baseline scenarios. An auxiliary Google-managed Ads script reported Chromium ORB blocking, but the primary SDK still generated the correct codeless conversion requests. Deliberately blocked measurement requests also appear as failed requests; this is expected in these diagnostics. This audit does not establish Google server receipt, account reporting or ad attribution.

## Fix

Wait for the shared SDK to load before configuring destinations or consuming a visit marker. Recheck the current route and consent when loading completes. Replace only this application's own failed loader on a subsequent consent update; reuse an existing hosting/CMP loader. A Tag Assistant namespace alone is insufficient proof of SDK readiness. Roll back the visit marker if the event command throws.

Recognize the presence of `_dbg` or `gtm_debug` on direct loads and query-only SPA navigation. A diagnostic document can send one fresh eligible view per channel despite a recent normal marker. A window-scoped guard prevents repeated effects/module evaluation from replaying it. Reloading a diagnostic URL creates a new diagnostic document and can generate another view; ordinary navigation/reloads retain the existing 30-minute deduplication. Debugging never overrides consent, privacy controls, production/host checks or storage restrictions. Query values are never forwarded to Google.

Keep a **single codeless conversion path**. The Ads event remains a sanitized `page_view` sent to `AW-875711646`; Google's existing rule emits the Demo conversion. Do not also add the explicit `conversion` snippet or a second URL rule for this action. The account rule has a Demo prefix match, while the application emits only on exact `/demo` or `/demo/`. Browser tests cover leaving Demo and late SDK loading outside that route.

Only constant page location `https://staymaint.com/demo/`, constant title `StayMaint Demo`, empty referrer and destination ID are passed as event fields. No identity, form content, query string, payment value or hotel operational data is added.

## Modified files

All frontend paths below are relative to `frontend/Lastnext/`:

| File | Purpose |
| --- | --- |
| `app/lib/analytics/tracking.mjs` | SDK readiness, consent/route recheck, failed-loader retry, marker rollback and diagnostic deduplication |
| `app/components/analytics/GoogleTracking.tsx` | Observe diagnostic query presence during SPA navigation |
| `tests/google-tracking.test.mjs` | Loader, route, consent, retry, debug, reuse and deduplication regressions |
| `tests/ads-consent.test.mjs` | Model an actually loaded SDK |
| `tests/ads-consent-browser.cjs` | Direct/SPA debug, delayed/failed load and privacy browser regressions |
| `scripts/ads-consent-preview.mjs` | Isolated SPA diagnostic fixture |
| `scripts/check-google-loader.cjs` | Assert the actual codeless conversion label with measurement blocked |

This report and the link in `docs/DEMO_VIEW_TRACKING.md` document the pending release. No dependency or environment files changed.

## Configuration

Keep the existing runtime configuration:

```dotenv
APP_ENV=production
GOOGLE_ADS_ID=AW-875711646
GOOGLE_ANALYTICS_ID=G-7G6742V1NE
GOOGLE_ADS_SIGNUP_LABEL=
GOOGLE_ADS_DEMO_LABEL=
GOOGLE_ADS_LEAD_LABEL=
GOOGLE_ADS_PURCHASE_LABEL=
```

The Demo label `6RVYCNyco84dEJ6ZyaED` belongs to Google's existing codeless action and is asserted by the diagnostic script; it is not an additional application conversion. Retired label variables remain empty. Server configuration exposes only the production flag and the two public destination IDs through the existing allowlisted layout prop. Both `NODE_ENV=production` and `APP_ENV=production`, plus a canonical HTTPS host, are required. Development, staging and other hosts cannot dispatch application measurement.

## Verification and deployment

Final results: **453 frontend tests and 22 focused tests passed; all 14 isolated browser cases passed; lint passed with zero errors and 182 existing warnings; the production build passed including TypeScript validation.** The packaged preview matches all 946 completed production-bundle files byte for byte (cache excluded).

| Real-script scenario | Before | Final preview |
| --- | --- | --- |
| Fresh Demo visit, then SPA exit | Correct label; no requests after exit | Same correct behavior |
| Recent visitor opening Tag Assistant | No view and no conversion-label request | One view; correct Demo label generated |
| Failed primary SDK, then repeat consent | Marker consumed; no retry or conversion | No initial marker; one successful retry/view and correct label |

The permanent real-loader check also passed with actual Google JavaScript, Ads-only consent, Analytics unconfigured, no manual conversion event, and the expected codeless label. No JavaScript page errors occurred. All Google measurement requests were blocked before transmission. See [sanitized evidence](releases/demo-view-loader-audit-verification.json). Full logs and private runtime-preserving artifacts are outside Git at `/tmp/staymaint-demo-audit-20261217/`.

Run sequentially from `frontend/Lastnext`:

```sh
npm test
npm run lint
npm run test:ads-consent-browser
npm run build
```

The real-loader diagnostic is `node scripts/check-google-loader.cjs`. It allows actual Google JavaScript GETs, blocks measurement and non-read website requests, and never creates users or payments. For the exact production-bundle loopback preview, set `GOOGLE_LOADER_PREVIEW=http://127.0.0.1:3499`. Do not interpret the intercepted transport requests as multiple logical conversions: Google may generate several transports for one event timestamp.

Before deployment, commit the reviewed source and rebuild/package the verified production bundle with the existing production build arguments. Preserve the entire active frontend runtime environment and retain its image for rollback. Recreate **only the frontend** using an explicit image override and `--no-deps --no-build --wait`; no backend/database migration is needed. Do not run an unrestricted whole-stack deployment or replace the environment with only the tracking variables above.

This host already has the tested pending image `staymaint-frontend:demo-audit-80e84830eb21`, image ID `sha256:fde2b46ed75c7d57b7469f694389bee167c60d5b205d5909df3df47308cd3b33`. Its suffix is a hash of the two modified application files, not a committed Git revision. The private `preview-compose.private.json` preserves the current complete frontend environment and selects that image. After source review, commit and explicit deployment approval, this frontend-only command can roll it out:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-demo-audit-20261217/preview-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```

This command has **not** been run. To roll back after an authorized rollout, use the prior runtime-preserving `/tmp/staymaint-demo-view-20261217/release-compose.private.json` with the same frontend-only command; it selects `staymaint-frontend:demo-view-a3f64816` and does not change Google Ads account settings. Verify the recorded image/env artifacts still match the active release before any later deployment.

The temporary preview container and audit swap were removed after verification. The production frontend's container identity, image and complete environment were compared with the baseline and are unchanged. The tested image and private deployment artifacts were retained for review.

After approval and rollout, open the Demo action's Tag Assistant troubleshooting flow at `https://staymaint.com/demo/`, retain its `_dbg`/`gtm_debug` diagnostic signal, and grant Ads measurement using the existing Demo consent control. Confirm `AW-875711646` and the exact Demo label. Verify ordinary reload deduplication, withdrawal and no application measurement on Demo subpages. Google Ads reporting/attribution must then be checked in the actual account; local tests intentionally do not send synthetic conversions.

The account-side URL setup is described in [Google's conversion guide](https://support.google.com/google-ads/answer/16560108?hl=en). Tag Assistant's URL debug signal and connection checks are documented in [Google's troubleshooting guide](https://support.google.com/tagmanager/answer/10039345?hl=en). Consent ordering follows [Google's Consent Mode guidance](https://developers.google.com/tag-platform/security/guides/consent).

## Authorized production release

Application commit `06b20e0c` was committed and pushed to `origin/room-property-canonicalization-live`. The tested image was tagged `staymaint-frontend:demo-tracking-06b20e0c`, retaining its verified image ID `sha256:fde2b46ed75c7d57b7469f694389bee167c60d5b205d5909df3df47308cd3b33`. The completed bundle matches the prior tested preview; no application code changed after its 453-test, 14-browser-case, lint and production-build verification.

Only the frontend was recreated. All seven services are healthy. Every service's complete environment has identical key/value pairs; Docker changed the frontend's variable ordering only. Backend, demo backend, both databases, Redis and Nginx retain their original container IDs and images. No backend migration ran and no Google Ads account setting changed.

Applied command:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-demo-audit-20261217/deploy-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```

Postdeployment checks on `https://staymaint.com` passed: English/Thai consent controls, independent Analytics/Ads events, one shared loader, sanitized fields, ordinary reload deduplication, consent withdrawal, and no Google initialization on Home/Contact/Register despite saved consent. The retired receipt endpoint remains empty. Actual Google JavaScript loaded with HTTP 200 after Ads consent and generated the exact Demo label while Analytics remained unconfigured. Fresh navigation, recent-visitor Tag Assistant and failed-loader/retry scenarios each produced one eligible Demo view; failed loading consumed no marker, and SPA exit generated no outside-Demo measurement requests. No JavaScript page errors occurred.

All measurement traffic was intercepted before transmission, so these checks do not verify Google Ads server receipt, attribution or its reporting status. No synthetic Google conversion, production user or payment was created. [Sanitized deployment evidence](releases/demo-tracking-06b20e0c-deployment.json) records the checks.

The runtime-preserving rollback override is `/tmp/staymaint-demo-audit-20261217/rollback-compose.private.json`, selecting the preceding `staymaint-frontend:demo-view-a3f64816` image. When rollback is authorized, use it with the same frontend-only command. Private artifacts remain outside Git; no preview container or temporary swap remains.
