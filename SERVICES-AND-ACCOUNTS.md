# Speakira: services, keys, and the shared-phone experience

Updated October 11, 2026.

## Core speech services: one OpenAI key

The proposed first implementation uses one server-side `OPENAI_API_KEY` for:

| Capability | API / implementation | Additional key needed? |
|---|---|---|
| Speech to text | OpenAI transcription; choose recorded-utterance or live-input endpoint for the capture workflow | No |
| Detect language | Provider language metadata where available, with a selected-language-pair check and manual override | No separate service planned |
| Contextual translation | OpenAI text generation with structured output and a strict interpretation role | No |
| Text to spoken audio | OpenAI speech generation | No |
| Voice activity / turn boundaries | Native capture and silence detection; provider turn detection where appropriate | No separate paid VAD key planned |

The key must have usable API billing/quota and model permissions. Authentication success alone does not prove that every model or speech operation is usable. Model IDs will be selected from currently supported, account-accessible options and tested before being enabled.

OpenAI's completed-audio translation endpoint translates into English, so it is not the general bidirectional translation engine. Preserve the original speech as a transcript, translate the text into the other selected language, then generate speech. Sources: [speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text), [structured output](https://developers.openai.com/api/docs/guides/structured-outputs), and [speech generation](https://developers.openai.com/api/docs/guides/text-to-speech).

An ElevenLabs, Deepgram, Google Translation, or Azure Speech key is not required for this initial implementation. Provider interfaces will permit alternatives later.

## Save the key once for both mobile platforms

Save the key in the project `.env` file, after `OPENAI_API_KEY=`, and save the editor buffer to disk. Do not include angle brackets or place the key on a separate line. The file is excluded from Git.

Android and iOS will both call the same authenticated Speakira backend. The backend owns the provider credential. Do not copy the provider key into either app or an `EXPO_PUBLIC_*` setting. Production hosting will require adding the key to that backend's secret manager; saving a local file does not deploy it or install a system-wide secret.

Validate local persistence without exposing values:

```sh
npm run config:check
```

Optionally check authentication with OpenAI (requires network access):

```sh
npm run config:verify
```

These commands report status only. They do not reveal the key. The existing design preview does not use the key and does not become a live interpreter when it is entered.

## Additional accounts needed at later milestones

| Account / resource | Why / when | Where to get it |
|---|---|---|
| Expo account and EAS project, if choosing cloud builds | Build and distribute development versions; useful for iOS from this Windows workspace | [Expo EAS Build](https://docs.expo.dev/build/introduction/) |
| Apple developer enrollment and app provisioning | Signed iOS distribution and App Store release | [Apple Developer Program](https://developer.apple.com/programs/enroll/) |
| Google Play developer account | Play testing/distribution and eventual store release | [Google Play Console](https://play.google.com/console/about/) |
| Backend hosting with HTTPS and database | A stable backend reachable by the phone, durable authentication/usage/entitlements | Provider choice to be settled during deployment; no hosting or database account is currently configured |
| Store product definitions and server purchase-verification credentials | Real subscriptions and travel passes, once usage cost is measured | The Apple / Google consoles; do not add these private credentials to mobile configuration |

Database connection strings, authentication signing keys and purchase-verification credentials are backend configuration, not extra speech APIs. The service checklist does not require purchasing several speech products before the first real conversation can work.

## Confirmed product behavior: two people, one phone

- A single person opens Speakira on one iPhone or Android phone.
- Both people choose their languages on that same screen.
- The top speaker area faces the person opposite the phone; the bottom area faces the phone owner.
- Both voices use the same phone microphone. Translated responses play from that phone's speaker.
- Automatic turn-taking returns to listening after playback; manual hold-to-speak remains available on each side.
- Microphone capture pauses during generated speech to prevent a feedback loop.
- No second-phone pairing, QR invitation, remote participant room, or two-device call is part of the MVP.

Two physical platform devices are needed for testing iOS and Android separately, not for a single conversation. Onboarding must explicitly explain and illustrate this shared-phone setup.

## Current status

At the last disk check, the `.env` file existed but `OPENAI_API_KEY` was empty. A prior length-only check was insufficient because whitespace matching could span a blank line; the new check uses Node's environment-file parser. No API key was exposed. Real provider authentication is unverified until the saved key is available.

Per the master brief's explicit instruction, production implementation remains stopped while the provider credential is missing. The design reference, detailed plan, and service configuration instructions are available for review. Native builds and real-person conversations have not been completed.
