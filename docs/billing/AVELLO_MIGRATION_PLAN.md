# Migration and validation plan

No production database migration or billing activation has been performed.

1. Rehearse migrations 0003 and 0004 on an isolated Neon branch with representative existing subscribers.
2. Compare workspace IDs, subscription IDs, provider IDs, periods, quotas and trial dates before and after.
3. Provision authorized platform roles through a reviewed administrator operation. Configure explicit internal-test policies; defaults deny access.
4. Verify personal signup, country setup, workspace switching, expired-paid fallback, quota isolation and authorized business access.
5. Complete store sandbox purchase/restore/refund tests on physical devices and verify Stripe lifecycle events.
6. Obtain deployment approval before applying migrations and deploying coordinated clients/backend.

Rollback: retain additive tables and workspace records. Roll back application code with a reviewed compatible policy strategy. Do not delete customer subscriptions or audit history. If automatic personal creation must be disabled, remove its signup trigger through a reviewed rollback migration while preserving created workspaces.

Current evidence: local PGlite tests pass for automatic personal-workspace creation and module gates. Real store transactions, provider catalog parity, scheduled reconciliation and live cross-device acceptance remain NOT TESTED or BLOCKED by configuration.
