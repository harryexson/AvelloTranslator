# Speakira functional readiness — October 17, 2026

Status: tested implementation, pending live account and billing configuration. This is not a production certification.

## Implemented in this release

- Web and native account conversations use the centralized billing API, verified memberships and server-owned quotas. Staff can select their organization; viewers cannot interpret.
- Browser WebM/Opus, Ogg/Opus and native AAC/M4A recordings are decoded on the server to validated PCM WAV. The former 64 KB body limit no longer rejects normal recordings.
- Each recording is limited to 20 decoded seconds. Typed turns are limited to 300 characters and reserve one speech-equivalent second per 15 Unicode characters, rounded up. This proposed allowance policy is disclosed and remains subject to owner approval before enabling billing.
- Native account selection now connects to the interpreter. Production settings use account sign-in; private tester connection fields appear only during development.
- Business sessions include explicit new-visitor clearing and five-minute idle clearing. Native business conversations clear on background and cannot be saved to personal phone history.
- Web refresh credentials stay in HttpOnly cookies. Native credentials stay in secure storage. OpenAI credentials remain server-only.

## Evidence

- 45 automated tests passed, including real compressed-audio decoding, authorization, subscription verification, quota reservation/release, webhook ordering and PostgreSQL tenant isolation.
- Isolated Edge browser checks passed: typed turns, fake-microphone MediaRecorder uploads, actual browser audio playback, organization selection, new-visitor clearing, quota recovery, viewer denial, tablet layout and existing landing images. Account/provider HTTP responses in these browser checks were mocked; these do not prove hosted billing works.
- Live local OpenAI provider test passed: translation, synthesized speech, transcription and reverse translation. Measured text translation plus synthesis: about 3.4 seconds. Audio transcription plus reverse translation and synthesis: about 4.3 seconds. These are single test observations, not a latency guarantee or multilingual accuracy certification.
- TypeScript, ESLint and static web build passed. Android and iOS JavaScript bundle export passed. Signed device builds are a separate validation step.
- With explicit user authorization, the existing OpenAI key was copied into the linked Speakira Vercel project's sensitive, server-only Preview environment. Production was not changed.

## Required before live business testing

1. Configure Supabase project URL, publishable key and service-role key locally and in the intended server environment. Register permitted auth redirects and test confirmed accounts.
2. Generate a migration using the Supabase CLI, review and apply the SQL currently staged in `supabase/pending/avello_monetization.sql`. It has not been applied to a hosted database. CLI installation failed with ENOSPC and a missing Windows binary; no migration filename was fabricated.
3. Configure RevenueCat, Apple/Google subscription products and server product bindings for personal purchases. Configure Stripe sandbox credentials, API version, approved business prices and signed webhooks for the implemented web business billing flow. Business store-purchased organization plans are not implemented by this release.
4. Approve prices, allowances and product mappings, then enable the sandbox billing/speech flags. No paid business access or public anonymous speech bypass has been fabricated to compensate for missing credentials.
5. Test actual sandbox purchases/restores, cancellation, expiry, refunds, staff invitation and multi-device sign-in against the hosted database. These external flows are currently unverified.
6. Complete Apple signing/team/provisioning setup for an installable iOS test build. Existing Android APKs predating this release do not include the new account routing or expo-crypto dependency.

## Remaining release risks

- Mobile npm audit reports 24 advisories (17 high, 7 moderate), including Expo/Metro, node-forge and transitive dependencies. Suggested automated fixes include incompatible Expo/React Native downgrades; no force downgrade was applied. Resolve compatible versions and reassess affected build/runtime paths before production.
- Server audio decoding adds ffmpeg-static 5.3.0. Review its bundled binary's license and deployment obligations before public distribution. It is not bundled into the native app.
- Preview deployment must successfully package the Linux FFmpeg binary. Local decoder tests alone do not prove the cloud runtime can execute it.
- Low C: disk space limits local tooling. Native export output was directed to D:; only this task's failed CLI cache was removed.
- Accuracy for Chichewa, Tumbuka and other low-resource languages needs testing with native speakers. Current provider coverage does not establish equal accuracy across languages.

The OpenAI key alone cannot provide business authentication, subscriptions or cross-device entitlements. Those depend on the services above.

## Deployment record

- GitHub implementation commit: 2def39f on codex/mobile-app.
- Explicit Vercel Preview: https://speakira-translator-31svfz5r8.vercel.app (Ready; includes a 29.73 MB billing function). Cloud decoder execution remains unverified until accounts are configured.
- The existing Vercel Git integration treats codex/mobile-app as its production branch and automatically deployed the push. No production credentials or billing flags were added. A separate explicit Preview was created for the approved OpenAI key.
- Android 0.1.1 / versionCode 3 EAS build finished: cf5a7178-89b0-4640-a08c-43f820dc1f6d. Installable APK: https://expo.dev/artifacts/eas/mY2z6hnYO56u8-gsqec74EDcl5BWu0m7IOBUvs6YN3k.apk . Build completion does not establish device microphone or hosted business acceptance testing.
- Final web Preview: https://speakira-translator-le18x7j8w.vercel.app (Ready). This also includes the browser 19-second recording cutoff, leaving headroom for the decoder's 20-second limit. The APK points to the preceding Preview with the same account/speech APIs.
