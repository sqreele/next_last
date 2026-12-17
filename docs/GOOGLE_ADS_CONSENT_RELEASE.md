# Independent Google Ads consent

Superseded by the [Demo page view only release](DEMO_VIEW_TRACKING.md). All earlier website conversion events and labels are retired; the details below are historical.

Current signup label changed to `bDdHCI_Jmc4dEJ6ZyaED` on 17 December 2026; see the [manual signup runtime release](GOOGLE_ADS_SIGNUP_LABEL_RELEASE.md). Label values in the earlier release records below are historical.

The owner approved the separate Ads controls on 10 December 2026. The initial consent release used commit `50eb60e4`; the current frontend includes the loader correction `1fff50a8`, deployed and healthy on 14 December 2026 at `https://staymaint.com`. Existing analytics consent does not grant Ads consent. Google Ads measurement defaults off, has separate allow/off buttons in English and Thai, and follows DNT/GPC. Granting Ads permits ad storage and ad user data for measurement; ad personalization remains denied. No form contents, identities, or hotel operational data are included.

## Modified files

- `app/components/marketing/PublicAnalytics.tsx`: independent Ads choice inside the existing public preference controls.
- `app/components/analytics/GoogleTracking.tsx`: restores both choices and synchronizes tabs.
- `app/lib/analytics/consent.mjs` and `.d.mts`: shared fail-closed preferences and Consent Mode mapping.
- `tests/ads-consent.test.mjs`: preference and exact signup destination regressions.
- `tests/ads-consent-browser.cjs`, `scripts/ads-consent-preview.mjs`, and `package.json`: isolated browser fixtures and test command.

Frontend paths are relative to `frontend/Lastnext/`. Tracking documentation is also updated.

## Configuration and triggers

Runtime configuration remains unchanged: `APP_ENV=production`, `GOOGLE_ANALYTICS_ID=G-7G6742V1NE`, `GOOGLE_ADS_ID=AW-875711646`, and `GOOGLE_ADS_SIGNUP_LABEL=plzHCITsrMgdEJ6ZyaED`. `GOOGLE_ADS_DEMO_LABEL`, `GOOGLE_ADS_LEAD_LABEL`, and `GOOGLE_ADS_PURCHASE_LABEL` remain empty, disabling their Ads conversions. Server configuration exposes only public tracking IDs, labels, and the production gate through the root layout. Development, staging, and noncanonical hosts cannot send real conversions.

The signup source remains the committed creation of a new backend StayMaint account. Login, Auth0 linking, and frontend success pages are insufficient. The authenticated browser claims its receipt within 24 hours after explicit consent. Backend per-channel claims, browser receipt markers, and the Ads transaction ID prevent replay. The exact Ads destination is `AW-875711646/plzHCITsrMgdEJ6ZyaED`.

Other prepared events retain their existing success checks: `/demo/` view is analytics only, demo start follows successful access, lead follows accepted contact submission, and purchase requires a verified Stripe invoice with transaction ID, value, and currency. Their Ads labels remain disabled.

## Verification and rollout procedure

Run `npm test`, `npm run lint`, `npm run test:ads-consent-browser`, and a production-configured `npm run build` from the frontend directory. Browser fixtures replace Google and receipt API requests; they do not create production users or send synthetic Google conversions. They cover English/Thai, mobile/desktop, independent choices, duplicate prevention, revocation across tabs, DNT/GPC, and blocked storage.

Rebuild the frontend because its consent UI changed. Package the committed source with the existing runtime dependencies, retain an image rollback tag and the complete private runtime environment, preview the exact image on loopback, and audit public SEO. Recreate only the frontend with the new image using the existing Compose project and a private environment-preserving override. Verify health, public pages, consent, and unchanged backend/infrastructure container IDs. No backend migration or restart is required.

For manual verification, use an isolated browser and Google Tag Assistant. Before consent there should be no Google loader; analytics alone must not grant Ads. Explicit Ads permission can configure AW, while personalized ads remain off. A real newly created user must authenticate and consent before their receipt expires to deliver one signup conversion. Do not create synthetic paid conversions to test account reporting. Google Ads account receipt/reporting and campaign serving status require separate account-side inspection.

