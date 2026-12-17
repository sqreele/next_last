# Manual signup conversion label — 17 December 2026

Superseded by the [Demo page view only release](DEMO_VIEW_TRACKING.md). All earlier website conversion events and labels are retired; the details below are historical.

Production uses the owner's new manual conversion action **สมัครใช้บริการ (1)**:

```env
GOOGLE_ADS_ID=AW-875711646
GOOGLE_ADS_SIGNUP_LABEL=bDdHCI_Jmc4dEJ6ZyaED
GOOGLE_ADS_DEMO_LABEL=
GOOGLE_ADS_LEAD_LABEL=
GOOGLE_ADS_PURCHASE_LABEL=
```

`APP_ENV=production` and `GOOGLE_ANALYTICS_ID=G-7G6742V1NE` are unchanged. Only `GOOGLE_ADS_SIGNUP_LABEL` changed from `plzHCITsrMgdEJ6ZyaED`. The previously inspected label `9KAICNiLzMcdEJ6ZyaED` belongs to a Google-configured page-view rule for `/auth/register`; it was not applied to production.

## Trigger and privacy

The provided snippet's `gtag_report_conversion` click handler is not installed. The existing utility calls `gtag('event', 'conversion', ...)` with `send_to: 'AW-875711646/bDdHCI_Jmc4dEJ6ZyaED'` and an opaque receipt transaction ID only after an authenticated browser claims a backend-confirmed new-account receipt and the user explicitly permits Ads. Login, account linking, opening the registration page, and button clicks do not trigger this application event. Analytics and Ads consent remain independent; personalization remains denied. Other Ads labels remain empty and disabled.

Existing backend claims and local deduplication markers were retained; old receipts were not reset or replayed. No users, receipts, payments, or Google conversions were created for verification. The Google account itself was not changed. Account-side URL conversion rules and which action is Primary still require the account owner's review; selecting the new manual action for optimization is separate from configuring its website destination.

## Deployment and rollback

This was a runtime-only change. `getTrackingConfig()` reads the server environment dynamically, so no frontend rebuild or application-image replacement was necessary. The frontend remains `staymaint-frontend:property-billing-db5f00d3`, source revision `db5f00d37cf445f4aa8891c9a322eed0c4f85aa7`. Only the frontend container was recreated. All seven services are healthy, and every other service retained its container ID, image, and environment. No migration ran.

The active private environment-preserving override is `/tmp/staymaint-signup-manual-20261217/release-compose.private.json`. It preserves every current frontend runtime setting and the existing image. Future deployments must retain the new signup label and the other effective runtime settings. Private overrides and full inspection records must stay outside Git.

Applied command:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-signup-manual-20261217/release-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```

The corresponding `rollback-compose.private.json` in that private directory restores the previous signup label with the same image. Use it only when rollback is authorized. Reverting documentation or fixtures does not revert the live runtime label.

## Verification and modified files

- Fourteen focused consent/tracking unit tests passed, including the exact new destination, missing-label gates, privacy, and duplicate prevention.
- Exact-image preview and live isolated browser checks passed in English and Thai. Google and receipt API calls were stubbed; each confirmed fixture generated one signup conversion locally after Ads consent, with the new label. Analytics-only consent generated no Ads conversion, and withdrawal kept Analytics independent.
- The live homepage exposes the new label and no longer exposes the old label. Public health/demo return 200, and anonymous users API requests retain 401.
- Runtime verification confirms that the signup label is the only changed frontend environment key, all service images are unchanged, and backend/infrastructure containers are unchanged.
- The temporary preview container was removed after verification.

Run focused tests from `frontend/Lastnext`:

```sh
node --test tests/ads-consent.test.mjs tests/google-tracking.test.mjs
```

The existing `npm run test:ads-consent-browser` fixture now uses the new label. No production application source, dependency, or build configuration changed; an additional production build and application lint were not needed for the runtime label update.

Modified fixture files are `scripts/ads-consent-preview.mjs`, `tests/ads-consent.test.mjs`, and `tests/ads-consent-browser.cjs`, relative to the frontend directory. Deployment/tracking documentation and [sanitized evidence](releases/signup-manual-label-20261217-verification.json) record the release. Logs and private runtime records are under `/tmp/staymaint-signup-manual-20261217/`.

For account verification, select **สมัครใช้บริการ (1)** in Google Ads troubleshooting. Match label `bDdHCI_Jmc4dEJ6ZyaED`, accept Ads consent, and inspect the event from a legitimate backend-confirmed new account in Tag Assistant. The local tests do not establish Google Ads account receipt, reporting, or campaign eligibility.
