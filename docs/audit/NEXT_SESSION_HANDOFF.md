# Next-session handoff

- Phase: 0 (baseline) complete. Branch `audit/avello-production-remediation`, base `0b8ac00`.
- Done: inventory, baseline tests (45/45 mocked), audit tracker, blockers.
- Not done: everything in Phases 1–10.
- Failed tests: none. Not run: mobile typecheck/lint, live/sandbox/device/browser tests.
- Missing: credentials and decisions in `PRODUCTION_BLOCKERS.md`.
- Next commands: `cd avellotranslator && git checkout audit/avello-production-remediation && npm ci && npm test`; then `npm --prefix apps/mobile ci && npm run typecheck`.
- Done since: CI workflow, gateway (`gateway/`), language registry (`registry/`, `supabase/pending/avello_language_registry.sql`), docs for both. 65/65 tests.
- Done since (latest+1): api/sessions.mjs (flagged off), api/admin.mjs, api/cron-sweep.mjs + scripts/sweep-sessions.mjs, billing/cost.mjs, entitlements/notifications.mjs, SQL (usage_sweep_expired/cost ledger/notifications/reconcile/module_admin_apply), vercel.json routes+cron, docs/AVELLO_API_CONTRACTS.md. 113/113 tests. Remaining credential/approval-gated: apply 4 staged SQL files to an isolated hosted DB branch (approval); build a real provider adapter so resolveProviders>0; notification delivery provider; a dashboard UI; deploy + verify Vercel Cron.
- Done since (latest): `entitlements/loader.mjs`, `entitlements/sessions.mjs`, `supabase/pending/avello_session_usage.sql`, `docs/AVELLO_USAGE_METERING.md`; 99/99 tests. Next: (1) wire start/heartbeat/finish into a route behind a default-off flag, reusing `createBillingHandler`'s auth; (2) background sweeper + cost ledger + usage notifications; (3) admin API for stages/gates with audit records; (4) owner decisions in AVELLO_USAGE_METERING.md; (5) check CI on GitHub; (6) apply the four staged SQL files to an isolated hosted DB branch ONLY with approval.
- Done earlier: `release/modules.mjs`, `entitlements/evaluate.mjs`, `supabase/pending/avello_module_release.sql`, `docs/AVELLO_ENTITLEMENTS.md`; 84/84 tests.
- Next credential-free (updated): (1) DB loader + atomic usage reservation/heartbeat wrapping `evaluateEntitlement` using the existing billing RPCs; (2) wire the check + gateway + registry into session start behind a default-off flag; (3) admin API for stage/gate/kill-switch with audit records; (4) mobile audit advisories; (5) verify CI on GitHub.
- (Earlier list, partly done) Next credential-free: (1) module release-stage config + min-client-version, enforced server-side, additive schema + tests; (2) wire gateway + registry into session start behind a flag; (3) entitlement intersection function (plan ∩ module ∩ language ∩ usage); (4) resolve mobile audit advisories compatibly; (5) check the CI run on GitHub.
- (Superseded list follows) Highest-priority next work (no credentials needed): (1) add `.github/workflows/ci.yml`; (2) design `packages/gateway` adapter contract + language registry schema (additive migration, tested on an isolated DB branch); (3) module release-stage config with server enforcement; (4) re-run mobile `npm audit`.
- Rule: do not apply migrations to hosted DBs or change live billing without explicit approval.
