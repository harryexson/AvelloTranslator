# Next-session handoff

- Phase: 0 (baseline) complete. Branch `audit/avello-production-remediation`, base `0b8ac00`.
- Done: inventory, baseline tests (45/45 mocked), audit tracker, blockers.
- Not done: everything in Phases 1–10.
- Failed tests: none. Not run: mobile typecheck/lint, live/sandbox/device/browser tests.
- Missing: credentials and decisions in `PRODUCTION_BLOCKERS.md`.
- Next commands: `cd avellotranslator && git checkout audit/avello-production-remediation && npm ci && npm test`; then `npm --prefix apps/mobile ci && npm run typecheck`.
- Highest-priority next work (no credentials needed): (1) add `.github/workflows/ci.yml`; (2) design `packages/gateway` adapter contract + language registry schema (additive migration, tested on an isolated DB branch); (3) module release-stage config with server enforcement; (4) re-run mobile `npm audit`.
- Rule: do not apply migrations to hosted DBs or change live billing without explicit approval.
