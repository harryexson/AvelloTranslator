import { validateCapabilities, RETRYABLE } from './contract.mjs';
import { CircuitBreaker } from './circuit.mjs';
import { evaluateDirection, directionsFor } from '../registry/languages.mjs';

export class GatewayError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * Provider-agnostic translation gateway.
 * Policy (explicit, never inferred):
 *  - Candidates = adapters that (a) declare the direction+mode, (b) have a registry direction that
 *    evaluateDirection() allows for this request, (c) are enabled, (d) have a closed/half-open breaker,
 *    (e) satisfy the request's data-region policy, (f) are under their spend limit.
 *  - Failover happens only BETWEEN utterances' attempts that produced no output for that utterance, and only
 *    to a provider that satisfies the same privacy policy. Sensitive audio is never rerouted outside policy.
 *  - A given utterance is delivered by exactly one provider: results from a failed attempt are discarded.
 *  - Retries are bounded (maxAttemptsPerProvider each, maxAttempts total, so failover is always reachable) and only for retryable error kinds.
 */
export class TranslationGateway {
  constructor({ directions, now = Date.now, maxAttempts = 4, maxAttemptsPerProvider = 2, breakerOptions = {} }) {
    this.directions = directions;
    this.now = now; this.maxAttempts = maxAttempts; this.maxAttemptsPerProvider = maxAttemptsPerProvider; this.breakerOptions = breakerOptions;
    this.adapters = new Map(); // key providerId -> {adapter, enabled, priority, spendLimitUsd, spentUsd, breaker}
    this.delivered = new Map(); // `${sessionId}:${utteranceId}` -> providerId (duplicate-delivery guard)
  }

  register(adapter, { enabled = false, priority = 100, spendLimitUsd = null } = {}) {
    const errs = validateCapabilities(adapter.capabilities);
    if (errs.length) throw new GatewayError('invalid_adapter', errs.join('; '));
    const id = adapter.capabilities.providerId;
    if (this.adapters.has(id)) throw new GatewayError('duplicate_adapter', id);
    this.adapters.set(id, { adapter, enabled, priority, spendLimitUsd, spentUsd: 0, breaker: new CircuitBreaker({ now: this.now, ...this.breakerOptions }) });
  }
  setEnabled(id, enabled) { this.#entry(id).enabled = enabled; }
  recordSpend(id, usd) { if (!(usd >= 0)) throw new GatewayError('invalid_spend', 'negative spend'); this.#entry(id).spentUsd += usd; }
  #entry(id) { const e = this.adapters.get(id); if (!e) throw new GatewayError('unknown_provider', id); return e; }

  /** Ordered, policy-filtered candidates with the reason every other provider was excluded. */
  plan({ source, target, mode, ctx, requireRegion = 'any', allowPreview = false }) {
    const candidates = []; const excluded = [];
    for (const [id, e] of this.adapters) {
      const c = e.adapter.capabilities; const why = (r) => excluded.push({ provider: id, reason: r });
      if (!e.enabled) { why('disabled'); continue; }
      if (c.releaseStatus === 'deprecated') { why('deprecated'); continue; }
      if ((c.releaseStatus === 'preview' || c.releaseStatus === 'restricted' || c.releaseStatus === 'unknown') && !allowPreview) { why('not_generally_available'); continue; }
      if (!c.modes.includes(mode)) { why('mode_not_declared'); continue; }
      if (!c.directions.some((d) => d.source === source && d.target === target)) { why('direction_not_declared'); continue; }
      const rec = directionsFor(this.directions, source, target).find((d) => d.provider === id && d.model === c.modelId);
      const verdict = evaluateDirection(rec, { ...ctx, mode });
      if (!verdict.allowed) { why(`registry:${verdict.reason}`); continue; }
      if (requireRegion !== 'any' && c.dataRegion !== requireRegion) { why('region_policy'); continue; }
      if (e.spendLimitUsd !== null && e.spentUsd >= e.spendLimitUsd) { why('spend_limit'); continue; }
      if (e.breaker.state === 'open') { why('circuit_open'); continue; }
      candidates.push({ id, priority: e.priority });
    }
    candidates.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    return { candidates: candidates.map((c) => c.id), excluded };
  }

  async translate(req) {
    const { sessionId, utteranceId, source, target, mode, ctx } = req;
    const key = `${sessionId}:${utteranceId}`;
    if (this.delivered.has(key)) throw new GatewayError('duplicate_utterance', 'utterance already delivered');
    const { candidates, excluded } = this.plan(req);
    if (candidates.length === 0) throw Object.assign(new GatewayError('no_provider', 'No eligible provider for this request.'), { excluded });
    let attempts = 0; const trail = [];
    for (const id of candidates) {
      const e = this.#entry(id); let here = 0;
      while (attempts < this.maxAttempts && here < this.maxAttemptsPerProvider && e.breaker.allow()) {
        attempts++; here++;
        try {
          const result = await e.adapter.translateUtterance({ sessionId, utteranceId, source, target, mode, audio: req.audio, text: req.text, signal: req.signal });
          e.breaker.success(); this.delivered.set(key, id);
          return { provider: id, model: e.adapter.capabilities.modelId, result, attempts, trail };
        } catch (err) {
          const kind = err?.kind ?? 'unavailable';
          trail.push({ provider: id, kind });
          if (kind === 'invalid_request') throw err; // caller error: do not retry or fail over
          e.breaker.failure();
          if (kind === 'auth') break; // credentials will not fix themselves: next provider
          if (!RETRYABLE.has(kind)) break;
        }
      }
      if (attempts >= this.maxAttempts) break;
    }
    throw Object.assign(new GatewayError('all_providers_failed', 'Translation is temporarily unavailable.'), { trail });
  }
}
