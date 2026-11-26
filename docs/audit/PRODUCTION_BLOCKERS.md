# Production blockers

## Needs a decision or credential from the owner
1. **Provider verification:** current official OpenAI realtime-translation docs (model availability, endpoint, formats, limits, pricing) have not been read; provide network access or approve a docs-fetch step. Google/Azure likewise.
2. **Credentials (names only):** `OPENAI_API_KEY` (server), Supabase URL/keys, Stripe test keys + webhook secret, RevenueCat secret + webhook authorization, Apple/Google store test accounts, LiveKit project (if chosen), telephony provider account (if PSTN is required).
3. **Infrastructure decisions:** LiveKit vs existing media infra (none exists), Twilio vs Telnyx for PSTN, TURN provider.
4. **Approvals:** applying the monetization migration to any hosted database; any Stripe/App Store/Play product change; pricing recommendations.
5. **Hardware:** physical Android/iOS devices, Windows and macOS machines, macOS CI for iOS/Tauri macOS builds.
6. **Store-policy review:** whether the website-to-app business entitlement model is permitted (Apple/Google current policy not reviewed).
7. **Language certification:** qualified bilingual reviewers per language and direction.

## Hard blockers to Module 1 launch
AV-001, AV-002, AV-003, AV-004, AV-007, AV-008, AV-009, AV-011 (see tracker).

## Cannot be claimed
Production readiness of any module; latency, accuracy, capacity or margin figures; macOS/iOS/Android/Windows verification; store-compliant billing.
