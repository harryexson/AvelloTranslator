# Avello master audit

Status of this document: **Phase 0 complete; Phases 1–10 not started.** Everything below is from direct inspection of commit 0b8ac00 unless marked UNVERIFIED. See `REMEDIATION_TRACKER.md` for issue-level records and `PRODUCTION_BLOCKERS.md` for blockers.

## Headline findings
1. **Only a fraction of Module 1 exists, and it is turn-based.** A record→transcribe→translate→speak loop exists (OpenAI only). There is no streaming, VAD, echo/noise handling, barge-in, speaker identification, reconnection, or provider failover. Real-device audio behaviour is not evidenced in the repo.
2. **Modules 2, 3 and 4 do not exist** (no VoIP, SFU, telephony, meeting or video code). They cannot be "enabled but disabled in production" because nothing is there to enable; implementing them needs infrastructure and provider decisions (see blockers).
3. **No desktop app.** No Tauri project, no Rust, no installers, no signing.
4. **No Translation Gateway, Language Registry, Entitlement Engine for modules/languages, or release-stage control.** Entitlement today is plan-minutes only (`apps/api/entitlements.mjs` is 16 lines and verifies store receipts; quota is in Supabase RPCs).
5. **Billing is built but disabled and unproven.** Migration `avello_monetization.sql` is review-only and unapplied; plans are all `proposed`; no sandbox purchase, Stripe webhook or RevenueCat flow has been run.
6. **The interpreter API is a tester service.** Sessions are in memory; auth is a shared access code; usage is a single shared SQLite counter. It is not tenant-aware and must not serve production customers.
7. **No CI, no monitoring, no documented backup/rollback.**
8. **Prior known risks carried forward:** mobile npm audit reported 24 advisories (17 high) on 2026-10-17 (re-verify); ffmpeg-static licensing and Linux-runtime packaging unverified; low-resource-language accuracy untested.

## Positives verified
Root dependencies: 0 advisories. 45/45 local tests pass, including WAV validation, subscription verification and quota logic. Provider keys are server-only by design and a staged-secret scan script exists (`scripts/check-staged-secrets.mjs`). Client receipts cannot activate entitlements by design (`billing/verification.mjs`).

## Not verifiable here (stated limits)
Live pricing pages (proxy 403), Supabase/Stripe/RevenueCat/Apple/Google consoles, any physical device, Windows toolchain, current OpenAI/Google/Azure documentation (not fetched this session — no provider capability, model name or price in this audit should be treated as verified).
