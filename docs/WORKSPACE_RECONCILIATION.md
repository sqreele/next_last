# Workspace reconciliation on 9 December 2026

The main workspace's pending billing, equipment grouping, and demo changes are preserved as separate reviewed commits. The integration also includes the deployed SEO and Google tracking source from `feature/google-ads-tracking`, rather than the obsolete tracking draft left in the main workspace.

This reconciliation changes repository source and history only. It does not deploy another production release, apply a production migration, alter billing contracts, enable Ads consent, or send a test conversion.

The owner subsequently authorized deployment of this reconciled source. That completed rollout and its verification are recorded in [the production release report](RECONCILED_PRODUCTION_RELEASE.md).

## Retained work

| Area | Commit | Result |
| --- | --- | --- |
| Mainline history | `ca1fe9cd` | Merges the original main branch history into the production-based integration, permitting a fast-forward of the main workspace without rewriting commits. |
| Separate Property billing | `37985ec7` | Preserves `PropertySubscription`, migration 0110, per-property invoice/payment routing, coverage checks, the test-mode setup command, and billing UI. |
| Equipment grouping | `81dca2c7` | Preserves group filters and details, the scoped Django admin bulk action, confirmation form, audit entries, and authorization tests. |
| Demo snapshots | `ee695b3f` | Preserves completion timestamps, protection against older maintenance dates, seed/reset behavior, and updates to all linked machine snapshots. |

The isolated billing browser harness now uses `/dashboard/settings/billing/`, matching the real private route. Its previous homepage URL was subject to the production SEO rule that fixes the public homepage document language, causing the language-switch assertion to time out even when billing copy changed. Production locale behavior is unchanged. The harness additionally verifies that separate Property payment buttons submit invoice IDs 11 and 12 for their respective properties, with all API and Stripe requests mocked.

## Tracking reconciliation

The retained tracking implementation is the already pushed release through `26287c2b`, including the separate `conversion_tracking` Django app, its initial migration, the backend account-creation signal, consent gates, and supplied Ads signup configuration.

The obsolete `myappLubd/analytics_models.py` and `myappLubd/migrations/0111_conversionreceipt.py` draft files are excluded. Their old model import is absent from `myappLubd/models.py`. Other draft tracking files are replaced by the released versions, preserving later fixes and the existing SEO consent controls.

Migration `myappLubd.0110_individual_property_billing` and `conversion_tracking.0001_initial` coexist under separate app histories. Migration consistency checks and database regressions pass. Committing the previously pending billing source closes the source-history gap documented in the earlier tracking deployment: a future full backend build can include the reviewed billing baseline directly from this reconciled source, rather than relying on the old image overlay to retain those files.

## Local files and recovery

Before reconciliation, all 52 modified or untracked source files were copied to `/tmp/staymaint-workspace-backup-20261209/files/`. That directory also contains `manifest.json` with source hashes and the original HEAD, plus `tracked.patch` for tracked edits. The backup excludes secrets, ignored environment files, and nested worktrees.

Before updating the main workspace, its HEAD, staged state, source-file list, and every backed-up source hash must still match that snapshot. Any unexpected concurrent edit aborts the update. Original untracked source files are retained under the backup's `replaced-original-files/` directory before the validated commits replace them. No broad `git clean` or hard reset is used.

`/.worktrees/` is ignored as a local checkout directory. Its existing SEO worktree and Git registration are retained. The tracking release worktree also remains separate. Environment files, SSL files, dependencies, and build artifacts stay outside commits.

## Validation

- Frontend suite: 435 tests passed.
- Backend: 333 selected regressions passed against an isolated source copy and a separate temporary PostgreSQL test database, which was destroyed afterward. The suites cover individual and Company billing, authorization, entitlements, migrations, equipment admin, demo maintenance, signup tracking, contact, and Auth0 identity behavior.
- `makemigrations --check --dry-run`: no changes detected.
- ESLint: passed with zero errors and 182 existing warnings.
- Production build: passed with TypeScript validation, `STAYMAINT_LOW_MEMORY_BUILD=1`, and a 768 MB Node heap.
- Browser fixtures: English and Thai at 320, 390, and 1280 pixels passed, including charge-preview consent, restricted-role behavior, layout overflow, and distinct Property invoice payment actions.
- `git diff --check`: passed.

Build and test logs are retained locally at `/tmp/staymaint-workspace-reconcile-*.log`; fixture screenshots are in `/tmp/staymaint-workspace-reconcile-browser/`.

After publishing the validated integration and fast-forwarding the main branch, verify a clean `git status` in the main workspace and the tracking release worktree, and zero commits ahead of or behind their respective remote branches. Production deployment remains a separate action from this workspace reconciliation.
