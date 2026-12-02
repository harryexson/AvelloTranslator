# Speakira regression test results

Passed locally: web build; mobile TypeScript check; desktop TypeScript/Vite build; all eight referenced web images present in `dist`; 40 billing tests before the branding pass; desktop and module policy unit tests before the branding pass.

Not tested: native Windows/macOS executable launch, Android/iOS store builds, physical audio/video hardware, provider quality, store sandbox purchases, production webhooks, domain cutover, and live four-module media sessions.

The full business suite has also encountered local PGlite WebAssembly memory exhaustion on this machine. This is recorded as an environment test blocker, not a branding regression.
