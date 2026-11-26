# Entitlements and module release control

Status: **evaluation logic, database loader, session service and staged schema implemented and tested (mocked / in-process Postgres). Not wired into any API route and not applied to a hosted database.** Nothing in the running app calls it yet, so current production behaviour is unchanged. See `AVELLO_USAGE_METERING.md` for the reservation model.

## Module release stages (`release/modules.mjs`)
Stages: DISABLED, DEVELOPMENT, INTERNAL_TESTING, BETA, RELEASE_CANDIDATE, PRODUCTION, SUSPENDED, per module. All four modules start DISABLED.
- Forward moves are one step at a time. BETA and above need at least one platform and a minimum client version for each. Platforms without a version floor are never offered.
- PRODUCTION requires all 10 certification gates `pass` (or `not_applicable` with a written justification), a recorded approver, and a rollout above 0. A pass needs an evidence reference.
- Moving backwards (rollback) needs no approval. A kill switch and SUSPENDED deny immediately, whatever the stage or the user's plan.
- `evaluateModule()` re-checks gates and approval at request time, so a direct edit of the stored row cannot activate a module.
- Rollout uses a stable per-user hash bucket. Testers listed on the module are always included at RC/PRODUCTION and are the only non-internal users at INTERNAL_TESTING and BETA.
- Version floor and platform are enforced on the server. The client-reported version is not authenticated; it is a compatibility check, not a security control.

## Entitlement check (`entitlements/evaluate.mjs`)
`evaluateEntitlement()` runs every check and returns all denials (access is the intersection): identity; security hold; workspace authorization (personal owner, or an active organization member whose role includes `interpret`); subscription (must belong to **this** workspace, plan audience must match workspace type, status in active/trialing/grace, no billing hold, period not ended); plan entitlement; module stage; language-direction activation; provider availability; remaining allowance (used + reserved, this workspace only; missing data fails closed); concurrency. On success it returns the workspace to charge and the remaining seconds.
- Plan entitlements beyond minutes are **not invented**: `defaultPlanEntitlements` grants only Module 1, one concurrent session, no premium voice, no recording, because that is all the catalog promises. Any owner-approved table must be supplied by the caller.
- `publicMessage()` maps denials to user-safe text; internal codes are for server logs.

## Not done
- No API route calls `startSession`/`heartbeatSession`/`finishSession` yet. A verdict alone is not a reservation: `startSession` performs the check and the atomic reservation together.
- Subscription verification must be refreshed within 24 h (same rule as `isEntitled`); `verification_stale` denies otherwise.
- No administrator UI or audit-record writer for approvals (schema exists in `supabase/pending/avello_module_release.sql`: config, snapshot history for rollback, append-only approvals).
- Business plan entitlements beyond Module 1, concurrency limits per plan, and participant limits are undefined until approved.
- Schema checked on in-process Postgres only.
