# Independent Google Ads consent

The owner approved the separate Ads controls on 10 December 2026. Rollout verification is pending. Existing analytics consent does not grant Ads consent. Google Ads measurement defaults off, has separate allow/off buttons in English and Thai, and follows DNT/GPC. Granting Ads permits ad storage and ad user data for measurement; ad personalization remains denied. No form contents, identities, or hotel operational data are included.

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
