# API contracts — live sessions, admin control plane, scheduled sweep

Status: **implemented and tested against real SQL (PGlite) with a fake Supabase-auth layer. Not deployed; depends on the staged migrations being applied to a hosted database first (owner approval required). Live sessions are OFF unless `AVELLO_SESSIONS_ENABLED=1`.**

## `POST /api/sessions` (`api/sessions.mjs`) — DEFAULT OFF
Auth: Supabase user token (Bearer or `avello_biz_access` cookie), same as `api/billing.mjs`. Audience is derived server-side (`internal` iff the user id is in `AVELLO_INTERNAL_IDS`, else `public`); the client never asserts it.

| action | body | effect |
|---|---|---|
| `start` | `{account, requestId(uuid), module, pair:[a,b], source, platform, clientVersion, country?, cohort?}` | Runs the full entitlement check and, if allowed, atomically reserves one chunk. Returns `{ok, sessionId, replay, leaseSeconds, maxSeconds, notifications}`. 402 with a safe message if not entitled (no internal codes leaked). |
| `heartbeat` | `{account, sessionId, pair, source, platform, clientVersion, country?}` | Re-checks entitlement (kill switch, suspension, revoked membership, lapsed plan all end the session) and extends the lease/reservation while allowance remains. The client re-sends its context each beat. |
| `finish` | `{account, sessionId, outcome?, providerSeconds?, cost?, planMinutes?}` | Settles once (idempotent); `provider_failed` is not charged. Optional `cost.items` records a cost-ledger row from configured rates. |

Provider eligibility is injected (`resolveProviders`); with no configured adapters it is 0, so `start` denies with a safe "not available" until the gateway has real adapters. No audio passes through this route.

## `POST /api/admin` (`api/admin.mjs`)
Auth: Supabase token AND the user id must be in `AVELLO_ADMIN_IDS` (empty list ⇒ all denied).
Actions: `modules`, `history`, `set-stage`, `set-gate`, `set-kill-switch`, `set-rollout`, `set-targeting` (platforms / minClientVersion / testers / countries), `sweep`, `reconcile`.
Every stage change is validated in code (`release/modules.mjs`) and, on success, recorded as an append-only `module_release_approvals` row; `module_admin_apply` also sets `app.admin_id` so the change-history trigger records the actor. A module cannot reach PRODUCTION until all ten gates pass (with evidence), a platform + version floor are set, an approver is recorded and a rollout > 0 is set.

## `GET /api/cron-sweep` (`api/cron-sweep.mjs`)
Scheduled settlement of lease-lapsed sessions. Auth: `Authorization: Bearer $AVELLO_CRON_SECRET` only (no user token). Registered as a Vercel Cron every 5 minutes in `vercel.json`. Also runnable as `node scripts/sweep-sessions.mjs [maxRows]`.

## New env (see `.env.example`)
`AVELLO_SESSIONS_ENABLED`, `AVELLO_INTERNAL_IDS`, `AVELLO_ADMIN_IDS`, `AVELLO_PROVIDER_RATES` (JSON rate table; no real prices shipped), `AVELLO_CRON_SECRET`.

## Not done / limits
- Not wired to a real translation provider; `resolveProviders` returns 0 until the gateway has adapters.
- Migrations are staged only; applying them to a hosted database needs owner approval.
- Notification *delivery* (push/email) is not implemented — crossings are recorded and returned; a provider is still needed to send them.
- Tests are PGlite + fake-HTTP (single connection). Real concurrency, Supabase RLS under the service role, and Vercel Cron invocation are unverified.
