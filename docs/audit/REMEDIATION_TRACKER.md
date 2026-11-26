# Remediation tracker

Severity P0–P3; status per directive §3. "Actual remediation" is empty because no code remediation has been done yet.

| ID | Sev | Module / platform | Location | Observed | Expected | Proposed remediation | Status |
|---|---|---|---|---|---|---|---|
| AV-001 | P1 | All / backend | `apps/api/server.mjs` | Tester service: in-memory sessions, shared access code, shared SQLite counter | Authenticated, tenant-scoped, durable sessions with per-workspace quota | Route interpreter through verified accounts and billing RPC reservation; retire tester path from production | FAIL |
| AV-002 | P1 | Module 1 | `providers.mjs`, `App.tsx` | Turn-based batch cascade; no streaming, VAD, AEC, loop prevention, reconnection | Streaming bidirectional interpreter meeting §6 | Gateway + streaming adapter after provider docs verified | PARTIAL |
| AV-003 | P1 | Gateway | none | Single hardwired OpenAI provider, no capability declaration, no failover | Provider-agnostic gateway (§10) | New `packages/gateway` with adapter contract, health, circuit breaker, routing policy | PARTIAL — contract, router, breaker, bounded retry/failover built and unit-tested (`gateway/`; mocked only). No real adapter; not wired to the API. |
| AV-004 | P1 | Language registry | `business/catalog.mjs` | Flat code list, no direction/provider/certification | Registry with lifecycle and server enforcement (§12) | Additive table + module + enforcement in session start | PARTIAL — registry logic + staged additive schema built and tested (mocked / PGlite only). Not applied to a hosted DB; not wired to session start; no admin UI. |
| AV-005 | P1 | Modules 2–4 | none | No implementation | Implemented, internally testable, prod-disabled | Needs infra decisions (LiveKit, telephony) — see blockers | MISSING |
| AV-006 | P1 | Desktop | none | No Tauri app | Tauri 2 app + CI | Scaffold after Module 1 contract stable | MISSING |
| AV-007 | P1 | Release control | none | No stages, kill switch, min-client-version | Server-controlled stages (§29) | Additive `module_config` + approval records | PARTIAL — stages, kill switch, gates, rollout, min client version and approval rules implemented and tested (`release/`, 11 mocked tests) with staged schema (PGlite-tested). Not wired to the API or admin UI; not applied to a hosted DB. |
| AV-008 | P1 | Billing | `supabase/pending/avello_monetization.sql` | Unapplied, review-only; plans `proposed` | Applied to staging, tested, approved | Apply on an isolated Supabase/Neon branch with tests; no prod | PARTIAL |
| AV-009 | P1 | Billing | `api/billing.mjs` | Stripe/RevenueCat flows never run against sandbox | Sandbox purchase/renewal/refund evidence | Needs sandbox credentials | NOT TESTED |
| AV-010 | P2 | Pricing | `billing/catalog.mjs` | Personal values match directive reference ($5.99/12.99/24.99; 10/60/180/360). Live pages unreachable; business annual prices are null | Parity report vs live pages and Stripe | Generate parity report once live access available; do not invent annual business prices | PARTIAL |
| AV-011 | P2 | CI | repo root | No `.github/workflows` | Typecheck, test, build, secret scan, audit | Add workflow (safe, no deploy) | PARTIAL — `.github/workflows/ci.yml` added (web checks/tests/build, mobile typecheck+lint, secret scan). Not yet run on GitHub. No Android/iOS/Tauri build jobs. |
| AV-012 | P2 | Mobile deps | `apps/mobile` | 24 advisories reported earlier (17 high); not re-run | Compatible fixes, no forced downgrade | Re-run audit; fix compatible | PARTIAL — mobile `npm ci`, `typecheck`, `lint` PASS locally; mobile `npm audit` now 18 (3 high, 15 moderate), was 24 (17 high). Not remediated; CI reports it non-blocking. |
| AV-013 | P2 | Ops | repo | No logging/metrics/alerts, no backup/rollback docs | §25 | Add structured logger, health/readiness, runbooks | MISSING |
| AV-014 | P2 | Security | `server.mjs` rate limit | In-memory per-IP limiter on session creation only; resets on restart/instance | Shared limiter on all costly endpoints | Move to durable limiter | PARTIAL |
| AV-015 | P3 | Docs | `docs/` | 4 docs vs ~20 required | §32 | Write alongside code | PARTIAL |

| AV-016 | P1 | Entitlements | `entitlements/evaluate.mjs` | No server entitlement intersection existed | Single server-authoritative check (§16) | Implemented as pure function + 8 mocked tests; needs DB loader, atomic usage reservation, API wiring | PARTIAL |
