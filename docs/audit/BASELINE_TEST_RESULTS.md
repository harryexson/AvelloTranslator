# Baseline test results (Phase 0)

Date: 2026-11-26 · Branch `audit/avello-production-remediation` off `codex/mobile-app` · Base commit `0b8ac0018faea8804ff4136478da2ac023e34efc` (shallow clone, depth 1) · Working tree clean at start.
Environment: Linux sandbox (not the Windows/VS Code environment). No Neon/Supabase/Stripe/OpenAI/RevenueCat credentials present.

| Command | Result |
|---|---|
| `npm ci` | OK (21 packages) |
| `npm run check` (syntax check of app.js, server.mjs, check-environment.mjs) | PASS |
| `npm test` (providers, business, billing, audio suites) | PASS 45/45, 0 fail, 0 skipped |
| `npm audit --omit=dev` (root) | 0 vulnerabilities |
| Mobile `npm ci`, `typecheck`, lint, Expo export | NOT RUN this session (heavy install; see tracker AV-012) |
| Live-provider, sandbox-purchase, physical-device, browser tests | NOT RUN (credentials / devices / network unavailable) |

Category of evidence: all passing tests above are **mocked/unit/local** tests. Per directive §27 they are not proof of live-provider, sandbox-billing or device behaviour.
Prior-session evidence recorded in `docs/FUNCTIONAL_READINESS_2026-10-17.md` (single live OpenAI observation: ~3.4 s translate+TTS, ~4.3 s transcribe+translate+TTS) is carried forward as unverified-by-me, single observation, not a latency guarantee.

## Update — credential-free work session
| Command | Result |
|---|---|
| `npm test` after adding gateway + registry tests | PASS 65/65 (45 baseline + 17 gateway + 4 registry-schema PGlite) |
| `npm run build:web` | PASS (14 static files, 7 images) |
| `npm audit --omit=dev --audit-level=high` (root) | PASS, 0 vulnerabilities |
| `apps/mobile`: `npm ci`, `npm run typecheck`, `npm run lint` | PASS |
| `apps/mobile`: `npm audit` | 18 advisories (3 high, 15 moderate); not remediated |
| CI secret-scan command run locally | clean |
| `.github/workflows/ci.yml` on GitHub Actions | NOT RUN (YAML parses locally only) |

## Update — release stages and entitlements
| Command | Result |
|---|---|
| `npm test` | PASS 84/84 (65 + 15 release/entitlement + 4 release-schema PGlite) |
All mocked/in-process tests; no hosted database, live provider or device involved.

## Update — DB loader and usage reservation
| Command | Result |
|---|---|
| `npm test` | PASS 99/99 (84 + 14 entitlement-db + 1 evaluator) |
Mutation check: disabling the allowance check, the concurrency limit, the expiry sweep, or the entitlement verdict each made the new DB tests fail; originals restored and re-run green.
Evidence type: in-process Postgres (PGlite) as `service_role` + fake-fetch HTTP tests. Not hosted Supabase; sequential, not parallel, concurrency.

## Update — route wiring, sweep, cost ledger, notifications, reconciliation, admin
| Command | Result |
|---|---|
| `npm test` | PASS 113/113 (adds usage-ops + api-routes, incl. cron-sweep auth) |
| `npm run build:web` | PASS |
| secret-scan (local, CI pattern) | clean |
Mutation-checked earlier for the reservation core. New SQL (sweep, cost, notifications, reconcile) and both HTTP handlers tested on PGlite with a fake Supabase-auth fetcher. Not deployed; migrations not applied to any hosted database.
