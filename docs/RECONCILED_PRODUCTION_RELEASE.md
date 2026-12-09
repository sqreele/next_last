# Reconciled production release on 9 December 2026

Source revision `7763764e` is deployed to the StayMaint frontend, backend, and isolated demo backend. All three services are healthy. The release includes separate Property billing, equipment grouping/admin actions, demo maintenance snapshots, and the previously released SEO and consent-gated tracking implementation.

## Images and configuration

| Service | Image | Image ID |
| --- | --- | --- |
| Frontend | `staymaint-frontend:reconciled-7763764e` | `sha256:9c9f4003ff692ea9569fc438101c6c9b9d3db3740e76ba065d961c2181f58ef2` |
| Backend and demo backend | `staymaint-backend:reconciled-7763764e` | `sha256:49d4945492c366bff734fc4ef385e28b323ae1e20aa5860c6fd6078cc151799a` |

All existing environment values were retained for each service, including the demo database isolation, authentication settings, billing flags, and Google configuration. Production/demo database, Redis, and Nginx container IDs remained unchanged. Ads consent behavior is unchanged: the existing analytics preference permits GA4, while Ads conversions require separate explicit Ads consent. Empty demo, lead, and purchase labels continue to disable their Ads conversions.

The backend image contains the complete committed application source, replacing the previous application packages inside the new image. It reuses the current runtime dependency layer after verifying both Python requirements manifests against production. The frontend dependency manifest also matches production; its application was rebuilt with the current allowlisted public build configuration and packaged with the committed public assets. Runtime secrets were not supplied to the frontend build.

## Database and startup

Fresh compressed production and demo database backups were stored privately before rollout. Production had no pending migrations. The demo database received these reviewed additive migrations before its backend was replaced:

- `myappLubd.0108_pm_recurrence_source_job`
- `myappLubd.0109_pm_recurrence_source_pm`
- `conversion_tracking.0001_initial`
- `myappLubd.0110_individual_property_billing`

Both deployed backends pass Django system checks and report no pending migration operations. The demo retains its normal startup seed/reset behavior and separate database/media volume. No billing setup command, payment, refund, or production test-user creation was performed.

## Verification

- The reconciled source passed 435 frontend tests, 333 selected backend regressions, migration consistency checks, ESLint with zero errors and 182 existing warnings, and TypeScript validation.
- Isolated billing browser fixtures passed in English and Thai at 320, 390, and 1280 pixels, including separate Property invoice actions and charge-preview consent.
- The production-configured frontend build passed. Initial attempts were killed by host memory pressure; a temporary private 1 GB swap file allowed the 768 MB heap build to finish. Swap was turned off and the file removed after image creation.
- The exact image passed a 22-page public/SEO audit on a loopback preview. The production audit then passed the same 22 pages with no issues.
- Consent checks verified no loader before consent, GA4 after analytics consent, revocation/GPC behavior, and no AW configuration or Ads conversion under analytics-only consent. Google requests were stubbed during these checks; no synthetic Ads conversion was sent.
- Live frontend health and demo API checks returned 200, including populated machines/jobs and maintenance fields. Anonymous `/api/v1/health/` and `/api/v1/users/` requests returned the expected 401 from the unchanged authenticated BFF. Internal backend container health checks passed.
- Private environment comparisons passed and infrastructure containers were not recreated. The temporary loopback preview was removed.

[Sanitized verification](releases/reconciled-7763764e-verification.json) contains the deployment evidence. Full logs, private Compose overrides, database backups, and build artifacts are retained at `/tmp/staymaint-deploy-7763764e/`; private records must stay outside Git.

## Release administration and rollback

The active release was applied under the existing `next_last` Compose project with its private runtime override:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-deploy-7763764e/release-compose.private.json \
  up -d --no-deps --no-build --wait backend demo-backend frontend
```

Rollback images are retained as:

- `staymaint-frontend:rollback-before-reconciled-7763764e`
- `staymaint-backend:rollback-before-reconciled-7763764e`
- `staymaint-demo-backend:rollback-before-reconciled-7763764e`

The private rollback override retains the preceding images and their original environments:

```sh
docker compose -p next_last \
  -f /root/next_last/docker-compose.yml \
  -f /tmp/staymaint-deploy-7763764e/rollback-compose.private.json \
  up -d --no-deps --no-build --wait backend demo-backend frontend
```

The additive demo migrations can remain applied during application-image rollback. A full production database restore is not required for an image rollback.
