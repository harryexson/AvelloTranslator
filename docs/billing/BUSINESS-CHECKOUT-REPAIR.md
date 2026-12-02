# Business checkout repair — November 5, 2026

## Confirmed live blockers

- Public billing catalog returns HTTP 200, authConfigured=true, businessCheckoutEnabled=false, purchasesEnabled=false.
- /billing/access-presentation.mjs returns HTTP 404 while billing.js imports it. This prevents browser module evaluation and plan rendering.
- No production configuration, customer subscription, price, or deployment changed during this repair.

## Source fixes

- Include the missing dependency in the public build and local server allowlist.
- Business refresh now calls authenticated refresh-access, which reconciles Stripe checkout/subscription state, then reloads the workspace.
- Billing links carry the selected organization; the billing page selects only matching authorized accounts.
- Account switching refreshes plan controls. Owners can open Stripe management even when the subscription is inactive, to resolve billing problems.

## Validation

Web build and browser-module syntax checks pass. Billing tests: 37 passed, 0 failed (provider fixtures and local database; not real Stripe purchases). A built-import regression test checks both business and billing dependency graphs.

## Still required

Verify the existing Stripe account, test secret, webhook secret, API version, public return origin, and approved monthly Price ID bindings before enabling sandbox checkout. Preserve Starter $49/500 minutes/3 staff/1 location, Growth $99/1200/10/1, Scale $249/3000/30/3, and the existing 14-day trial rules. Do not invent or replace provider IDs.

Deploy only after approval, then complete a real Stripe sandbox checkout and verified webhook/refresh round trip. Store purchase sandbox, real-device testing, reconciliation operations, cross-client workspace privacy, and operational modules 2–4 remain incomplete. The complete master-prompt system is not production-ready.
