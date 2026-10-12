# Production configuration requirements

## Immediate unblock

No provider credential was found in this repository's configuration files or the current process's common provider credential variables. The user explicitly requires development to stop rather than substitute fake functionality.

The initial proposed provider is OpenAI, behind replaceable adapters. Configure `OPENAI_API_KEY` for a project with API billing/quota and access to the required speech and text capabilities. Keep the key server-side; do not send it in chat. The official [API overview](https://developers.openai.com/api/reference/overview) describes server-side key handling and authentication.

For local preparation, copy `.env.example` to `.env` and enter the key locally, or configure it in the backend process environment. `.gitignore` excludes real `.env` files. **The existing static preview does not read this file and will not become a live interpreter by adding the key.** The production backend and fail-fast configuration loader have not yet been implemented.

After the key is configured, tell the assistant that server configuration is ready. It can verify presence without printing the key, implement the provider adapters, check account-specific model access and run bounded real integration tests. Model IDs must be chosen against current documentation, lifecycle and observed quality; empty model fields in the template are intentional unresolved configuration, not working defaults.

## Configuration by milestone

| Setting / resource | Where it belongs | When needed |
|---|---|---|
| `OPENAI_API_KEY` | Backend environment or secret manager | Before real provider implementation/testing |
| Transcription, live transcription, translation and TTS model IDs | Backend configuration | Selected and verified when provider setup is unblocked |
| Voice selection and per-language capabilities | Server catalog | Before each language pair is enabled |
| `DATABASE_URL` | Backend secret | Before durable identities, metering, entitlements or saved server records |
| `REDIS_URL` | Backend secret if authenticated | Before shared rate limits / expiring sessions in deployed multi-instance service |
| Auth signing keys or managed-auth configuration | Backend secret manager; public verification material where needed | Before guest/account authentication is exposed |
| `EXPO_PUBLIC_API_BASE_URL` | Mobile public build configuration | Real reachable HTTPS backend for physical devices; never the provider key |
| Android SDK/build tools and signing configuration | Build machine / CI secrets | Android builds and signed distribution |
| Mac/Xcode or cloud build account and provisioning | Build environment | iOS builds and device installation |
| App Store / Google Play app identifiers, products and verification credentials | Store consoles and backend/build secrets | Purchase sandbox tests and release |
| Plan limits, product mappings, travel-pass expiry | Server-side configuration/database | Entitlements; benchmark before setting paid prices/minutes |
| Hosting, TLS/domain and monitoring access | Deployment environment | External-device testing and release |
| Publisher identity, support address and actual retention decisions | Product configuration and reviewed policy text | Store submission / public launch |

No credentials, provider models, store products, provisioning profiles, public endpoints, billing agreements, or policy identities were invented. Later secrets need not be supplied to begin the first audio integration.

## Build environment findings

Node and npm are available. Java 17 is available. `ANDROID_HOME`, `ANDROID_SDK_ROOT`, and `JAVA_HOME` variables exist, but the inspected `ANDROID_HOME` directory does not exist; `adb` was not found on PATH. Correct the SDK setup before claiming an Android build.

This is a Windows workspace, with no local Xcode command. A Mac or configured cloud build service is required for the iOS build workflow. Refer to [React Native's environment setup](https://reactnative.dev/docs/set-up-your-environment) and [Expo's native development workflow](https://docs.expo.dev/workflow/customizing/).

No devices or bilingual test participants were verified. Their real conversation tests remain a release gate, not something a browser screenshot can establish.

## Provider disclosures to implement

The production UI must say that generated voices are AI voices. This is required by the [OpenAI speech-generation guide](https://developers.openai.com/api/docs/guides/text-to-speech). Accurately disclose third-party processing and actual retention; verify provider settings before making privacy promises.

## Validation performed in this phase

Read the complete user brief, repository file list, existing application logic, package scripts, static server, tokens and documentation. Checked credential-variable names without reading their values. Checked availability of build commands and existence of the configured Android SDK path.

No live-provider requests, production feature tests, native builds, lint/type checks for a native project, store transactions or real-device conversation tests were run. They cannot be reported as passing.
