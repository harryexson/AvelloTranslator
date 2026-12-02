# Speakira monetization implementation audit

**Superseded provider note (2026-10-19):** This audit documents the earlier Supabase proposal. Current APIs use Neon; see [BUSINESS-SETUP.md](../BUSINESS-SETUP.md) and `neon/migrations/0001_avello.sql`. The legacy Supabase SQL files are retained as historical material and are not used at runtime.

Review date: 2026-10-16 (America/New_York).

## Production decision

**NO-GO** for paid production release. This is a reviewable implementation and preview, not a verified live billing launch. No real purchase, charge, refund, store submission or production database migration was performed. `AVELLO_BILLING_ENABLED` and `AVELLO_METERED_SPEECH_ENABLED` default off. Missing provider configuration is BLOCKED, not PASS.

## Architecture and repository discovery

- Expo SDK 57, React Native 0.86, React 19, TypeScript; one shared-phone interpreter UI with existing private test speech service.
- Static HTML/CSS/JavaScript landing and business pages, Node ESM Vercel APIs and local HTTP server.
- Supabase Auth and a reviewed existing business workspace migration. Existing RevenueCat native SDK is retained; no parallel Apple/Google receipt verifier was introduced.
- Existing business subscription checks verified RevenueCat state server-side but had no complete plan catalogue, personal entitlement path, monthly minute quotas, or web checkout.
- Git working changes from the earlier hero correction matched the already-pushed commit; local index reconciled without discarding files. Original hero and all existing lifestyle photos preserved. Added airport-help feature, restaurant ordering feature (tablet brand name blurred), and airport art in mobile onboarding.

## Implemented catalogue and commercial controls

`billing/catalog.mjs` and its TypeScript declaration are the authoritative catalogue imported by native and web UIs and backend. USD money is stored in integer minor units. Personal Free/Plus/Pro/Max include 10/60/180/360 monthly minutes. Business Starter/Growth/Scale include 500/1200/3000 minutes and 3/10/30 named seats. Owner/admin/viewer accounts count toward seats; guests and tablets do not.

All catalogue prices are **proposed**, not approved. Effective live dates and provider identifiers are not configured. Scale's proposed three-location limit and Starter/Growth's one-location limit require owner acceptance before sale. Regional bindings specify country, currency, platform, environment and interval; regional retail prices are not calculated by currency conversion. Each binding requires explicit approval and global enablement. Store prices come from the store SDK. Enterprise stays unavailable for checkout. A staffed contact-sales workflow is still BLOCKED; the preview does not invent a contact address.

Travel passes show proposed prices only; included minutes and supported regions remain undefined, so both passes are disabled and non-renewing. All add-ons are disabled. No unlimited interpretation, offline packs, custom terminology, or advanced analytics are advertised as live paid benefits.

## Provider and environment configuration

