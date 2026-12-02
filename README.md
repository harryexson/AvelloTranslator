# Speakira

A React Native + Expo application for two people sharing one phone. The mobile source is in `apps/mobile`; the real OpenAI speech backend is in `apps/api`. The original design reference remains at the repository root.

## Run the desktop preview

Requires Node 24 and npm. Install mobile dependencies with `npm --prefix apps/mobile ci`.

1. Copy `.env.example` to `.env` only if you do not already have `.env`. Set `OPENAI_API_KEY` and a random `AVELLO_TEST_ACCESS_CODE`. Never put either into the mobile app.
2. Run `npm run preview:api`.
3. In another terminal, run `npm --prefix apps/mobile run web -- --go --port 8081`.
4. Open http://127.0.0.1:8081/ and allow microphone access when you tap a speaker button.

The local preview authenticates automatically only when the API is started with the explicit local-preview entry point, the request comes from loopback, and its origin and host match the configured preview. Native and hosted clients still require authenticated setup. The provider key is never returned to clients.

Tap your side to start recording and tap again to interpret. Auto detects either selected language, ends a turn after a speech pause, plays the interpretation, then resumes listening. It does not identify individual voices or interpret simultaneous overlapping speakers. Press Pause to stop recording and playback. Use two selected languages for testing.

## Test on a phone

Run `npm run device:api`, then `npm run mobile`. Use Expo Go with the phone and computer on the same trusted Wi-Fi network. The launcher sets the public local backend address in ignored `apps/mobile/.env.local` and enables a local-only device session endpoint. Expo Go creates a short-lived secure session automatically; no tester code or OpenAI key is entered in the app. These sessions are restricted to the API host's private `/24` subnet and capped at 50 turns. Local HTTP is for development only; hosted/release builds require an HTTPS backend and authenticated sessions.

Expo project: https://expo.dev/accounts/exsonlogistics/projects/speakira

The project is linked and EAS Update is configured. Linking is not publishing; no successful EAS update upload or signed native build has yet been recorded. Expo Go uses a running development server. Published runtime-version updates require a matching development/preview build.

## Checks

- `npm run typecheck`
- `npm --prefix apps/mobile run lint`
- `npm test`
- With the API running: `npm run test:api`
- Actual provider calls, billed to the configured account: `npm run test:live`
- `npm --prefix apps/mobile exec -- expo export --platform android --platform ios` (or run `npx expo export` from `apps/mobile`)
- `npm run check:secrets` scans exported bundles for the locally configured provider key without displaying it.

## Current evidence and limits

Actual English ↔ Spanish transcription, translation and generated speech have passed synthetic-audio integration checks. Both Android and iOS Hermes bundles have compiled; these are not signed APK/IPA builds. The phone microphone, automatic turn-taking, route changes and ten-exchange real-person language acceptance matrix remain to be verified on physical devices.

Implemented: five-step onboarding, language pair selection, shared-phone rotated panel, manual tap/hold recording, silence-based automatic mode, real provider pipeline, selected-pair detection, transcript editing/retranslation/copy/delete/share, explicit encrypted native saves, context clearing, bounded context, cancellation, replay, private tester authentication and a durable shared test-turn cap. Browser storage is memory-only.

Not production-ready: consumer accounts, verified in-app purchases, production free-tier entitlements, complete organization administration, hosted HTTPS API, store policies/support identity and native release signing. Billing and organization files are architectural foundations only. No purchases are offered. The catalog includes eight additional requested languages (Kinyarwanda, Chichewa, Igbo, Yoruba, Zulu, Somali, Amharic and Tumbuka) alongside the documented speech-output languages. OpenAI does not list these eight among its documented TTS languages, so transcription and spoken output may be limited or unavailable; test each with native speakers before relying on it. Static quick phrases currently require English in the selected pair.

The dependency audit reports upstream Expo/Metro/tooling advisories. Compatible `npm audit fix` did not resolve them; do not use a forced downgrade as a release fix. Review before public release.

## Privacy

Microphone audio is sent to the backend and OpenAI for processing. Temporary local recordings are deleted after submission or cancellation. Server conversation context and replay data live in memory and expire after 15 minutes idle, session deletion, or process exit. Explicitly saved transcripts are stored in native OS secure storage and may be removed from History/Settings. Usage records contain counts, provider usage and timings, not conversation text, and expire after 30 days when cleanup succeeds; monthly aggregate turn caps persist. Provider-side retention follows the configured OpenAI account's data controls. AI voices and possible translation mistakes are disclosed in the app.
