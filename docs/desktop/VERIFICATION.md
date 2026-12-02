# Desktop verification — 2026-10-28

Historical evidence below. Current results and the MSVC linker blocker are recorded in [IMPLEMENTATION-REPORT.md](IMPLEMENTATION-REPORT.md).

Branch: codex/speakira-desktop-foundation. No deployment, push, DB migration, live provider call or recording was performed.

## Actual command results
- npm --prefix apps/desktop install --no-audit --no-fund: FAILED, ENOSPC while fetching Vite. No lockfile or installed desktop dependencies; do not claim a reproducible desktop build yet.
- npm run desktop:check: FAILED, tsc not found because dependency installation failed.
- npm run test:desktop: PASS, 2 interruption/response tests + 3 four-module gate/API tests, 0 failures.
- npm --prefix apps/mobile run typecheck: PASS, tsc --noEmit exit 0.
- npm test: FAILED, 51 passed / 4 failed at resource exhaustion. V8 fatal process out of memory in existing billing/business suites; two Neon PGlite tests could not allocate Wasm memory. This is not a clean full regression pass.
- git diff --check: PASS.
- Windows prerequisites: Node v24.14.0, npm 11.21.1 and WebView2 156.0.4314.50 found. Rust/Cargo missing. vswhere reported no matching C++ x64 workload. Native Tauri build/launch, installer and actual backend connection: NOT TESTED.
- Resource check after failed install: about 11 MB free disk, 728 MB free physical / 535 MB free virtual memory.

## Resume validation
1. Free disk and memory; install Rust MSVC toolchain and C++ Build Tools / Windows SDK.
2. npm --prefix apps/desktop install; commit resulting package-lock.json after dependency review.
3. npm run desktop:check; npm run test:desktop; npm --prefix apps/mobile run typecheck; npm test.
4. Set AVELLO_API_ORIGIN to the existing approved backend, run npm run desktop:dev; test native sign-in, OS credential storage, refresh/revoke, real account quota, recording and dual captions.
5. Verify permission denial, interruption during permission/recording/network/playback, speaker/camera changes, disconnect, backgrounding and native close with captions open. Verify no late response plays and no capture continues after leaving the workspace.
6. Test real Windows/WebView2 camera/mic, audio quality and latency, Bluetooth/headphones, multiple monitors and screen readers. Collect p50/p95 timings before any low-latency claim.
7. Compile Rust and test Windows/macOS installers and signing/updater channels. Complete Module 4 media/policy milestones in README before activation.

Source completion is partial. All remote modules and writable activation controls stay disabled. Production readiness: HOLD.

Final lightweight recheck: desktop TypeScript syntax (6 source files), mobile tsc --noEmit, root npm run check, configured-secret scan (29 new foundation files), and git diff --check passed. This is not a dependency-resolved desktop typecheck or native build.
