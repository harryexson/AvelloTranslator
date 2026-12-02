# Speakira Desktop implementation and verification — October 29, 2026

## Latest continuation (supersedes earlier prerequisite results below)

Recovered the desktop source from the retained safety stash onto `codex/desktop-production-foundation`. Rust stable 1.99.1 is now installed, npm dependencies restored, and Cargo.lock generated from crates.io. The latest TypeScript/Vite build passes (45 modules, 263.17 kB JavaScript). Native `cargo check` reached compilation and FAILED with `linker link.exe not found`. Visual Studio Build Tools exists but is incomplete. Its quiet modification exited 5007 because the process was not Windows-elevated; the subsequent UAC elevation attempt was canceled. No executable or installer was produced.

Additional source work: external-display fullscreen caption presentation with Escape/close controls; main-window always-on-top toggle; dedicated disabled remote-module workspaces; bounded in-memory diagnostic event codes that exclude transcripts, identities, tokens and device identifiers. Diagnostics are not uploaded. A hosted crash-reporting collector is not configured. These native features remain unverified until the C++ linker is installed and real hardware tests pass.

To unblock native compilation, open Visual Studio Installer as Administrator, modify **Build Tools 2022**, select **Desktop development with C++** and the Windows SDK, finish installation, and reopen PowerShell. Then run the local commands below. Do not treat frontend build success as a native application launch.

Updater recovery procedure: retain the prior signed installer and protected signing keys, stage updates on the beta feed, verify rejection of an invalid signature and interrupted downloads, then promote only after platform checks. If an update is faulty, stop serving it and issue a newly signed higher-version repair. Manual reinstall of a previously validated signed installer is the recovery path; automatic downgrade/rollback has not been implemented or tested. Preserve backend schema compatibility during any recovery.

## Outcome
Desktop foundation is implemented in source and its React/TypeScript production bundle builds. Native compilation, installation, launch and real-device translation are blocked by missing Rust/Cargo and Microsoft C++ build tools. This is not a production-ready release. No deployment, public activation, migration or CI release was performed.

## Repository audit
- npm repository with separate mobile and desktop package manifests and lockfiles; no additional database or backend introduced.
- Web: existing HTML/CSS/JavaScript and Node static server.
- Mobile: Expo, React Native and TypeScript in `apps/mobile`.
- Backend: existing Node handlers in `api`, translation provider orchestration in `apps/api`, Neon identity and existing Stripe/RevenueCat billing and quota enforcement.
- Shared contracts: billing catalogue/verification, business language codes and scenarios, and `packages/modules` capability registry/policy. Desktop language labels reuse the existing mobile catalogue.
- An uncommitted desktop foundation already existed at the start of this continuation; it was preserved and extended on `codex/speakira-desktop-foundation`.
- Node v24.14.0 and npm 11.21.1 available; WebView2 directory 156.0.4314.50 present. Rust/Cargo not found in PATH or the default user Cargo directory. `vswhere` found no matching C++ workload. Disk space recovered from roughly 173 MB to 2.4 GB before dependency installation; reserve substantially more space for native SDKs and Rust build output.

## Implemented source
- Tauri 2 / Rust native boundary and React/TypeScript/Vite desktop frontend, responsive navigation, resizable windows, two transcript panels, themes, session history and device settings.
- Microphone capture with silence-ended short turns, automatic detection within the selected language pair, translated audio, output-device selection, volume, interruption and stale-response fencing. Unsupported speaker routing reports an explicit error.
- Capture stops on interruption, navigation, device changes, offline/background transitions. Reconnection refreshes access without replaying paid turns.
- Tray menu, foreground shortcut, local camera preview, always-on-top caption window, notification command, and generated installer icons.
- Existing account sign-in and token refresh through Rust; optional Windows Credential Manager/macOS Keychain storage. Credentials are scoped by backend origin and do not enter JavaScript or localStorage. Only benign theme/volume/caption preferences persist in browser storage.
- Backend policy endpoint returns activated language codes; billing interpretation enforces the same allowlist before provider use. `AVELLO_FACE_TO_FACE_ENABLED=0` disables translation; absent `AVELLO_ENABLED_LANGUAGES` preserves existing languages, while an explicitly empty allowlist disables access. Deployment environment configuration is the current control source; a full writable Developer Dashboard is not implemented.
- Calls, conferences and live-video conversation modules remain disabled. The fourth module is present in shared navigation, architecture, draft API/schema documents and release milestones. There is no authenticated remote-media service to activate.
- Signed updater plugin and explicit check/install actions, gated channel-config generator, Windows NSIS/MSI configuration and macOS app/DMG configuration. A manual-only Windows/macOS validation workflow builds internal unsigned packages and publishes nothing.

