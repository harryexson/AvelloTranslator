// Per-provider circuit breaker with an injectable clock (deterministic tests).
export class CircuitBreaker {
  constructor({ failureThreshold = 5, windowMs = 30_000, cooldownMs = 15_000, now = Date.now } = {}) {
    Object.assign(this, { failureThreshold, windowMs, cooldownMs, now });
    this.failures = []; this.openedAt = null; this.probing = false;
  }
  get state() {
    if (this.openedAt === null) return 'closed';
    return this.now() - this.openedAt >= this.cooldownMs ? 'half_open' : 'open';
  }
  /** Returns true if a request may proceed. In half-open, exactly one probe is admitted. */
  allow() {
    const s = this.state;
    if (s === 'closed') return true;
    if (s === 'half_open' && !this.probing) { this.probing = true; return true; }
    return false;
  }
  success() { this.failures = []; this.openedAt = null; this.probing = false; }
  failure() {
    const t = this.now();
    this.probing = false;
    if (this.openedAt !== null) { this.openedAt = t; return; } // failed probe re-opens
    this.failures = this.failures.filter((f) => t - f < this.windowMs); this.failures.push(t);
    if (this.failures.length >= this.failureThreshold) this.openedAt = t;
  }
}
