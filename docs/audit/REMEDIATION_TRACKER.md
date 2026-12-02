# Remediation tracker

| ID | Severity | Scope/location | Observed / expected / cause | Actual remediation | Evidence | Status / risk |
|---|---|---|---|---|---|---|
| BILL-001 | P0 | Backend `api/billing.mjs:stripe` | Test bindings could call Stripe with a live key; mode was not validated before requests | Shared key/environment guard in `billing/stripe-environment.mjs`, also reflected by checkout readiness | 38 billing tests pass, including no provider request for live key in Preview | REMEDIATED locally; not deployed |
| WEB-001 | P1 | Web build, billing imports | Missing access-presentation file prevents billing page execution | Prior pending fix retained; dependency copied and locally served | Build dependency regression test | REMEDIATED locally; live site not rechecked this pass |
| BILL-002 | P1 | `business.js:refresh` | Refresh read stale local state rather than reconciling completed checkout | Prior fix calls refresh-access before reload | Backend refresh tests; browser E2E pending | PARTIAL |
| CI-001 | P1 | Root package/CI | Default tests omit control-plane, entitlement and streaming suites | Added discovered-suite audit runner and PR validation workflow | 80/80 discovered tests passed | REMEDIATED locally; remote CI untested |
| STREAM-001 | P1 | `packages/translation/gateway.mjs` | Reservation callbacks not wired to durable ledger or public authenticated session API | Adapter/contract tests present; implementation incomplete | Local tests only | MISSING integration |
| MEDIA-001 | P1 | Modules 2–4 | Screens and policy metadata do not provide calls/rooms/video | None; retain production hold | Repository inspection | MISSING |
| DESK-001 | P1 | Native desktop | No validated executable/installer | None; prerequisite documented | vswhere C++ workload absent | BLOCKED |
| PRIV-001 | P1 | Mobile App.tsx / desktop App.tsx | Mobile used a device-wide history key; desktop retained turns on account switching | Mobile keys now use personal workspace IDs, hides history on disconnect/switch and fences stale storage completions; desktop clears turns, draft, media and floating captions on account changes | Mobile typecheck and desktop frontend build pass | PARTIAL: interactive device tests pending; legacy unowned mobile history remains stored but inaccessible |
| BILL-003 | P1 | Stripe trial/refund lifecycle | Refund PATCH targeted every subscription for the same customer | Verified invoice resolves exact subscription, customer and environment before hold; ambiguous mappings return 503 without mutation | 40/40 billing tests including shared-customer isolation | PARTIAL: modern charge events without invoice require payment-to-invoice resolver; durable refund review/idempotency and repeated-trial eligibility still incomplete |
| OPS-001 | P1 | Production release | Provider quality, store sandbox, real-device, restore and signing evidence absent | Honest gates maintained | Readiness documents | BLOCKED |

Retain issue IDs across sessions. A local remediation is not a deployed fix. Add exact regression evidence before closing an issue.
