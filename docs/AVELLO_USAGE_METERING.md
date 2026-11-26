# Usage metering for live sessions

Status: **SQL functions, loader and session service implemented; tested on in-process Postgres (PGlite) running the staged migrations as the backend role, and against a fake HTTP layer for the PostgREST store. Not applied to any hosted database; not called by any API route; no live-provider or device evidence.**

## Reservation model (`supabase/pending/avello_session_usage.sql`, `entitlements/sessions.mjs`)
- `usage_session_start` runs under the same `billing_accounts` row lock as the existing per-turn `billing_reserve_usage`, reserves one chunk (default 60 s, never more than the remaining allowance) from the shared `billing_usage` pool, enforces the concurrent-session limit and a start-rate cap, and is idempotent per `request_id`.
- `usage_session_heartbeat` extends by further chunks only while the allowance remains. When the reservation is used up and nothing more can be reserved, the session ends as `quota_exhausted`. Every heartbeat also refreshes a lease.
- `usage_session_finish` settles once (a second call changes nothing). `provider_failed` is not charged.
- Lost heartbeats: when a lease lapses, the next start, heartbeat or finish settles the session as `expired` and charges only up to the **last heartbeat**. A session that is never touched again is settled the next time the same account starts, heartbeats or finishes a session; there is no background sweeper yet.
- **Consumption is measured by the database clock** and capped at what was reserved. Clients cannot report usage. Reserved time that is not consumed is released at settlement. `billing_usage` has non-negative CHECKs, and the allowance check happens under the lock, so a balance cannot go negative.
- Heartbeat and start both re-run `evaluateEntitlement` (heartbeat ignores usage/concurrency because the reservation functions own those), so a kill switch, suspended module, revoked membership, lapsed plan or stale verification ends the session at the next heartbeat. The worst-case continuation after such a change is one lease (default 30 s) plus one chunk already reserved.

## Facts loaded (`entitlements/loader.mjs`)
Account, membership, subscription, month-window usage, active session count, module config and language directions are read server-side with the service role. Policy carried over from `api/billing.mjs`: a consumer whose paid subscription is not currently entitled (billing disabled, environment mismatch, stale verification, lapsed) falls back to Free; a business account has no fallback.

## Policy decisions that need the owner
1. **What counts as a billable second.** This implementation meters *connected* session time (wall clock from session start). The existing per-turn path meters recorded audio including silence. Active-speech-only metering, pause/resume and provider-billed duration (recorded separately in `provider_seconds`, currently null) are not implemented. Do not assume one conversation minute equals one provider-billed minute.
2. Chunk size (60 s), lease (30 s) and the 120-sessions-per-hour cap are defaults, not approved values.
3. Whether a session that was running when the month rolled over charges the old or new window (currently the window it started in).

## Now implemented (this iteration)
- **Route**: `POST /api/sessions` (start/heartbeat/finish) behind `AVELLO_SESSIONS_ENABLED`; see `docs/AVELLO_API_CONTRACTS.md`.
- **Scheduled sweep**: `usage_sweep_expired` + `/api/cron-sweep` (Vercel Cron, 5-min) + `scripts/sweep-sessions.mjs` settle abandoned sessions across accounts.
- **Cost ledger**: `usage_cost_ledger` + `billing/cost.mjs` record per-session provider cost in integer micro-USD from a configured rate table (0/`rated:false` when unknown; no real prices shipped).
- **Usage notifications**: 75/90/100% crossings recorded once per account+period (`usage_notifications`, `entitlements/notifications.mjs`); delivery still needs a push/email provider.
- **Reconciliation**: `usage_reconcile` + `reconcilePeriod` compare `billing_usage` against settled sessions and the legacy ledger and report drift.
- **Admin control plane**: `POST /api/admin` for stages/gates/kill-switch/rollout/targeting with append-only approval records.

## Still not done
- A scheduled sweep to settle abandoned sessions; the cost ledger (per provider/model/language/module); usage notifications at 75/90/100%; reconciliation against billing periods; true multi-connection concurrency testing (PGlite is a single connection, so the row-lock behaviour is verified by construction and by sequential tests, not by parallel load).
- Tests simulate elapsed time by moving timestamps; real-time heartbeat behaviour has not been observed.
