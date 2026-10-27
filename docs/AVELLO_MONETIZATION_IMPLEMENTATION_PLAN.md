# Implementation plan — 2026-10-16

**Provider update (2026-10-19):** The original Supabase assumption below has been replaced with Neon Postgres. Follow `BUSINESS-SETUP.md` and `neon/migrations/0001_avello.sql` for current database setup; the earlier SQL is inactive history.

Preserve the existing static website, Expo application, Supabase authentication and RevenueCat integration. Add the airport and restaurant assets without replacing current imagery. Never enable live prices, apply production migrations, or perform purchases during this work.

1. Record baseline checks and provider configuration without exposing values.
2. Add one typed catalogue for proposed prices, allowances, roles and disabled passes/add-ons.
3. Implement a backend entitlement service, Stripe web checkout and signed notifications, retaining RevenueCat verification for Apple/Google.
4. Add transactional database functions for tenant membership, seats, subscriptions and idempotent quota reservations. Keep deployment manual pending review.
5. Add a web plan/dashboard experience and mobile plan/recovery controls using verified backend state. Business web checkout must not appear as a mobile external-purchase link.
6. Add adversarial tests, run checks independently to avoid memory contention, and document mock/sandbox/live evidence and production blockers.

Scope boundary: unknown credentials, products, price approval, regional storefront eligibility and real-device purchase evidence remain release blockers. An incomplete purchase or metering path must stay disabled; a UI or passing mocked response is not a production validation.
