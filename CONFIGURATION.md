# Speakira configuration

Speakira's business and billing APIs use Neon Postgres through Neon's serverless driver. They do not call Supabase. `DATABASE_URL` must contain the pooled Neon connection string and must remain a server-only secret.

## Local development

Copy `.env.example` to `.env` if needed, then set `DATABASE_URL` to the pooled URL shown in the Neon console. Apply the database schema with `npm run db:migrate`. Do not add the URL to an `EXPO_PUBLIC_*` variable or paste it in chat.

Database-backed sign-up, business workspaces, and billing accounts require `DATABASE_URL` to be set to the pooled Neon connection string and the migration to be applied. Password recovery also requires an email delivery provider; account creation and sign-in work without email delivery.

## Vercel Preview

Add `DATABASE_URL` as a sensitive Preview environment variable to the linked `speakira-translator` project, then redeploy the Preview. The database migration must be applied to the same Neon branch. The OpenAI key stays server-side as `OPENAI_API_KEY`.

Store and business subscriptions remain disabled until the provider keys, sandbox products, approved product bindings, and verified webhook configuration are in place. The Neon migration stores plan and usage state but never grants a paid entitlement by itself. See [BILLING-TEST-SETUP.md](BILLING-TEST-SETUP.md) for the test-mode checklist.
