# Speakira Desktop and the four-module architecture

Date: 2026-10-28. Local engineering foundation; not a production release.

## Audit
- Existing npm/CommonJS root serves plain JavaScript web pages. Mobile: Expo 57 / React Native 0.86 / React 19 / TypeScript 6. No desktop, reusable WebRTC SFU/signaling, central Developer Dashboard or feature-flag service was found. Do not treat those requested services as existing integrations.
- Reuse api/business.mjs Neon identity and api/billing.mjs account membership, language allowlist, quota reservations, provider gateway and usage settlement. Existing apps/api/server.mjs is private test infrastructure, not a new desktop backend.
- Existing repository branch fix/speakira-auth-billing-entitlements has untracked agent skills, attachments and app.json; preserved. No reset, migration, deployment or provider call is required by this foundation.
- Node 24.14.0, npm 11.21.1, WebView2 156 present. Rust/Cargo not found in PATH or default cargo directory. VS Installer exists; vswhere found no installed x64 C++ workload. Native launch/NSIS/MSI cannot be certified here yet.

## Reference lock
Existing DESIGN-SYSTEM.md is the dominant visual source: Closer, violet owner/apricot guest, original and translated text, modest motion, explicit privacy. Mobile catalog.ts is reused. Refero craft-details and motion guides supply visible keyboard focus, quiet state changes and reduced-motion behavior. No landing-page redesign.

## Architecture

Current verification and remaining release blockers: [implementation report](IMPLEMENTATION-REPORT.md).

```mermaid
flowchart LR
 Desktop[Tauri 2 React TypeScript] --> Bridge[Rust scoped gateway / OS keyring]
 Mobile[Existing Expo app] --> API[Existing account / billing API]
 Web[Existing web clients] --> API
 Bridge --> API
 API --> Auth[Existing Neon identity and account membership]
 API --> Quota[Existing atomic quota reservation and settlement]
 Quota --> Gateway[Existing STT / translation / TTS gateway]
 API --> DB[(Existing Neon database)]
 Registry[Four-module registry / release hold] --> Desktop
 Registry --> Mobile
 Registry --> API
 Future[Future shared media / signaling plane for M2 M3 M4] -. disabled .-> API
```

1. Face-to-Face Translation: existing metered interpretation; new desktop capture and bilingual workspace.
2. Live Phone and Video Calls: disabled; PSTN and shared WebRTC services missing.
3. Meetings and Conferences: disabled; reuse future shared media plane, not duplicate it.
4. Live Video Conversations: separately disabled; same future media plane, distinct participant-language, interpretation-mode and entitlement policy.

## Implemented foundation
React desktop navigation, light/dark theme, resizable speaker panels and native windows, dual transcripts, selected-pair automatic/manual direction, bounded 18-second recording with silence completion, server-generated translated audio, output volume/device selection, interruption generation fencing, local camera preview, memory-only session history, floating captions, tray, foreground shortcut and notification command. No microphone starts automatically. Media stops on navigation/offline/background. Audio device changes apply at the next turn; Bluetooth uses OS routing. No microphone loopback is played.

Rust gateway only accepts named existing actions and one compile-time HTTPS origin (debug loopback allowed). No generic HTTP/shell/filesystem permission. The OS keyring optionally stores rotating account tokens; tokens never return to JavaScript. Captions window cannot invoke native account commands. Redirects, oversized responses and unknown actions are refused. No provider secret is bundled. The updater plugin and explicit check/install controls are wired. Development builds have no updater feed/key; signed channel configuration requires a public key, HTTPS channel feed and protected private signing key. Native signature verification and installation still require real-build testing.

## Run locally
Install Rust via rustup with MSVC toolchain, Visual Studio C++ Build Tools/Windows SDK and WebView2. Open a fresh developer terminal:
```powershell
cd 'C:\Users\harry\OneDrive\Documents\ChatGPT\Speakira'
npm --prefix apps/desktop ci
$env:AVELLO_API_ORIGIN = 'https://YOUR-EXISTING-SPEAKIRA-HOST'
npm --prefix apps/desktop run tauri -- dev
```
Use an existing personal/business account with interpretation access; backend must already have DATABASE_URL, OPENAI_API_KEY and AVELLO_METERED_SPEECH_ENABLED configured. Do not set provider keys in Vite or desktop environment files. Browser-only npm --prefix apps/desktop run dev is a truthful UI preview and cannot authenticate.

Local Windows packages: npm --prefix apps/desktop run tauri -- build --bundles nsis,msi. macOS requires a Mac: npm --prefix apps/desktop run tauri -- build --config src-tauri/tauri.macos.conf.json. CI is manual-only, validates Windows NSIS/MSI and a macOS application bundle, and publishes nothing. No native artifacts have yet been certified.

## Module 4 contracts and remaining implementation
modules.openapi.json documents the implemented read-only capability route and explicitly unimplemented media/session/dashboard contracts. module-4.DRAFT.sql is deliberately outside migration discovery, reuses existing account/user tables and denies all access pending policies. Do not apply it yet.

Developer Dashboard must eventually enforce independent global/internal-beta gates, exact language pair/provider allowlists, countries/plans/tester groups, stable percentage rollout, camera/mic/caption permissions, participant and duration caps, quota reservations, quality thresholds, audit/versioned changes and emergency shutdown. This foundation has no writable activation endpoint; toggles cannot bypass release hold.

### Milestones and release gates
- [x] Audit and existing gateway mapping; four-module plan and draft contracts.
- [x] Desktop source foundation and backend-held credential boundary.
- [ ] Rust compilation, app launch, keyring refresh/logout, tray and native window tests.
- [ ] Real provider/account test and quota reconciliation over desktop gateway.
- [ ] Real Windows camera/mic/speaker/headphones/Bluetooth/multi-monitor/accessibility tests.
- [ ] True streaming audio, continuous interpretation, acoustic echo/turn/latency quality validation.
- [ ] Shared media signaling/SFU/TURN, authenticated one-to-one/small-group sessions, secure invites, expiring scoped credentials.
- [ ] Participant-specific language changes, synchronized original/translated tracks, independent audio mix, interruption arbitration, reconnect and screen share.
- [ ] Opt-in transcripts/recording with unanimous participant consent, retention and delete policies.
- [ ] Developer Dashboard and backend policy enforcement, atomic media metering, session recovery and monitoring.
- [ ] Module 4 real Android/iOS/web media UI (mobile currently shows truthful unavailable module status only).
- [ ] Code signing/notarization and signed updater: choose dev/beta/production bundle IDs and feeds; provision certificate and TAURI_SIGNING_PRIVATE_KEY through protected CI, public key and HTTPS channel manifests; enable updater only after signature/rollback tests. No secrets or fake signing keys supplied.
- [ ] Threat model, privilege/ownership/cross-tenant tests, CSP/WebView2 permissions, device/translation-quality matrix, installer/update/rollback tests, release approvals.

Production activation: DISABLED. Internal live remote-video testing also requires explicit authorization. No automated retry of submitted paid turns; cancellation cannot reverse already incurred upstream usage. Translation currently uses completed turns, not simultaneous low-latency streaming. History is not persisted or recorded. No connection/production readiness is claimed until the listed evidence exists.

Official implementation references: [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/), [capability boundaries](https://v2.tauri.app/security/capabilities/), [global shortcuts](https://v2.tauri.app/plugin/global-shortcut/), [signed updater](https://v2.tauri.app/plugin/updater/). Current shortcut plugin requires Rust 1.90 or newer; Cargo declares that minimum.
