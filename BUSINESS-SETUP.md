# Avello Business activation

The landing-page business section, account website, protected speech API, and native store purchase screen are implemented. Live activation needs the Supabase project, its schema, and the RevenueCat / Apple / Google products. Until those are connected, signup is visibly unavailable and translation fails closed. The existing sample web preview remains separate.

## 1. Supabase

1. Apply `supabase/migrations/202610160001_business_workspaces.sql` to the chosen project using its SQL editor or the normal migration workflow. The schema was exercised in an embedded PostgreSQL integration test, including RLS and quota restrictions; the actual Supabase project still needs verification after application.
2. Keep email confirmation enabled. Configure SMTP, signup abuse protection and Auth rate limits for launch.
3. Set the Auth Site URL to the business website origin. Add its `/business.html` and `/business.html?action=reset` URLs to allowed redirects. Confirmation returns users to the business website, where they sign in. Password recovery is handled by the business page.
4. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. The publishable key is used with the verified user's token for workspace RLS. The service key is used only for atomic usage reservation.
5. Company account owners can access their own workspace from multiple devices. This version does not create staff invitations or separate employee roles. Keep individual staff provisioning as a separate feature before advertising it.

## 2. Apple / Google and RevenueCat

1. Create the agreed recurring business subscription products in App Store Connect and Google Play Console. Pricing, billing periods, product IDs, and allowances must be selected by the business owner; the app does not invent prices.
2. Connect the Avello Apple and Google apps to RevenueCat using the respective store credentials. Complete required agreements, tax/banking setup, product metadata and store testing configuration.
3. Create entitlement `avello_business`. Attach the Apple and Google business products to it.
4. Create offering `business` with the relevant store packages. The native app fetches this offering and uses localized store prices. Change `EXPO_PUBLIC_REVENUECAT_BUSINESS_OFFERING` if a different offering identifier is selected.
5. Use RevenueCat's **Keep with original App User ID** restore behavior for these business accounts. The app signs into RevenueCat with the immutable verified Supabase user UUID before loading products, purchasing, or restoring. Do not grant the entitlement using client flags or user metadata.
6. Set `REVENUECAT_SECRET_API_KEY` server-side. The API requests that authenticated user's RevenueCat subscriber record on each protected turn, checks the subscription product's store and expiry, and rejects expired, refunded and non-store grants. Cancellation retains access until expiry.
7. Set the per-app **public** SDK keys in `EXPO_PUBLIC_REVENUECAT_APPLE_KEY` and `EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY`. Never put the RevenueCat secret key in a public variable.
8. For sandbox testing only, set `AVELLO_BUSINESS_ALLOW_SANDBOX=1` on a non-production backend. Production deployments always reject sandbox entitlements.
9. Build an Expo development / store test build. Expo Go can show the screen but real purchases are deliberately disabled there. Verify purchase, restore, expiration, refund and cross-device access using store sandbox accounts before release.

## 3. Website and speech service

- Set `OPENAI_API_KEY` server-side. The existing recognition / translation / speech model overrides are reused.
- Set `AVELLO_BUSINESS_ORIGIN` to the chosen business website origin (no trailing slash), and `EXPO_PUBLIC_BUSINESS_URL` to the same origin in the mobile build.
- Configure `AVELLO_APP_STORE_URL` and `AVELLO_GOOGLE_PLAY_URL` only after the real app listings exist. Missing store links are explained rather than replaced with fake checkout buttons.
- `AVELLO_BUSINESS_DAILY_TURNS` defaults to an operational guard of 1000 attempted turns per organization per UTC database day. It is not advertised as a subscription allowance. Failed attempts still count. Choose the commercial allowance before launch.
- Add the server settings to the linked Vercel project environment, deploy, and verify `/api/business?action=config`. That endpoint returns only readiness flags, supported language codes, scenarios and public store links.
- On the web, auth tokens are held in HttpOnly, SameSite cookies. Native sessions are stored in Expo SecureStore. Password recovery tokens are removed immediately from the URL and kept only in memory for the reset.
- Visitor audio is recorded only after tapping a microphone, with a 20-second cap. Temporary microphone tracks stop on finish, cancel or backgrounding. Transcripts stay only in the page's memory unless explicitly downloaded. New visitor clears the current conversation and cancels in-flight work.

## Acceptance checks after live configuration

1. Register two company accounts and confirm both emails. Create one workspace for each.
2. Confirm one account cannot query or update the other's workspace, and cannot reserve usage directly through the Data API.
3. Subscribe in an Apple sandbox / Google license-testing build. Sign into the website with the same company account; access must activate after refresh.
4. Verify an unsubscribed account cannot invoke speech. Verify expiry / refund removes access. A canceled subscription remains usable until its expiry.
5. On desktop and tablet browsers, test microphone permission denial, tap-to-start / tap-to-finish, typed translation, audio replay, language swapping, face-to-face view and New visitor while a request is pending.
6. Restore on another device using the same account. Confirm no access is transferred to another company account.

Run `npm test`, `npm run typecheck`, and `npm run build:web` locally. `npm run business:check` reports configuration presence without printing keys.
