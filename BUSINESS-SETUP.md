# Speakira business accounts and Neon setup

Speakira stores business accounts, sessions, workspace data, subscriptions, and usage records in Neon Postgres. The API connects with the server-only `DATABASE_URL`; no Supabase project, key, or client is used.

## Connect a Neon project

1. Create a Neon project and copy its pooled connection string from the Connect dialog.
2. Set that connection string as `DATABASE_URL` in the local `.env` and in the Vercel Preview environment. Keep it server-only; never prefix it with `EXPO_PUBLIC_`.
3. Apply the schema with `npm run db:migrate` locally, or run `neon/migrations/0001_avello.sql` in Neon SQL Editor.
4. Redeploy the Preview so business and billing APIs read the new configuration.

The app uses email and password accounts stored in Neon. Passwords are salted and hashed with scrypt; browser sessions use HttpOnly cookies and native sessions use secure storage. Password recovery needs an email delivery provider and is disabled until one is configured.

Signup, business workspace creation, and billing account creation require `DATABASE_URL` and the schema migration to be configured for the same Neon branch. `npm run db:migrate` is safe to repeat for this schema.

Business billing remains gated until Stripe test products, webhook credentials, and approved product bindings are configured. Personal billing remains gated until Apple/Google products are connected to RevenueCat and approved product bindings are configured. The migration creates subscription and usage tables but does not grant paid access. Follow [BILLING-TEST-SETUP.md](BILLING-TEST-SETUP.md) to configure sandbox testing.
