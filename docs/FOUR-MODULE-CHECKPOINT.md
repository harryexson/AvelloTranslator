# Four-module implementation checkpoint

Branch: `feature/speakira-four-modules`. This is development source, not a production release.

## Implemented

- Tauri desktop foundation, native credential storage integration, captions and presentation windows, device selection, short-turn translation client, and manual build workflow.
- Four-module registry and database-backed control plane. Independent release stages, tester/country/plan restrictions, directional language routes, rollout, emergency stop, optimistic version checks and append-only hashed audit entries.
- Authenticated developer configuration UI at `/developer.html`. Platform roles are separate from business roles; no administrator is automatically provisioned.
- Translation requests check server module policy before provider calls and quota reservation.
- Unified entitlement read endpoint: `/api/billing?action=entitlements&account=<workspace UUID>`.
- Additive migration automatically creates missing personal workspaces without generating paid subscriptions or changing business subscriptions. Country remains unset until explicitly supplied.
- Original generated portrait asset and animated showcase at `/showcase.html`. Scripted captions are explicitly simulated.

## Verification and limits

Local Postgres-compatible PGlite integration tests exercise policy changes, isolation, release gates, audit protection and personal workspace creation. Existing Stripe/RevenueCat tests use provider fixtures; they are not store sandbox purchase evidence. Desktop TypeScript/Vite build and mobile typecheck passed. Native Windows executable compilation is blocked by missing MSVC linker; macOS and real-device audio/video have not been validated.

The showcase was opened in the browser and the next-speaking-turn control changed both source and translated captions correctly.

## Deployment warning

Migrations 0003 and 0004 have NOT been applied to production. New policies default to DISABLED, with no approved language pairs or platform administrators. Deploying the new translation handler without an authorized migration and policy setup will deny translation. Do not deploy this branch as a working production replacement yet.

## Remaining work

Modules 2–4 do not yet have operational calling/SFU transports, streaming translation workers or production billing allocations. Their UI and policies are not evidence of live media functionality. Shared media provider configuration, native device testing, store sandbox purchases, signing, and independent release certification remain required. The unified entitlement endpoint still needs complete client-side presentation integration and the personal-country setup flow must be completed across clients.

## Migration rollback strategy

Before any approved migration, take a database snapshot and rehearse on an isolated Neon branch. To roll back application code, retain the additive tables and personal workspaces; do not delete customer data or billing records. Migration 0004's signup trigger can be removed in a reviewed rollback if necessary. Keep control audit history. Database-owner access can alter triggers, so audit hashes require an external trusted anchor for stronger tamper evidence.

## Pricing parity

Published catalog checked during this work: Business Starter $49/500 minutes/3 seats/1 location; Growth $99/1200 minutes/10 seats/1 location; Scale $249/3000 minutes/30 seats/3 locations. Trial remains 14 days. Personal proposed monthly prices remain Free $0, Plus $5.99, Pro $12.99, Max $24.99. Existing annual catalog values remain unchanged. Public API reported checkout and personal purchases disabled; actual provider product approval remains unverified.
