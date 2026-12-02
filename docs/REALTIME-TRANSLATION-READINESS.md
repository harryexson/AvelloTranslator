# Dedicated realtime translation integration

Audit and local validation: November 25, 2026. **Not production-ready.**

## Current architecture

Existing web/mobile/desktop speech requests use `api/billing.mjs` and the short-turn STT → text translation → TTS provider in `apps/api/providers.mjs`. Module authorization and usage reservations already exist for those requests. They are not continuous streaming reservations. The new transport code does not replace that working path or alter any plan, allowance, customer record, or subscription.

## Implemented in this change

- Dedicated server WebSocket adapter for `gpt-realtime-translate` at `/v1/realtime/translations` using the `ws` transport. Target setup, continuous PCM16 24 kHz input, translated audio, source/translated caption events, final-output draining, bounded input/session duration, backpressure termination, interruption and suppression of late events.
- Google `gemini-3.5-live-translate-preview` server WebSocket adapter with 16 kHz input, 24 kHz output, transcript normalization, explicit internal-tester gate and caller-supplied certified targets. Disconnect/reconnect notification never replays captured audio. Graceful Google finalization remains unverified.
- Shared streaming gateway contract requiring server authorization, atomic quota/budget reservation, and settlement before use. OpenAI is its sole currently wired route. This contract is NOT yet connected to an HTTP endpoint, database budget ledger, client, or running media worker.
- Separate provider cost estimator. Unknown rates fail rather than silently estimating zero.
- Unit/contract tests and a real local WebSocket integration test. No provider requests or charges made.

## Validation evidence

- `node --test scripts/translation-stream.test.mjs scripts/translation-gateway.test.mjs`: 8 pass.
- `node --test scripts/translation-transport.test.mjs`: 1 pass with loopback networking allowed. Sandbox execution initially failed with transport_error; the same local test passed outside that restriction.
- `npm run build`: PASS.
- Latency values in unit tests use a synthetic clock. The local transport test uses synthetic captions. Neither is a measurement of real translation latency or accuracy.

## Directional compatibility

OpenAI's official cookbook lists 13 output languages: en, es, pt, fr, ja, ru, zh, de, ko, hi, id, vi, it. It documents a broader input set. The adapter restricts output to that list; source-language certification still belongs to the gateway. No pair has been empirically certified by this change.

| Direction | Documented feasibility | Actual quality/latency |
|---|---|---|
| English → Spanish and Spanish → English | Input/output documented | NOT TESTED |
| Yoruba → English | Input documented, output documented | NOT TESTED |
| English → Yoruba | Yoruba not in documented output list | BLOCKED |
| Chichewa/Tumbuka ↔ English | Not established by the retrieved OpenAI lists | BLOCKED |

Google's broad language count is not treated as certification. Azure requires three separate checks: recognition locale, translation target, and compatible synthesis voice. Neither adapter may inherit input support as output support.

## Cost analysis (estimates, not measured invoices)

OpenAI listed rate: $0.034 per audio minute. One continuously fed stream for 60 minutes estimates $2.04; two equivalent continuously fed directions estimate $4.08. Silence and duplicate audio must not be assumed free. A single direction cannot substitute for overlapping bidirectional speakers.

Google listed audio rates: $3.50/million input tokens and $21/million output tokens, at 25 tokens/second. With 60 seconds input AND 60 seconds output, estimate $0.03675 per stream, $0.0735 for two identical streams. Real output duration varies. Azure pricing is region/tier dependent and remains UNVERIFIED. Estimates exclude media hosting, PSTN, network, retries, and separate source transcription.

## Remaining release blockers

1. Implement a durable streaming quota/budget ledger and concurrency reservations, idempotent settlement/reconciliation and worker death cleanup. Caller-supplied adapter approval is not a public authorization mechanism.
2. Connect existing authenticated workspace/module policy to the streaming gateway and implement direction-specific provider selection in Developer Dashboard. Do not allow legacy requests to silently ignore a selected provider.
3. Connect Google to the gateway after certification and implement/test the Azure SDK adapter with per-locale voice selection.
4. Implement backend-authorized WebRTC offer/session lifecycle with server-enforced duration, revocation and cost limits. A short-lived client token alone does not bound ongoing spending.
5. Attach media workers to LiveKit and telephony with separate participant tracks. Add native/web routing, echo cancellation, interruption playback flush, device switching and reconnect authorization.
6. Verify whether source transcript events suffice; implement GPT-Realtime-Whisper separately where required, after confirming its current API and reserving its additional cost.
7. Conduct approved, bounded provider sessions against consented fixtures, recording first-audio latency, final-audio latency, subtitle lag, input/output duration and provider cost. Test accents, noise, overlapping speech, numbers/names and code-switching with bilingual review. Do not label estimates benchmarks.
8. Test real Android, iOS, Windows and macOS audio hardware. Existing Tauri native build and signing blockers remain.

Modules 2–4 remain on production hold. No migrations, deployment, provider activation, live billing changes or public release performed.

## Official references

- https://developers.openai.com/api/docs/guides/realtime-translation
- https://developers.openai.com/cookbook/examples/voice_solutions/realtime_translation_guide
- https://developers.openai.com/api/docs/models/gpt-realtime-translate
- https://ai.google.dev/gemini-api/docs/live-api/live-translate
- https://ai.google.dev/gemini-api/docs/pricing
- https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-translate-speech
- https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support
