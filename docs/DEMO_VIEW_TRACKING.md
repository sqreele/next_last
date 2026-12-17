# Demo page views only

The owner requested retiring all earlier conversions and keeping only visits to `https://staymaint.com/demo/`. This supersedes the signup, successful demo access, lead, and purchase tracking releases. Rollout is pending image verification.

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

1. Review and remove the retired signup/demo-start/lead/purchase conversion actions from Goals → Conversions → Summary → View all conversion actions. Keep the shared Google tag and its Analytics/Ads destinations.
2. Create a website conversion named **Demo View**, category **Page view** (or the equivalent page-view category), using **Automatically without code**.
3. Choose a page-load trigger with URL exactly `https://staymaint.com/demo/`. Select this action for campaigns that should optimize for the new goal.
4. Start troubleshooting for that action at `https://staymaint.com/demo/`, grant Ads consent on Demo, and inspect its `page_view`. Account-side diagnostics and attribution still require Google's confirmation.

The application is prepared for that URL goal and needs no new signup or purchase label. A page view will only become an Ads conversion when the corresponding account-side URL action exists and Google's conversion/attribution conditions are met. The diagnostic tests do not establish ad serving or account receipt.

URL-based setup follows [Google's website conversion guide](https://support.google.com/google-ads/answer/16560108?hl=en).

## Validation and release

Run `npm test`, `npm run lint`, `npm run test:ads-consent-browser`, and the production build from `frontend/Lastnext`. The isolated browser fixture blocks Google and asserts no receipt API calls. The real-loader check `node scripts/check-google-loader.cjs` now visits Demo, loads actual Google JavaScript, returns empty receipt responses, and aborts all external measurement requests. It never creates an account or sends a synthetic conversion.

Before rollout, preview the exact image on loopback with all four labels empty, verify Demo consent and the absence of Google tracking on public non-Demo routes, and run the public SEO audit. Preserve the complete current frontend runtime environment except for clearing the retired labels. Retain the preceding image and private override for rollback. Recreate only the frontend with the new image and verify backend/infrastructure IDs and environments are unchanged.

Modified frontend areas: tracking utility/types/config, global consent observer, removed contact and demo-start callers, Demo consent controls, local marketing data-layer bridge, fixtures and focused tests. Historical tracking documents remain as release records and link to this replacement.
