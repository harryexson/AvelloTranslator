# Scheduled sweep (CRON) — configuration and verification

The cron settles abandoned sessions (lease lapsed, never finished) so their reserved allowance is released and they
are charged only up to their last heartbeat. Endpoint: `GET /api/cron-sweep` (`api/cron-sweep.mjs`). Schedule:
every 5 minutes, declared in `vercel.json` (`crons[]`).

## In-repo configuration (done, committed)
- `vercel.json` → `crons: [{ "path": "/api/cron-sweep", "schedule": "*/5 * * * *" }]` and the function is registered.
- The handler authenticates by shared secret only (never a user token) and is a no-op unless live sessions are enabled.
- Verified end-to-end in `scripts/api-routes.test.mjs`: a real lapsed session is settled through the handler; the
  secret is required; the schedule/path/function wiring is asserted. Full suite green.

## Live configuration (must be done where the credentials live — NOT possible from this sandbox)
This checkout has no Supabase or Vercel credentials and no linked Vercel project, so the steps below are run by the
owner in the Avello Vercel project / Supabase.

1. **Apply the staged migrations** to the hosted database (approved). Order: `avello_monetization.sql`,
   `avello_language_registry.sql`, `avello_module_release.sql`, `avello_session_usage.sql`. On an isolated branch
   first; confirm `usage_sweep_expired` and the `usage_*` tables exist.
2. **Set environment variables** (Production + Preview) in Vercel:
   - `CRON_SECRET` = a freshly generated random string (e.g. `openssl rand -hex 32`). Vercel then sends it as the
     cron's `Authorization: Bearer` header automatically — no other wiring needed.
   - `AVELLO_SESSIONS_ENABLED=1` (the cron and the sessions route are inert until this is `1`).
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (already used by `api/billing.mjs`).
3. **Deploy.** Vercel registers crons from `vercel.json` on deploy of the production branch. Confirm the job appears
   under Project → Settings → Cron Jobs.

## Verification after deploy
- **Manual trigger:** `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<deployment>/api/cron-sweep`
  → expect `{"ok":true,"settled":N}`. Without the header → `401`. With `AVELLO_SESSIONS_ENABLED` unset → `503`.
- **Scheduled run:** Vercel → Project → Cron Jobs shows the last run and status; logs show the `200` and `settled`
  count every 5 minutes.
- **Effect check:** start a session, stop sending heartbeats, wait for the lease to lapse (default 30s) plus one
  cron interval, then confirm the row is `expired` and `billing_usage.reserved_seconds` dropped.
- **Off-Vercel option:** `node scripts/sweep-sessions.mjs [maxRows]` with `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`
  in the environment (for any external scheduler).

## Status
In-repo cron config and handler: DONE and verified in tests. Live apply/deploy/enable: pending, owner-run with the
credentials above (this sandbox cannot reach the hosted Supabase or the Vercel project).
