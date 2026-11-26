# Translation gateway (`gateway/`)

Status: **contract, router, breaker and tests implemented; no real provider adapter exists yet; not wired into `apps/api/server.mjs`.** Verified by 17 mocked unit tests only (no live provider, no audio).

## What it does
`TranslationGateway.plan()` returns eligible providers for `{source,target,mode,ctx}` and the reason every other provider was excluded. A provider is eligible only if it is: enabled; not deprecated; generally available (preview/restricted/unknown only with explicit `allowPreview`); declares the mode and direction; has a matching registry direction (same provider **and** model id) that `evaluateDirection()` allows for the audience, module, country, plan, cohort and mode; satisfies the request's data-region policy; under its spend limit; and has a non-open circuit breaker.

`translate()` tries candidates in priority order with bounded retries (`maxAttemptsPerProvider`=2, `maxAttempts`=4 by default, so failover stays reachable). Only `timeout`, `rate_limit`, `unavailable` are retried; `invalid_request` fails immediately without failover; `auth` skips to the next provider. One utterance is delivered by exactly one provider and a repeated `(sessionId, utteranceId)` is rejected. Failure messages to callers do not include provider detail. Region policy is never relaxed during failover.

## Adapter contract (`gateway/contract.mjs`)
Adapters declare `providerId, modelId, releaseStatus, modes, directions[], audioFormats, dataRegion, maxSessionSeconds (number|null=unknown)` and implement `health()` and `translateUtterance()`. No model ids, endpoints, prices or language lists are hardcoded in the gateway.

## Not done / limits
- No OpenAI/Google/Azure adapter: provider capabilities and model names are unverified (official docs not read this session). Do not add values from memory.
- Failover is per utterance. Mid-utterance switching for streaming sessions is **not** designed yet; it must not duplicate or drop speech.
- Spend is recorded by the caller (`recordSpend`); no cost model or persistence yet.
- State (breakers, delivered-utterance map, spend) is in memory per process; multi-instance deployment needs shared storage.
- Not integrated with entitlement or quota checks (separate work item).
