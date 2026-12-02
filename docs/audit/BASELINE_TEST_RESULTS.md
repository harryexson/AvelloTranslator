# Baseline and remediation test results

- Prior verified baseline: 59 default tests passed; web build passed. New translation tests: 8 contract tests plus 1 local WebSocket test passed. These are not external provider or real-device results.
- Full discovered-suite audit run: 80 tests, 80 passed, 0 failed, 0 skipped (28.4 seconds), including the real local WebSocket transport test and built web import checks.
- Subsequent billing remediation: `npm run test:billing`: 40 tests, 40 passed, 0 failed, 0 skipped (4.1 seconds). Includes environment boundaries and subscription-specific refund isolation. Mocked provider responses, not a Stripe sandbox transaction.
- `npm run typecheck`: passed after mobile workspace-history changes.
- `npm run desktop:check`: TypeScript and Vite frontend build passed after workspace transcript clearing. This is NOT a native executable build.
- `npm run test:desktop`: 4 desktop unit tests and 3 module policy tests passed.
- `git diff --check`: passed, with line-ending normalization warnings only.
- Mobile/desktop history isolation changes compile, but interactive account-switch and storage-race testing remains NOT TESTED. Legacy mobile history is retained locally but no longer loaded because ownership cannot be established.
- Node v22.23.5 and npm 11.21.1 observed. Cargo/Rust found; MSVC workload not found by vswhere.
- Native iOS/Android/Windows/macOS acceptance, cloud CI, Stripe sandbox purchase, store sandbox purchase, live model quality and latency: NOT TESTED in this audit pass.
- Test fixtures contain synthetic prices/credentials. They are not production Price IDs or evidence of provider approval.
