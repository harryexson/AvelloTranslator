# Architecture inventory

- Web: static JavaScript/HTML, `server.mjs` local preview, `scripts/build-web.mjs` static deployment output.
- Backend: Node Vercel handlers `api/business.mjs`, `api/billing.mjs`, `api/modules.mjs`, `api/control-plane.mjs`; standalone short-turn speech service `apps/api`.
- Mobile: Expo/React Native/TypeScript, `apps/mobile`, independent npm lockfile.
- Desktop: Tauri 2/Rust/React/TypeScript, `apps/desktop`, independent npm lockfile and Cargo lockfile.
- Identity: existing Neon-backed users and sessions in `api/neon.mjs`; do not introduce duplicate identities.
- Billing: `billing/catalog.mjs`, Stripe business, RevenueCat personal verification, SQL usage reservations. Prices are unchanged.
- Control: shared module registry and database policies under `packages`, independent platform roles and release audit trail.
- Streaming: new `packages/translation` OpenAI and Google adapters; not attached to production clients or persistent media workers. Azure and live transcription adapters remain missing.
- Media: LiveKit credentials were reported configured remotely; actual room/worker integration is missing. Twilio and requested SignalHouse integration are not operational.
- Database: Neon migrations 0001–0004; old Supabase assets retained as historical source, not a second active database. Production migration application status must be verified read-only before release.
- Hosting: linked Vercel project speakira-translator. EAS builds are separate. Current shell Node is v22.23.5, npm 11.21.1; earlier sessions used Node 24.
- Native tooling: Cargo/Rust commands exist; vswhere did not find the required Microsoft C++ workload in the latest audit. macOS physical validation unavailable here.
- CI: existing manual desktop validation; new pull-request audit workflow has no publishing step. Cloud CI execution NOT TESTED.
