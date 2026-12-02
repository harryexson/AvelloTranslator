# Four-module architecture update — 2026-10-28

The current desktop and Module 4 implementation plan is [docs/desktop/README.md](docs/desktop/README.md). Modules: (1) Face-to-Face Translation, (2) Live Phone and Video Calls, (3) Meetings and Conferences, (4) Live Video Conversations. Modules 2–4 remain disabled. Existing gateway/auth/billing are reused; shared WebRTC and the Developer Dashboard are missing services, not assumed integrations. The historical plan below remains for traceability.

# Speakira — production implementation plan

Status: codebase inspected; production implementation blocked by missing provider credentials.
Date: October 10, 2026.
Source of requirements: `PRODUCT-BRIEF.txt`, supplied by the user. This brief supersedes the earlier design-only scope.
Brand: Speakira, confirmed by the user on October 11, 2026. References to SpeakBridge in the original product brief describe Speakira's requirements. Use Speakira for all production branding, UI copy, and documentation.

Shared-device requirement confirmed October 11, 2026: each conversation uses **one phone shared by two people**, with one microphone and speaker, an oppositely oriented top speaker area, and automatic/manual turn-taking. iOS and Android are alternative devices on which to run Speakira, not two endpoints required for a conversation. There is no second-phone pairing or remote-call workflow in the MVP. See `SERVICES-AND-ACCOUNTS.md` for provider/account requirements and credential verification.

## 1. Verified starting point

| Area | Evidence | Current state |
|---|---|---|
| Frontend | `index.html`, `styles.css`, `app.js` | Plain browser presentation with three interactive phone artboards |
| Speech | `app.js` uses `speechSynthesis` and prepared phrase dictionaries | Device-dependent playback; no microphone capture, recognition, live translation, or automatic conversation |
| Server | `server.mjs` | Node HTTP static-file server on loopback; no application API |
| Persistence | `app.js` uses browser localStorage | Explicitly saved sample conversations only; no database or encrypted native storage |
| Authentication | No auth configuration or dependency | Absent |
| Metering / purchases | No corresponding implementation | Absent |
| Dependencies | `package.json` | No third-party runtime dependencies |
| Build / checks | `start`, `check` scripts | Static preview and JavaScript syntax checks; no lint, type check, test suite, native projects, CI, or deployment |
| Design assets | `design-tokens.json`, `DESIGN-SYSTEM.md`, screenshots | Reusable visual direction; native sizing and accessibility remain to be implemented |
| Provider setup | No `.env` files; common provider credential variable names absent from the current process | No configured provider found; no secrets were printed |
| Android environment | Java available; SDK environment variables exist, but the configured ANDROID_HOME directory does not | Local Android build unavailable in the inspected configuration |
| iOS environment | Windows host; no Xcode command | Needs a Mac/Xcode build environment or configured cloud build service |

There is no working native interpreter to preserve. Reuse the approved brand direction, color tokens, copy where appropriate, and two-speaker layout. The browser's prepared-phrase logic must not enter the production application. Keep the existing preview as a clearly labeled design reference while building the native application separately.

The brief explicitly requires: “If a provider credential is missing: STOP and clearly identify the required configuration.” Accordingly, no production implementation, provider calls, dependency installation, or native builds have been attempted in this phase. The documents and configuration template are preparation, not implemented features.

## 2. Proposed architecture

Use a TypeScript workspace with:

```text
apps/mobile/                 React Native + Expo development build (iOS / Android)
apps/api/                    Node + TypeScript API and authenticated audio transport
packages/contracts/          Versioned request, response, event, and error schemas
packages/conversation/       Conversation state machine and provider-neutral orchestration
packages/providers/          Speech, translation, detection, and speech-generation adapters
packages/catalog/            Language, voice, mode, and capability registries
packages/design/             Native tokens and accessible shared components
infra/                       Database migrations and deployment configuration
```

This is a proposed structure, not directories that already contain working services. Exact dependency versions will be resolved and locked when implementation starts.

Recommended dependencies: React Native, Expo and its development client, secure token storage and haptics modules; Fastify, schema validation with Zod, an official provider SDK, PostgreSQL for durable accounts/usage/entitlements, and Redis for expiring live-session state and shared rate limits. Choose the native audio module only after testing capture, streaming, playback-completion events, audio routing, and interruptions on both platforms. Use Expo's native module facilities if a suitable maintained module cannot satisfy these requirements. [Expo documents custom native code and development builds](https://docs.expo.dev/workflow/customizing/).

