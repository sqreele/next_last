# Demo page views only

For the subsequent account-connected audit and SDK/Tag Assistant fix, now deployed as application commit `06b20e0c`, see [Demo View conversion audit](DEMO_VIEW_CONVERSION_AUDIT.md). The account-connection and goal-creation statements below describe the earlier deployment, not the latest account state.

The owner requested retiring all earlier conversions and keeping only visits to `https://staymaint.com/demo/`. This supersedes the signup, successful demo access, lead, and purchase tracking releases. Application commit `a3f64816` is deployed and healthy. Google Ads account-side action cleanup and Demo View goal creation remain pending an account connection.

## Website behavior

- The browser has one eligible event and one eligible route: a visit to `/demo` or `/demo/` on the HTTPS canonical production host. Home, signup, contact, billing, dashboard, and Demo subpages do not initialize Google tracking.
- Analytics consent sends `demo_view` to `G-7G6742V1NE`. Separate Ads consent sends `page_view` to `AW-875711646` for a Google Ads URL-based Demo goal.
- No explicit `gtag('event', 'conversion', ...)` or conversion label is used. Signup, lead, purchase, and `demo_start` exports/callers are removed. The global component no longer requests backend receipts or polls billing pages. The retired browser receipt endpoint always returns an empty list without contacting the backend, including for cached clients. Local marketing notifications are not forwarded to Google's data layer.
- The only event fields are destination ID, constant `https://staymaint.com/demo/`, constant `StayMaint Demo`, and an empty referrer. Form values, query strings, identities, payment values and hotel operational data are excluded.
- Consent defaults remain denied; Ads and Analytics are independent. DNT/GPC and blocked storage fail closed. Personalization is always denied. Leaving Demo updates the application's Google consent to denied.
- A shared local storage marker suppresses repeated events per destination for 30 minutes across refresh, navigation, and tabs; a later visit can count again. Consent withdrawal stops subsequent events.
- The existing consent controls are available at the bottom of the Demo content and follow its Thai/English selection. No authentication, contact submission, Demo data workflow, billing behavior, or SEO rule is changed.

The backend receipt table and historical records remain intact. They are no longer consumed by the website tracker. No migration or receipt reset is needed, and this release does not claim to delete historical Google Ads reporting data.

## Runtime configuration

Keep `APP_ENV=production`, `GOOGLE_ANALYTICS_ID=G-7G6742V1NE`, and `GOOGLE_ADS_ID=AW-875711646`. Clear all four legacy variables:

```env
GOOGLE_ADS_SIGNUP_LABEL=
GOOGLE_ADS_DEMO_LABEL=
GOOGLE_ADS_LEAD_LABEL=
GOOGLE_ADS_PURCHASE_LABEL=
```

The server exposes only the production gate and the two public IDs. Labels are no longer read or exposed. Nonproduction settings and noncanonical/insecure hosts cannot send tracking events.

## Google Ads account work

Website cleanup does not delete conversion actions in the Google Ads account. No account connection is confirmed, so no account-side removal or new goal creation has been performed. A Google Ads connection was suggested to allow review and preparation of those changes. If the owner manages the account directly:

1. Review and remove (archive) the retired signup/demo-start/lead/purchase conversion actions from Goals → Conversions → Summary → View all conversion actions. Keep the shared Google tag and its Analytics/Ads destinations.
2. Create a website conversion named **Demo View**, category **Page view** (or the equivalent page-view category), using **Automatically without code**.
3. Choose a page-load trigger with URL exactly `https://staymaint.com/demo/`. Select this action for campaigns that should optimize for the new goal.
4. Start troubleshooting for that action at `https://staymaint.com/demo/`, grant Ads consent on Demo, and inspect its `page_view`. Account-side diagnostics and attribution still require Google's confirmation.

The application is prepared for that URL goal and needs no new signup or purchase label. A page view will only become an Ads conversion when the corresponding account-side URL action exists and Google's conversion/attribution conditions are met. The diagnostic tests do not establish ad serving or account receipt.

URL-based setup follows [Google's website conversion guide](https://support.google.com/google-ads/answer/16560108?hl=en). Removing an action archives it rather than erasing its history; see [Google's removal instructions](https://support.google.com/google-ads/answer/10918269?hl=en).

## Validation and release

Run `npm test`, `npm run lint`, `npm run test:ads-consent-browser`, and the production build from `frontend/Lastnext`. The isolated browser fixture blocks Google and asserts no receipt API calls. The real-loader check `node scripts/check-google-loader.cjs` now visits Demo, loads actual Google JavaScript, returns empty receipt responses, and aborts all external measurement requests. It never creates an account or sends a synthetic conversion.

Before rollout, preview the exact image on loopback with all four labels empty, verify Demo consent and the absence of Google tracking on public non-Demo routes, and run the public SEO audit. Preserve the complete current frontend runtime environment except for clearing the retired labels. Retain the preceding image and private override for rollback. Recreate only the frontend with the new image and verify backend/infrastructure IDs and environments are unchanged.

Modified frontend areas: tracking utility/types/config, global consent observer, removed contact and demo-start callers, Demo consent controls, local marketing data-layer bridge, fixtures and focused tests. Historical tracking documents remain as release records and link to this replacement.

## Production result on 17 December 2026

Source commits `8b1b7565` and `a3f64816` were pushed to `origin/room-property-canonicalization-live`. The active frontend image is `staymaint-frontend:demo-view-a3f64816` (`sha256:8182ca41988184b91415e4463f757a5bfbb81efff9003ffd69403073f0066bf7`). All four legacy label environment values are empty; every other frontend environment value is unchanged. Backend, demo backend, both databases, Redis and Nginx retain their original containers, images and complete environments. All seven services are healthy.

The final source passed 446 frontend tests and eight isolated browser cases. Lint passed with zero errors and 182 pre-existing warnings; the subsequently retired endpoint also passed focused lint. The first build identified the endpoint's obsolete `config.labels` reference; that endpoint was retired, and the final production build passed including TypeScript validation. No backend migration ran.

Exact-image preview and live browser checks confirmed only `demo_view` and Ads `page_view` on Demo, no explicit conversion event or receipt claim, no Google initialization on Home/Contact/Register despite saved grants, sanitized fields, reload deduplication and withdrawal. The retired receipt endpoint returns `{ "events": [] }` even when legacy signup/purchase channels are requested. Both 22-page public/SEO audits passed with no issues. Real Google JavaScript loaded with HTTP 200 on Demo after Ads-only consent while Analytics remained unconfigured. Measurement requests were blocked during diagnostics. No production user, payment or synthetic Google conversion was created or sent. Temporary swap and the preview container were removed.

[Sanitized verification](releases/demo-view-a3f64816-verification.json) contains the release evidence. Private artifacts and full logs remain outside Git at `/tmp/staymaint-demo-view-20261217/`. The active runtime-preserving override is `release-compose.private.json` there. The rollback tag is `staymaint-frontend:rollback-before-demo-view-a3f64816`; the corresponding private rollback override preserves the preceding signup label and application image.

Applied rollout command:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-demo-view-20261217/release-compose.private.json \
  up -d --no-deps --no-build --wait --wait-timeout 120 frontend
```

To roll back when authorized, use `rollback-compose.private.json` in the same directory with the same frontend-only command. Account-side Google Ads goals were not changed by the application rollout and cannot be restored or removed through a website image rollback.