Consent mapping follows [Google Consent Mode guidance](https://developers.google.com/tag-platform/security/guides/consent).

## Production result on 10 December 2026

Commit `50eb60e4` was pushed to `origin/room-property-canonicalization-live` and deployed as `staymaint-frontend:ads-consent-50eb60e4` (image `sha256:22ffb5f8eb4b5b86565c365c3b9d66ed60b307ebb794b770dc6e8b4c849db8c6`). All 441 frontend tests passed; lint passed with zero errors and 182 existing warnings. All seven isolated browser cases passed. The production build, including TypeScript validation, passed. Exact-image preview and deployed browser checks passed on the actual English and Thai marketing routes. Both public/SEO audits passed 22 pages without issues.

Every original service environment was preserved. Only the frontend container changed; backend, isolated demo backend, both databases, Redis, and Nginx retained their container IDs and are healthy. Live health/demo endpoints return 200; anonymous authenticated API probes retain the expected 401. No backend migration ran. Temporary build swap and the preview container were removed. No synthetic Google conversion or production test account was created. The browser checks stubbed both Google and receipt API calls; they validate browser behavior rather than Google Ads account reporting.

[Sanitized verification](releases/ads-consent-50eb60e4-verification.json) records these checks. Full build logs, runtime-preserving Compose overrides, and other private artifacts remain outside Git under `/tmp/staymaint-ads-consent-20261210/`. Keep the private files confidential and retain them while this release is active.

The active frontend override is `release-compose.private.json` in that directory. The preceding frontend image is retained as `staymaint-frontend:rollback-before-ads-consent-50eb60e4`. Frontend-only rollback, when authorized, is:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-ads-consent-20261210/rollback-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```

A future rollout must retain the current independent-consent implementation and full runtime configuration. Do not substitute an earlier tracking worktree or apply a bare Compose recreation that loses the active override.

## Loader failure diagnosed on 14 December 2026

An actual Google-script request exposed a gap in the earlier fully stubbed browser tests. Ads-only consent chose the destination ID as the loader: `gtag/js?id=AW-875711646` returned HTTP 404 HTML and Chromium blocked it. The supplied primary loader `gtag/js?id=G-7G6742V1NE` returned HTTP 200 JavaScript. Consent itself was being persisted correctly; the buttons lacked visible feedback.

The frontend correction uses the site's primary Google tag as the single application loader after any eligible consent. Ads-only consent still configures only AW, leaves Analytics consent denied, and does not configure GA4. If no valid primary tag is configured, the destination loader fallback remains available. The Ads buttons now show the current permission and selected state, and a storage failure displays a message.

A separate real-network diagnostic, `node scripts/check-google-loader.cjs`, loads actual Google JavaScript while replacing receipt claims with an empty response and blocking all external measurement requests. `GOOGLE_LOADER_PREVIEW=http://127.0.0.1:3499` targets the loopback image; `GOOGLE_LOADER_REPORT` selects a JSON evidence path. This checks the library actually loads, unlike a noop Google stub. Unit and isolated browser coverage include Ads-only consent without GA4 configuration.

Google still attempts a secondary AW script that fails. Further inspection found the AW destination in the primary Google script's public configuration. With the corrected primary loader, an isolated browser generated the expected `/pagead/conversion/875711646/` request. Every measurement request was aborted in the browser before network dispatch, so no synthetic conversion was delivered to Google. The secondary-script failure alone therefore does not establish a broken Ads destination. Account receipt verification and campaign serving remain separate account-side checks. Preserve the supplied IDs and label; no account configuration was changed. See [Google tag management](https://support.google.com/google-ads/answer/12329709?hl=en).

## Loader correction production result

Frontend commit `1fff50a8` was pushed and deployed as `staymaint-frontend:ads-loader-1fff50a8`, image `sha256:58d9599536b0f2a7fbe47ca361ca85b1e2740b9a251a24cdd4812b6a39639e73`. Tests passed: 445 unit tests, eight isolated browser cases, lint with zero errors and 182 existing warnings, production build including TypeScript, and 22-page preview/live public SEO audits. The unit suite needed execution outside the restricted sandbox because the timezone test spawns child processes; it then passed in full.

Both the exact image and deployed site loaded the real primary Google script with HTTP 200 after Ads-only consent while leaving Analytics unconfigured. Isolated English/Thai signup checks passed with Google and receipt API stubs. The live isolated dispatch check confirmed visible `Google Ads consent: Allowed`, the exact supplied destination, and locally generated Ads requests that were blocked before transmission. This proves local loading and request construction, not Google Ads account receipt or reporting.

All seven services are healthy. Their complete runtime environments are unchanged; only the frontend container was recreated. The backend and isolated demo backend remain at `36358178`, including the existing water-utility change. Database, Redis, Nginx, authentication, billing and demo services were not recreated or migrated. The temporary swap and preview container were removed.

[Sanitized release evidence](releases/ads-loader-1fff50a8-verification.json) records the checks. Private artifacts and environment-preserving overrides are under `/tmp/staymaint-ads-loader-20261214/`. The active override is `release-compose.private.json`; do not apply a bare Compose recreation that drops it. The rollback image `staymaint-frontend:rollback-before-ads-loader-1fff50a8` retains the preceding frontend. Frontend-only rollback, when authorized:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-ads-loader-20261214/rollback-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```
