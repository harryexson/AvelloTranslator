# Language registry (`registry/languages.mjs`, `supabase/pending/avello_language_registry.sql`)

Status: **pure-logic module and staged schema implemented; schema validated only on in-process PGlite; not applied to any hosted database; not wired into session start; no administrator UI.**

- The 22 candidate languages are exported as `CANDIDATES` and are *candidates, not supported languages*. New records start `registered` with every capability `unknown`.
- Capabilities are tracked separately (ASR, text translation, TTS, native speech-to-speech); one never implies another.
- Activation is **per direction** (source → target → provider → model), so English→Swahili and Swahili→English are independent. `isBidirectional()` is true only when both directions are usable by the requesting audience.
- Lifecycle: unsupported, registered, development, internal_testing, beta, certified, production, suspended. States cannot be skipped; beta+ needs recorded evidence; certified+ needs an approver and at least one verified mode; resume from suspension cannot exceed the pre-suspension state.
- `evaluateDirection()` is the backend enforcement point (audience stage, module, country, plan, cohort, verified mode). Client-side visibility is not relied on.
- The SQL mirrors the evidence/approver rules as CHECK constraints, logs every status change to an append-only history table, and enables RLS with no policies (service-role access only).

Limits: no seed data beyond the candidate list; no test evidence for any language; plan names and country codes are not yet validated against the billing catalog; the DB does not enforce lifecycle ordering (application does).
