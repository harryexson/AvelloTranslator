// Session lifecycle: authorize -> reserve (atomic, in the database) -> heartbeat/extend -> finish.
// An entitlement verdict is NOT a reservation; usage is reserved only by usage_session_start, under the account row lock.
import { getPlan } from '../billing/catalog.mjs';
import { evaluateEntitlement, publicMessage } from './evaluate.mjs';
import { loadEntitlementInput } from './loader.mjs';

const DB_DENIALS = [
  [/Interpretation allowance reached/, { check: 'usage', reason: 'allowance_exhausted' }],
  [/Concurrent session limit reached/, { check: 'concurrency', reason: 'concurrent_session_limit' }],
  [/Request rate exceeded/, { check: 'usage', reason: 'rate_limited' }],
];
const denied = (denials) => ({ ok: false, denials, message: publicMessage(denials) });

export async function startSession(store, p, opts = {}) {
  const now = opts.now ?? Date.now();
  const chunk = opts.chunkSeconds ?? 60, lease = opts.leaseSeconds ?? 30;
  // Idempotent replay: the same request id returns the same session without re-counting it against concurrency.
  if (p.accountId && p.requestId) {
    const [existing] = await store.select('usage_sessions', { account_id: p.accountId, request_id: p.requestId });
    if (existing && existing.actor_id === p.userId) return { ok: true, replay: true, sessionId: existing.id, status: existing.status };
  }
  const { input, meta } = await loadEntitlementInput(store, p, { now, billing: opts.billing });
  const verdict = evaluateEntitlement(input, { now, planEntitlements: opts.planEntitlements });
  if (!verdict.allowed) return denied(verdict.denials);
  const plan = getPlan(verdict.grant.plan);
  try {
    const sessionId = await store.rpc('usage_session_start', {
      account: verdict.grant.chargeTo, request: p.requestId, actor_id: p.userId, module_name: p.module, window_start: meta.window.start,
      quota: plan.minutes * 60, chunk: Math.min(chunk, verdict.grant.maxSeconds), max_concurrent: verdict.grant.entitlements.concurrentSessions, lease_seconds: lease,
    });
    return { ok: true, replay: false, sessionId, chargeTo: verdict.grant.chargeTo, leaseSeconds: lease, grant: verdict.grant };
  } catch (err) {
    const hit = DB_DENIALS.find(([re]) => re.test(err?.message ?? ''));
    if (hit) return denied([hit[1]]);
    throw err;
  }
}

/** Re-evaluates entitlement before extending, so a kill switch, suspension, revoked membership or lapsed plan ends the session. */
export async function heartbeatSession(store, p, opts = {}) {
  const now = opts.now ?? Date.now();
  const chunk = opts.chunkSeconds ?? 60, lease = opts.leaseSeconds ?? 30;
  const [sess] = await store.select('usage_sessions', { id: p.sessionId, account_id: p.accountId });
  if (!sess || sess.actor_id !== p.userId) return { ok: false, denials: [{ check: 'session', reason: 'session_not_found' }], message: 'Session not found.' };
  const { input, meta } = await loadEntitlementInput(store, { ...p, module: sess.module }, { now, billing: opts.billing });
  const verdict = evaluateEntitlement(input, { now, planEntitlements: opts.planEntitlements, ignoreChecks: ['usage', 'concurrency'] });
  if (!verdict.allowed) {
    const ended = await store.rpc('usage_session_finish', { account: p.accountId, session_id: p.sessionId, outcome: 'completed' });
    return { ...denied(verdict.denials), ended: true, session: ended };
  }
  const plan = getPlan(meta.plan);
  const r = await store.rpc('usage_session_heartbeat', { account: p.accountId, session_id: p.sessionId, extend: chunk, quota: plan.minutes * 60, lease_seconds: lease });
  return { ok: r.status === 'active', session: r, ...(r.status === 'quota_exhausted' ? { denials: [{ check: 'usage', reason: 'allowance_exhausted' }], message: publicMessage([{ check: 'usage' }]) } : {}) };
}

export async function finishSession(store, p) {
  const [sess] = await store.select('usage_sessions', { id: p.sessionId, account_id: p.accountId });
  if (!sess || sess.actor_id !== p.userId) return { ok: false, denials: [{ check: 'session', reason: 'session_not_found' }], message: 'Session not found.' };
  const session = await store.rpc('usage_session_finish', { account: p.accountId, session_id: p.sessionId, outcome: p.outcome === 'provider_failed' ? 'provider_failed' : 'completed', provider_duration: p.providerSeconds ?? null });
  return { ok: true, session };
}