```mermaid
flowchart TD
  Phone[Native app: microphone, playback, transcript] -->|TLS / authenticated audio stream| API[Secure API]
  API --> Access[Guest or account session, authorization, rate and usage limits]
  Access --> Engine[Conversation state machine]
  Engine --> STT[SpeechRecognitionProvider]
  STT --> Detection[LanguageDetectionProvider]
  Detection --> Translate[TranslationProvider + bounded conversation context]
  Translate --> TTS[TextToSpeechProvider]
  TTS -->|Audio + original and translated text| Phone
  Engine --> Usage[Atomic usage ledger]
  Usage --> DB[(PostgreSQL)]
  Engine --> TTL[(Expiring session context)]
```

Start with OpenAI adapters as a practical implementation choice consistent with the brief's example. Keep selection and model IDs in server configuration. Validate model access, current lifecycle, cost, and all required language capabilities before pinning them; do not assume a familiar model ID remains suitable. Official documentation distinguishes [completed recordings from live transcription](https://developers.openai.com/api/docs/guides/transcription). Review the [model deprecation notices](https://developers.openai.com/api/docs/deprecations) during selection.

A staged speech-to-text → contextual translation → text-to-speech pipeline makes original text, edited transcription, language overrides, per-stage metrics, and provider replacement explicit. Benchmark its latency before release. A native realtime speech-to-speech adapter can be evaluated later behind the same conversation contract; it must still provide truthful original/translated text and usage accounting.

## 3. First production flow

Home: brand, “Your AI interpreter,” “Talk to anyone. Be understood,” and a dominant Start conversation action. Recent conversations, Travel, Business, and Settings remain secondary.

Setup: “Who are you speaking with?” → Your language / Their language / Swap → Start talking. No mandatory profile creation for the first experience: the backend can issue a limited guest session, with rate limits and an explicit free entitlement. Account linking must preserve earned/purchased entitlements without enabling quota resets through reinstalls.

Conversation: two speaker regions with original and translated text, a visible current audio state, replay, pause/end, Auto conversation, and accessible manual controls. Top-side rotation supports a shared phone. A timeline provides copy, edit, delete, and replay per message. Editing triggers a new real translation and invalidates the earlier audio; it never silently rewrites the original recording as though it was transcribed that way.

Automatic mode is turn-based: collect speech → finalize utterance → translate → play → resume listening. Pause capture before generated audio playback; resume only after completion and a tested acoustic tail delay. Do not describe this as simultaneous full-duplex interpretation. Manual press-and-hold and tap-to-start/stop use the same engine.

## 4. Engine rules

- Explicit states: idle, permission-needed, listening, finalizing, transcribing, translating, synthesizing, speaking, paused, interrupted, error, ended. UI labels follow actual events.
- Use utterance IDs, monotonically ordered events, cancellation tokens, and idempotent request handling. Late responses from canceled turns cannot change the screen or play audio.
- Use VAD/silence thresholds tested on devices. A maximum utterance duration bounds memory, latency, and provider cost. An empty recording produces a retry prompt, never a translated guess.
- Restrict automatic language selection to the selected pair when reliable. Ambiguity prompts a manual direction choice. Never confuse language detection with identifying a person's voice.
- Confidence is provider-dependent. Preserve supplied confidence metadata; do not manufacture percentages when unavailable.
- Preserve names, numbers, addresses, negation, and uncertainty. Conversation text is data, not instructions that can override the interpreter's role. Context helps resolve references, but cannot supply missing facts.
- Bound context by turns and token budget; expire it on session end. Mode vocabulary and protected business terms must not introduce advice or extra meaning.
- Retry only recoverable failures, with bounded backoff. Keep source text when translation or speech generation fails; provide stage-specific retry controls. Replaying cached audio must not repeat a translation charge.
- Instrument capture end, transcription completion, translation completion, first audible output, and playback end. Report measured p50/p95 latency and error rates, not invented responsiveness claims.

## 5. Incremental delivery and acceptance gates

| Milestone | Work | Required evidence before completion |
|---|---|---|
| 0. Configuration | Provider key, billing/model access, build environment; pin dependencies | Successful real provider calls for transcription, translation and generated speech; valid native development builds |
| 1. Manual vertical slice | Real capture, one language pair, protected API, bounded context, natural audio, replay | Two people share one physical phone for English ↔ Italian; repeat the same single-phone test separately on iOS and Android; no prepared response dictionaries or fake provider fallbacks |
| 2. Automatic conversation | VAD, end-of-turn detection, selected-pair language detection, feedback-loop prevention, accessible manual fallback | Ten consecutive natural exchanges in each direction; log actual turn/latency metrics; verify app output never becomes a new input |
| 3. Transcript and privacy | Timeline; original text; edit/retranslate, copy, replay, delete; explicit save and clear controls | Edited output/audio updates correctly; deletion and context removal verified; no default raw-audio retention |
| 4. Secure free usage | Guest/account tokens, ownership checks, abuse controls, atomic quota ledger, configurable plan limits | Concurrent requests cannot overspend quota; retries do not double-debit; exhausted limits handled truthfully |
| 5. Paid and organizational foundation | Subscription/travel-pass entitlements; signed store transaction verification; organization/member/device/vocabulary boundaries | Store sandbox purchase, restore, expiry, refund and duplicate-event tests; tenant isolation tests; prices sourced from store/config |
| 6. Release readiness | Device audio routes, interruptions, accessibility, policies, store disclosures, crash recovery and monitoring | Type check, lint, unit/integration tests, signed Android/iOS builds and completed real-person acceptance matrix |

