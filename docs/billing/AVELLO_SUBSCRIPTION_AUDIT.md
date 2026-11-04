# Subscription audit — November 4, 2026

Existing implementation: Neon identity (`api/neon.mjs`), shared consumer/business billing workspaces (`api/billing.mjs`), Stripe business verification and RevenueCat personal verification (`billing/verification.mjs`), atomic reservations and settlement (`neon/migrations/0001_avello.sql`). Mobile uses react-native-purchases through the existing native adapter. No replacement identity or payment system is introduced.

Public billing and personal pages returned HTTP 200. Public catalog reported business checkout=false and purchases=false. Provider catalogs and customer records have not been directly verified in this audit; Stripe Price IDs and Apple/Google products remain UNVERIFIED. Store sandbox purchases are NOT TESTED.

Migration 0004 creates personal workspaces automatically and preserves existing subscriptions; it remains unapplied to production. Free is resolved by the server rather than a fabricated paid subscription. The mobile workspace list now includes both kinds under one identity, and purchase eligibility follows the selected workspace.

Remaining gaps: complete entitlement presentation across clients, workspace-scoped saved transcripts, reconciliation scheduling and monitoring, independent provider catalog verification, store sandbox lifecycle evidence, and physical-device purchase testing. Remote modules remain on release hold.
