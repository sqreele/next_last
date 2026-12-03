# SEO production release — December 3, 2026

The owner explicitly requested “commit and push and deploy” after reviewing the audit package. The SEO application commit `a93b5b8b` was pushed to `origin/feature/production-seo-2026-12` and deployed as a frontend-only image. This release note supersedes the earlier audit snapshot's “not deployed” status.

- Image: `staymaint-frontend:seo-a93b5b8b`.
- Running image ID: `sha256:74713e5ec01124fab22b3e4524c2462bc4b1a8a047e15f15a4a28844145bd3ab`.
- Frontend health: healthy. Existing frontend runtime environment was compared and preserved exactly for every original variable.
- Backend, production/demo database, Redis and Nginx container IDs were unchanged by the rollout. No migration, grants, billing flags or customer-data operation was performed.
- Node 20 Alpine production image build passed. The temporary build Dockerfile used the repository Dockerfile with low-memory build settings (768 MB old space, 8 MB semi-space); runtime configuration was retained. [Build log](evidence/production-image-build.log).
- The exact image passed the 22-page crawl on a loopback-only preview before the live switch. The temporary preview container was removed afterward.
- The live crawl passed all 22 public URLs with no reported issues, including canonical/hreflang/sitemap, real 404s and existing private-route protections. [Live audit](evidence/deployed-production-after.json).
- Live mobile homepage: correct requested H1, no horizontal overflow or browser page errors; 717,550 decoded JavaScript bytes in this lab observation. This is not a field CWV claim. [Browser evidence](evidence/deployed-production-browser.json).
- Public health, demo-contact URL, both authentic screenshots, checklist CSV and social image returned 200. No contact form submission or account mutation was sent during live checks.

## Disk incident resolved before rollout

After building the image and before replacing the frontend, the public Pricing check failed on both the existing live frontend and the preview. PostgreSQL logs reported `No space left on device` while writing its recovery checkpoint. The root filesystem was full. Unused Docker build cache was removed, preserving images, containers and all database volumes. The root filesystem then had approximately 7.6 GB free (90% used). Production and demo databases recovered automatically and became healthy; the repeated image audit passed before deployment continued. No database restart, repair command or data-file deletion was performed. Plan further disk-capacity/cache monitoring before future builds.

## Rollback retained

- Previous image ID: `sha256:e8c18d96b5aba18131e920c750dcad2ada93754f058752597903f765c58aee9d`.
- Rollback tag: `staymaint-frontend:rollback-before-seo-a93b5b8b`.
- Release configuration and a local diagnostic record are retained in `/tmp/staymaint-seo-release-a93b5b8b/`. The configuration includes production environment values and is private, outside Git; never publish it.
- To roll back, use the retained release configuration with a frontend image override pointing to the rollback tag, then `up -d --no-deps --no-build --wait frontend` under the existing `next_last` Compose project. Preserve the production environment and re-run the public/private probes.

Search Console sitemap submission/URL Inspection, field CWV assessment and analytics collector activation remain separate follow-up tasks in the original checklist. No Search Console account change or third-party tracking activation was made.
