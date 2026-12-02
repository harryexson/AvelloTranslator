# Refund isolation remediation

The prior `charge.refunded` handler updated every Stripe subscription with the same customer ID. A customer associated with more than one subscription could lose unrelated workspace access.

The local handler now requires a signed event with a matching billing mode, retrieves its invoice from Stripe, verifies customer and mode, and scopes the database hold by external subscription ID, customer ID, channel and environment. It preserves the existing review-required hold behavior without changing prices or canceling subscriptions at Stripe.

Regression evidence: billing suite 40/40 passed. Synthetic events prove the second subscription under the same customer stays untouched; missing invoice, mismatched customer and mismatched environment produce no subscription mutation.

This is a containment fix, not complete refund lifecycle certification. Charge events without an invoice reference currently return 503 for retry/review. Add a verified payment-to-invoice resolver for modern API versions, durable review records, and event ordering/idempotency before production certification. Partial-refund policy remains unchanged and needs business review. No live webhook or customer record was changed.

References consulted: [Stripe invoice object](https://docs.stripe.com/api/invoices/object), [invoice payment lookup](https://docs.stripe.com/api/invoice-payment/list), and [legacy invoice schema](https://docs.stripe.com/api/invoices/object?api-version=2024-10-28.acacia). Validate the configured API version with real test-mode fixtures before deployment.
