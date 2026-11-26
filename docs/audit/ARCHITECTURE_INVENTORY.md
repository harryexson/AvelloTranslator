# Architecture inventory (as found, base commit 0b8ac00)

## Deployables
| Component | Location | Notes |
|---|---|---|
| Static web preview / marketing | `index.html`, `app.js`, `styles.css`, `server.mjs` | Loopback static server; built by `scripts/build-web.mjs` |
| Personal plans page | `personal.html/.js/.css` | Store hand-off page; reads `billing/catalog.mjs` data |
| Business signup + billing UI | `business.*`, `billing.*` | Vercel-style pages |
| Billing / business serverless API | `api/billing.mjs`, `api/business.mjs` | Supabase (PostgREST + RPC), Stripe, RevenueCat; Vercel (`vercel.json`) |
| Interpreter API (test service) | `apps/api/server.mjs` + `providers.mjs` | In-memory sessions, SQLite usage, tester access code; **private-test service, not the production account path** |
| Mobile app | `apps/mobile` (Expo/React Native, `App.tsx` 1,324 lines) | Android/iOS; EAS config present |
| Database | `supabase/migrations/202610160001_business_workspaces.sql` (applied status unknown); `supabase/pending/avello_monetization.sql` (**review-only, not applied**) | Supabase Postgres, RLS |

## Capabilities that DO NOT EXIST in the repository
Tauri/desktop app; LiveKit/SFU/WebRTC signalling/TURN; VoIP or PSTN telephony adapter; meetings; live video; streaming (realtime) translation; language registry/lifecycle; provider gateway with failover/circuit breakers; module release stages and kill switches; Developer/Admin dashboard; server entitlement engine for modules/languages; Apple/Google server notification handlers (RevenueCat webhook auth var exists, handler coverage unverified); CI (`.github/` absent); observability stack; backup/restore docs.

## Translation path as implemented
Record up to 20 s → upload → server decodes (ffmpeg-static) to PCM WAV → OpenAI transcription → text translation → TTS → return audio. This is **Mode B, turn-based (batch) cascade**, not streaming and not native speech-to-speech. Provider = OpenAI only, models from env (`SPEECH_RECOGNITION_MODEL`, `TRANSLATION_MODEL`, `TEXT_TO_SPEECH_MODEL`); no model IDs hardcoded except a `gpt-transcribe` branch in `providers.mjs:75`.

## Language handling
`languageCodes` list of 65 codes in `business/catalog.mjs`; `providers.mjs` keeps an `unverifiedTranscriptionHints` set (rw, ny, ig, yo, zu, so, am, tum). No capability registry, no direction-level activation, no certification state.

## Pricing in code (`billing/catalog.mjs`, all `status:'proposed'`)
Consumer: Free $0/10 min; Plus $5.99 (annual $49.99)/60; Pro $12.99 ($99.99)/180; Max $24.99 ($199.99)/360. Business: Starter $49/500 min/3 seats; Growth $99/1200/10; Scale $249/3000/30; Enterprise contact sales. Add-ons and travel passes defined but `enabled:false`.