## Actual validation
| Check | Result |
|---|---|
| Desktop dependency resolution and npm lockfile | PASS |
| Desktop `npm ci --no-audit --no-fund` | PASS, 72 packages installed |
| `npm run desktop:check` | PASS: `tsc --noEmit`, Vite 7.3.7, 40 modules transformed, 246.19 kB JS bundle |
| `npm run test:desktop` | PASS: 3 desktop tests plus 3 module/API tests |
| `npm test` | PASS: 59 tests, 0 failures |
| Tauri icon generation | PASS: ICO, ICNS and PNG assets generated |
| Development channel configuration | PASS; generates configuration only |
| `npm run desktop:build` | BLOCKED: Cargo metadata command cannot run because Cargo is missing |
| Public billing catalogue | HTTP 200, `authConfigured: true`, `speechEnabled: true`, using trusted system certificates |
| Public `/api/modules` | Returned non-JSON; required desktop policy is not available on the deployed backend |
| Browser UI preview | Vite preview started; in-app browser connection timed out; visual interaction not verified |
| Native app launch / real speech / Bluetooth / keychain / signing / updater | NOT TESTED |

The first frontend build exposed a missing Vite CSS type declaration; it was fixed before the successful build. Initial public HTTPS checks failed certificate-chain validation; Node's trusted system certificate store resolved that failure without disabling TLS verification.

## Local commands
First install Rust (MSVC toolchain), Visual Studio Build Tools with Desktop development with C++ and Windows SDK, using the official prerequisites: https://v2.tauri.app/start/prerequisites/. Open a fresh PowerShell session afterward.

```powershell
Set-Location 'C:\Users\harry\OneDrive\Documents\ChatGPT\Speakira'
npm --prefix apps/desktop ci
npm run desktop:check
npm run test:desktop
# Replace this with an approved backend that serves the new /api/modules policy.
$env:AVELLO_API_ORIGIN = 'https://YOUR-APPROVED-SPEAKIRA-BACKEND'
npm run desktop:dev
# Local Windows installers; does not publish:
npm --prefix apps/desktop run tauri -- build --bundles nsis,msi
```

For frontend-only preview: `npm --prefix apps/desktop run dev`. Authentication/native features require Tauri. Development native builds also permit a loopback HTTP backend. The existing hosted backend needs an approved deployment of the policy endpoint before desktop translation can be enabled there.

## Signing and release channels
Run `npm --prefix apps/desktop run release:configure -- development` to generate a development overlay. Beta/production require `AVELLO_UPDATER_PUBLIC_KEY`, `AVELLO_UPDATER_ENDPOINT` (HTTPS with the corresponding channel path segment), and `TAURI_SIGNING_PRIVATE_KEY` in a protected build environment. Never commit the private key or its password. `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is needed for an encrypted key.

After approval and configuration, invoke `npm --prefix apps/desktop run tauri -- build --config src-tauri/release.generated.json`. Development and beta have separate application identifiers. For macOS also pass `--config src-tauri/tauri.macos.conf.json`.

Windows Authenticode signing additionally requires a signing certificate in the build account's certificate store (or an approved signing service); configure `bundle.windows.certificateThumbprint`, `digestAlgorithm: sha256`, and the certificate vendor's timestamp URL in a protected Tauri overlay. macOS requires an Apple Developer ID certificate/identity and notarization credentials (`APPLE_SIGNING_IDENTITY`, and Apple API key credentials or Apple ID/app-specific password/team ID per Tauri's signing documentation). Updater signatures and platform code signing are separate requirements. No private signing material is configured here.

## Incomplete and release gates
True streaming STT/TTS, continuous interpretation, partial captions, synchronized remote original/translated audio, persistent consent-based transcripts, and Module 4 live video are NOT implemented. Existing translation is completed short-turn request/response. OS Bluetooth routing and native microphone permissions need device tests. History is memory-only. No WebRTC/SFU/TURN infrastructure was found to reuse; it must be selected and integrated once for modules 2–4. The draft schema is not a migration and must not be applied yet.

Before release: compile Rust and commit its lockfile, launch/sign in with real test accounts, validate subscription/quota denial, microphone denial and cancellation races, natural voice/latency quality, headset reconnects, multi-monitor captions, accessibility, secure invitations and tenant isolation for future video, installer/uninstaller behavior, signed update rejection and rollback, and macOS notarization. Public release and production activation require explicit approval after these checks pass.