Required server-only names (never values): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `REVENUECAT_SECRET_API_KEY`, `REVENUECAT_WEBHOOK_AUTHORIZATION`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_API_VERSION`, `AVELLO_BUSINESS_ORIGIN`, `AVELLO_BILLING_ENV`, `AVELLO_BILLING_PRODUCTS`, `AVELLO_BILLING_ENABLED`, `AVELLO_METERED_SPEECH_ENABLED`. Existing speech provider uses `OPENAI_API_KEY` and model settings.

Mobile public configuration: `EXPO_PUBLIC_BUSINESS_URL`, `EXPO_PUBLIC_REVENUECAT_APPLE_KEY`, `EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY`, `EXPO_PUBLIC_REVENUECAT_CONSUMER_OFFERING`. These SDK keys are public per-app keys; never place server secrets in Expo variables.

`AVELLO_BILLING_PRODUCTS` is a server-owned JSON array of records with `plan`, `product`, `channel` (`apple`, `google`, `stripe`), `environment` (`sandbox`, `production`), `interval`, `country`, `currency`, integer `amountMinor`, and `approved`. No product IDs were fabricated. Configure distinct sandbox/live products and the appropriate RevenueCat app mapping. The catalogue alone cannot enable billing.

Local configuration check: OpenAI key SET; Supabase, RevenueCat, Stripe, and public business URL/SDK keys MISSING. Vercel/EAS secret values were not downloaded or printed. Actual hosted provider setup and sandbox verification remain BLOCKED.

## Database changes and authorization

`supabase/pending/avello_monetization.sql` is an unapplied schema proposal tested in local PGlite PostgreSQL. Supabase CLI migration creation failed twice with npm `ECOMPROMISED: Lock compromised`, including a fresh cache. It is deliberately stored outside `migrations` and must not be described as deployed. Generate a real migration using the working Supabase CLI, copy the reviewed SQL, run advisors/local migrations and obtain deployment approval.

Tables cover accounts, named membership/roles, subscriptions, notification IDs, usage summaries/ledger, invitations, locations and checkout claims. All have RLS enabled and client privileges revoked. Only service-role backend calls can mutate them; backend authenticates every user through Supabase and checks membership/capability. Transactional invoker functions lock accounts for quota, staff, locations and checkout claims. No SECURITY DEFINER shortcut is used.

The web portal supports creation of a named organization with country, industry and confirmed-email billing contact; staff invitation links with hashed tokens, seven-day expiry and email matching; role-based access and revocation; explicit named-seat limits; location creation with limits; usage display; invoice links and provider management portal. Invitation emails are not automatically sent. Owner approval is still needed for additional billing-contact management and self-service owner transfer.

## Consumer purchase status

Personal account/plan screen includes monthly/annual comparison, sign-in/sign-up, named free account creation, localized store offers, purchase initiation, cancellation/pending/error handling, restore, correct store management links and server verification after purchase/restore. Native business mode is consumption-only and does not direct users to an external checkout link.

Only mapped, approved, unexpired RevenueCat Apple/Google subscriptions can grant personal paid access. Client callbacks are not proof of payment. Refunds, unknown stores, sandbox-in-production and unverified grants are rejected. Canceling auto-renew retains access through paid-through expiry. Verified access has a maximum 24-hour cache window, bounded by expiry; unknown status cannot create a grant. RevenueCat notifications invalidate cached store access for involved users, including transfers, rather than granting from event fields. Sign-in, launch, foreground, account selection, purchase and restore refresh backend state. Automatic provider re-verification/reconciliation and a validated outage/grace policy still need sandbox evidence.

Business and personal accounts are separate ledgers; a user can hold both. The personal purchase screen warns/blocks plan loading when an active organization already covers use. Existing personal purchases are not canceled automatically. Account switching signs into the confirmed user ID before SDK purchase. RevenueCat transfer/restore behavior needs explicit dashboard configuration and cross-account device tests. Android replacement/proration selection and complete upgrade/downgrade device flows are not verified; use store management controls while these remain blocked.

## Business web billing and notifications

Stripe Billing was selected as a configurable implementation candidate for web-only organization checkout, retaining RevenueCat for consumer stores. Suitability in the merchant's country, tax registration, fees and invoicing requirements still requires owner/provider confirmation. No Stripe account or live product was created.

Backend accepts a plan key but resolves approved product and price from trusted configuration. A transactional account-level checkout claim plus Stripe idempotency prevents duplicate sessions. Existing active subscriptions use the provider management portal. A checkout redirect never grants access. Signed Stripe events require raw-body HMAC verification and a five-minute timestamp window; backend re-fetches the subscription and verifies product, amount, currency and account metadata before saving. Duplicate event IDs and older notification timestamps cannot overwrite newer state. Same-second event ordering and real provider delivery/retry behavior require sandbox testing. Refund events hold related subscriptions for manual review; a hold is not automatically cleared by a later renewal event.

Endpoints: `/api/billing?action=stripe-webhook`, `/api/billing?action=revenuecat-webhook`. Configure the RevenueCat authorization header and Stripe endpoint secret. Vercel handler disables body parsing and reads raw webhook streams; exact hosted raw-body delivery and signature verification are BLOCKED until a sandbox notification is delivered. Stripe API version must be pinned to the merchant's tested version. Cancellation, failed payment, renewal and plan changes are re-fetched through subscription events; incomplete/past-due/revoked status does not grant access. Portal/invoice routes require owner billing permission.

Business payment and business entitlement tables are implemented, but the legacy front-desk interpreter and the main native speech workflow are not yet fully migrated to the new account-metering path. Production legacy `/api/business?action=interpret` is blocked rather than allowing unmetered paid usage. Existing private tester service is not a production entitlement service. **This is a critical release blocker.**

## Metering and cost control

Metered `/api/billing?action=interpret` accepts only server-validated PCM WAV turns between 0.1 and 20 seconds, two supported languages and a UUID request ID. Customer seconds are the successful uploaded input duration rounded up once per turn; silence within a successful turn counts. Both speaking directions use the same account allowance. Replays consume nothing. Failed turns release the reservation; provider costs for partial failed calls are not assumed zero. Uploaded containers without a trustworthy server duration parser (current native M4A/browser WebM) are rejected by the paid route. Client duration claims cannot change quotas.

Reserve-before-provider accounting protects concurrent quotas. Duplicate IDs never call the provider again. Usage ledgers contain IDs, dates, duration and state, never audio/transcripts. Provider recognition seconds are stored separately. Warnings at 75/90/100%; quota rejection occurs before a new turn starts. Monthly quotas currently reset on the first UTC calendar day, including annual subscribers, and that rule is disclosed in the UI. Confirm whether launch should instead use a per-customer anniversary anchor before billing activation.

API cost accounting for translation tokens, synthesis, infrastructure, store fees, refunds, taxes and support is not complete. Stale reservations after process termination need a reconciliation job; they currently fail closed, never create extra allowance. Three hundred attempts/hour/account limits provider abuse, but distributed auth/IP rate limiting, abuse review, device/session registration, safe account deletion/retention and operational reconciliation jobs remain BLOCKED. No gross-margin claims are made.

## Shared-device privacy

Existing front-desk controls stop recording/playback, abort pending requests, reset typed input and clear in-memory visitor transcripts on New visitor/page exit. No customer account or visitor subscription is required. New native business screen selects authorized organization access; connecting that selection to metered recording and dedicated start/end device sessions remains incomplete. Device PIN/admin lock and timed idle-session clearing need implementation and real tablet testing. Existing browser interaction was not visually reverified because the browser tool failed to initialize its kernel assets.

## Validation evidence

Baseline: `npm test` initially passed 15 cases and the database worker crashed with a V8 out-of-memory error. Sequential test execution resolved that host-memory contention. Baseline mobile lint failed on a module-global purchase-ready mutation; this duplicate business purchase implementation was replaced with the consumption-only account screen. Baseline mobile secret scan failed with ENOENT because a mobile export was absent; the scan now explicitly reports BLOCKED (exit 2) if no export exists.

Commands run during implementation:

| Command | Evidence / exit status |
|---|---|
| `npm run test:billing` | 20 tests PASS, exit 0; unit/mocked HTTP and real local PGlite PostgreSQL, not provider sandbox purchases |
| `npm test` | Previous sequential run 32 tests PASS, exit 0; final expanded run recorded in follow-up verification below |
| `npm run typecheck` | PASS, exit 0 after new account screen |
| `npm run lint --prefix apps/mobile` | PASS after fixes; final rerun recorded below |
| `npm run check` | PASS, exit 0 |
| `npm run build:web` | PASS, exit 0; explicit static public files/assets and public catalogue only |
| `node --check api/billing.mjs` and new billing modules | PASS, exit 0 |
| `Get-Content billing.js -Raw \| node --input-type=module --check` | PASS, exit 0 |
| `npm run business:check` | Exit 0, prints only set/missing names; required billing settings missing |
| `npx --yes supabase@latest migration new avello_monetization` | BLOCKED, exit 1, npm ECOMPROMISED (two attempts) |
| `npm run check:secrets` without export | BLOCKED, explicit missing-export notice; native export scan recorded below |
| `eas whoami` | PASS, exit 0, existing Expo session |
| `eas build --platform all --profile preview --non-interactive --no-wait --freeze-credentials` | Android upload accepted and build started; command exit 1 because iOS internal signing credentials were unavailable |

Real Apple/Google sandbox purchases, restore/account-switching, pending payments, refunds, web checkout, hosted signed webhooks, Supabase migrations/RLS advisors, physical device/tablet testing and browser accessibility/responsive review: **BLOCKED / NOT VERIFIED**. Mock tests must not be used as substitutes.

## Mobile build status and owner steps

Expo project: `exsonlogistics/speakira`; bundle/package `com.speakira.interpreter`; iOS tablet support enabled. Android preview APK build started with ID `3cfc1f6e-a0fe-4d92-a2d0-e96c00ece93b`. Final cloud status is recorded below. No store submission was requested by the build command.

iOS internal build is BLOCKED by missing suitable signing credentials/provisioning. Run `eas credentials --platform ios` or `eas build --platform ios --profile preview` interactively in `apps/mobile`, authenticate to the authorized Apple Developer team and register test devices. Do not paste Apple credentials or private signing files into chat. Complete Apple's encryption declaration based on the shipped implementation. TestFlight requires a store-distribution build and submission configuration; that was not performed.

EAS preview environment had no public/sensitive variables configured. Set a reachable HTTPS speech backend and the public business URL; add RevenueCat public SDK keys only after the relevant apps/products are configured. A binary build is not evidence that speech or billing is connected.

## Official policy review — 2026-10-16

- Apple App Review Guidelines, 3.1 payment/enterprise/multiplatform rules: https://developer.apple.com/app-store/review/guidelines/
- Apple server notifications (page requires client documentation support; direct retrieval unavailable): https://developer.apple.com/documentation/appstoreservernotifications
- Google Payments policy: https://support.google.com/googleplay/android-developer/answer/9858738 and https://support.google.com/googleplay/android-developer/answer/10281818
- Google purchase verification/security: https://developer.android.com/google/play/billing/security
- RevenueCat lifecycle and webhook setup: https://www.revenuecat.com/docs/subscription-guidance/managing-subscriptions and https://www.revenuecat.com/docs/integrations/webhooks
- Stripe signatures, checkout and customer management: https://docs.stripe.com/webhooks , https://docs.stripe.com/api/checkout/sessions/create , https://docs.stripe.com/customer-management
- Supabase functions/RLS and changelog: https://supabase.com/docs/guides/database/functions , https://supabase.com/docs/guides/database/postgres/row-level-security , https://supabase.com/changelog (markdown index unsupported by web tool; HTML index reviewed)
- Expo signing: https://docs.expo.dev/app-signing/managed-credentials/
- Vercel raw body handling: https://vercel.com/kb/guide/how-do-i-get-the-raw-body-of-a-serverless-function

Scope: default iOS App Store and Google Play distribution; no regional external-purchase entitlement or alternative-billing program is assumed. Personal native purchases use the stores; organization staff access is consumption-only. Merchant eligibility, storefront-specific wording, tax/renewal/cancellation requirements and enterprise exceptions still need region-specific release review. No claim of blanket legal compliance is made.

## Deployment, rollback and operations

Deploy only a Vercel preview for review. Do not enable billing flags there until sandbox products, approved bindings and schema are configured. Production flags stay off. Roll back application changes by reverting the implementation commit and redeploying the prior known-good preview; do not drop financial/usage tables to roll back an application. Back up database state before the eventual migration.

Before launch, implement scheduled provider reconciliation, orphan-reservation review, alerts on webhook failures/provider timeouts/refund holds, duplicate checkout retries and quota anomalies. Do not log authorization headers, audio or transcript bodies. Audit Stripe and RevenueCat separately against the stored ledger. Resolve refund holds manually with evidence. Define retention/deletion policy that preserves required financial records while minimizing customer data. Obtain owner acceptance of the proposed catalogue and every unresolved commercial rule.

## Remaining release gates

1. Credentials, approved provider products and merchant/region/tax setup.
2. Generate/apply reviewed Supabase migration; run advisors and hosted tenant isolation tests.
3. Wire native M4A/browser WebM into trustworthy duration metering and migrate the actual interpreter UI to the centralized account service.
4. Sandbox lifecycle evidence for Apple, Google and Stripe; exact webhook raw-body verification on Vercel.
5. Provider outage/reconciliation, process-crash reservation recovery, API-cost ledger, distributed abuse limits and data retention/deletion.
6. Physical iPhone/Android/tablet tests, accessible browser review, registered shared-device sessions and iOS signing.

These are critical/unverified gates, so the production decision remains **NO-GO** even when a preview renders successfully.

## Final verification update

- `npm test`: **36/36 PASS**, exit 0, sequential execution (20 billing tests, 8 business tests, 8 provider tests).
- `npm run typecheck`, `npm run lint --prefix apps/mobile`, `npm run build:web`, `npm run check`: PASS, exit 0.
- `expo export --platform ios --platform android --output-dir D:\Speakira-native-export-20261016 --max-workers 1`: PASS, exit 0; both native Hermes bundles and four image assets generated. This is a bundle export, not an iOS signed binary.
- `node scripts/check-mobile-secrets.mjs D:\Speakira-native-export-20261016` run with access to D:: PASS, exit 0, seven native artifact files scanned; configured OpenAI key absent.
- Landing/business/billing asset references verified; all five original landing images preserved alongside the two added scenes.
- Android preview build `3cfc1f6e-a0fe-4d92-a2d0-e96c00ece93b`: FINISHED. APK: https://expo.dev/artifacts/eas/MCA_vrCc8OXrMlUwHA_FWIwLYMc8HFulLqVCdxIpo3g.apk . This initial preview snapshot has no EAS public business/provider variables configured; it is not a live-billing test.
- iOS installable binary: BLOCKED by internal signing/provisioning setup. No app store submission performed.
- Browser UI tool failed kernel initialization; responsive/accessibility visual interaction verification remains BLOCKED.

Production decision: **NO-GO**; the preview is suitable for reviewing the implemented UI and code while the critical release gates above remain open.

## Published review preview

GitHub implementation commit: 4c25f5f on codex/mobile-app. Vercel preview READY: https://speakira-translator-fcj9297io.vercel.app ; plan portal: https://speakira-translator-fcj9297io.vercel.app/billing.html . Expo preview profile now uses that public business URL. Server secrets are not embedded. A final Android build is requested with versionCode 2 so the latest profile/settings can be installed over the initial preview. iOS signing remains blocked.

## Final mobile build artifact

Android versionCode 2 build cfe73d5b-3686-448b-8802-0d4bb623e00d: FINISHED, built from commit 3865ac4 with the preview public business URL. Install APK: https://expo.dev/artifacts/eas/6BRpKLIFKMh6UgxqENXx8EB4cZ_R3dNB5y7wTbzHxIY.apk . Build details: https://expo.dev/accounts/exsonlogistics/projects/speakira/builds/cfe73d5b-3686-448b-8802-0d4bb623e00d . This supersedes the initial APK above. It does not enable billing or complete the missing provider/metering setup. iOS signing remains BLOCKED.

Changed files are recorded in Git commit 4c25f5f (37 files), 3865ac4 (preview environment/build configuration) and this final audit update. Main groups: api/billing.mjs; billing catalogue/verification/metering; billing.html/js/css; pending Supabase SQL; SubscriptionAccount and mobile navigation/Metro/EAS configuration; landing/business screens and new image assets; billing tests and secret/configuration checks; this audit and implementation plan.
# Provider update (2026-10-19)

The historical Supabase implementation described below is superseded. Speakira's current account and billing API uses Neon Postgres and the migration in `neon/migrations/0001_avello.sql`. The old SQL files remain as historical records and are not part of the active runtime.