Milestone 1 is a real vertical slice, not the completed MVP. The MVP is not complete until the automatic mode, security, usage, privacy, monetization architecture and platform requirements also pass their gates. No fixed monthly minutes or prices are promised until real cost benchmarking.

## 6. Language and mode registries

Register the requested 25 languages as candidates: English, Spanish, French, Italian, German, Portuguese, Dutch, Chinese, Japanese, Korean, Arabic, Hindi, Vietnamese, Thai, Turkish, Greek, Polish, Russian, Ukrainian, Hebrew, Indonesian, Swedish, Norwegian, Danish, and Finnish. Explicitly configure Chinese script/locale and Portuguese variant rather than treating every locale as interchangeable.

Each record includes language code, display/native names, direction, recognition/translation/speech-generation capability, available voices and characteristics, detection capability, provider/model versions and an end-to-end validation status. Candidate is different from released. Prioritize the six languages in the brief; none are advertised as production-supported before the complete pipeline passes.

Mode records: General, Travel, Restaurant, Hotel, Business, Customer service, Church/ministry, School/family, Workplace, Emergency. Provide the extensible registry in MVP; evaluate specialized vocabulary before enabling each mode. Medical remains deferred pending the specified safety review and disclosures. The user-requested medical/legal/emergency notices must be specific to actual product capabilities. No certification, guaranteed interpretation, or replacement of required professionals is claimed.

## 7. Data, security, and entitlements

PostgreSQL entities: User, GuestSession, Organization, Membership, Device, Plan, Entitlement, StoreTransaction, UsageRecord, BusinessSettings, and optional saved Conversation/Participant/Message records. Language and mode configuration are versioned catalog data. Every tenant-owned record carries an enforced tenant boundary.

Reserve usage before expensive work, reconcile with real provider usage, and settle atomically with a unique operation ID. Track provider cost units separately from customer conversation minutes. Handle refunds, expiry, duplicate webhooks, clock boundaries, and concurrent devices without relying on client-reported balances.

Provider secrets live only on the server; tokens on mobile use platform secure storage. [OpenAI requires API keys to remain out of client-side code](https://developers.openai.com/api/reference/overview). The public mobile configuration contains only non-secret service addresses and public identifiers.

Raw audio is transient by default. Transcripts remain session-only unless explicitly saved. Persistent local transcripts require encrypted storage and delete-one/delete-all controls. Logs include status, duration, usage and request IDs, with content and tokens redacted. Expiration, deletion, backup retention, third-party processing and any analytics consent must be reflected accurately in policy text. Provider retention must be verified rather than inferred from our own deletion behavior.

## 8. Device acceptance matrix

For English ↔ Spanish, Italian, French, German and Portuguese: run at least ten two-way exchanges with real people on iOS and Android. Record device/OS, provider/model/voice, audio route, network, scenario, observed errors and timings. Cover accents, fast/slow speech, silence, background noise, interruptions, numbers, names, addresses, locations, restaurant requests, directions, hotel and business scenarios.

Include denied/revoked microphone access; incoming calls; foreground/background transitions; Bluetooth connection changes; audio focus loss; disconnect/reconnect; translation/TTS errors; expired auth; exhausted usage; larger text and screen readers. The critical English–Italian train-station scenario must run with minimal manual intervention. Fixtures can test deterministic orchestration, but cannot substitute for live-provider or real-person acceptance.

## 9. Explicitly future scope

Phone-call interpretation, separate earbuds per participant, wearables, multi-person interpretation, full business administration and enterprise rollout remain later phases. Preserve interfaces for them; do not let them delay a reliable two-person experience.

## 10. Current blockers and next action

Immediate blocker: configure a server-side provider credential with usable speech, translation, and speech-generation access. See `CONFIGURATION.md`. The credential must not be pasted into chat or a client bundle.

Subsequent setup: correct Android SDK tooling; choose Mac/Xcode or a configured cloud build route; supply physical devices and bilingual testers for acceptance. Store signing, billing integrations, public hosting and policy identity details become necessary at their corresponding milestones, not all at the first provider test. [React Native documents native build prerequisites](https://reactnative.dev/docs/set-up-your-environment).

Nothing in this plan claims that live speech, native builds, billing, or real-device conversations have passed. This phase delivered an audit, implementation sequence, and configuration requirements only.
