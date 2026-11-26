// Session lifecycle: authorize -> reserve (atomic, in the database) -> heartbeat/extend -> finish.
// An entitlement verdict is NOT a reservation; usage is reserved only by usage_session_start, under the account row lock.
import { getPlan } from '../billing/catalog.mjs';
import { evaluateEntitlement, publicMessage } from './evaluate.mjs';
import { loadEntitlementInput } from './loader.mjs';
import { usagePercent, crossedThresholds } from './notifications.mjs';
import { estimateSessionCost } from '../billing/cost.mjs';

const DB_DENIALS = [
  [/Interpretation allowance reached/, { check: 'usage', reason: 'allowance_exhausted' }],
  [/Concurrent session limit reached/, { check: 'concurrency', reason: 'concurrent_session_limit' }],
  [/Request rate exceeded/, { check: 'usage', reason: 'rate_limited' }],
];
const denied = (denials) => ({ ok: false, denials, message: publicMessage(denials) });

/**
 * After usage changes, record any newly crossed 75/90/100% thresholds (idempotent per account+period).
 * Returns { percent, newlyCrossed } where newlyCrossed are the thresholds to actually deliver (delivery itself
 * needs a push/email provider and is out of scope here). Never throws into the caller's main path.
 */
export async function markUsageNotifications(store, { accountId, periodStart, planMinutes }, now = Date.now()) {
  if (planMinutes == null) return { percent: 0, newlyCrossed: [] };
  let percent = 0; const newlyCrossed = [];
  try {
    const [u] = await store.select('billing_usage', { account_id: accountId, period_start: periodStart });
    percent = usagePercent(u?.used_seconds ?? 0, u?.reserved_seconds ?? 0, planMinutes);
    for (const t of crossedThresholds(percent)) {
      if (await store.rpc('usage_mark_notification', { account: accountId, window_start: periodStart, pct: t })) newlyCrossed.push(t);
    }
  } catch { /* notifications are best-effort; usage accounting already committed */ }
  return { percent, newlyCrossed };
}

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
    const notifications = await markUsageNotifications(store, { accountId: verdict.grant.chargeTo, periodStart: meta.window.start, planMinutes: plan.minutes }, now);
    return { ok: true, replay: false, sessionId, chargeTo: verdict.grant.chargeTo, leaseSeconds: lease, grant: verdict.grant, notifications };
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
    const notifications = await markUsageNotifications(store, { accountId: p.accountId, periodStart: sess.period_start, planMinutes: getPlan(input.subscription?.plan)?.minutes }, now);
    return { ...denied(verdict.denials), ended: true, session: ended, notifications };
  }
  const plan = getPlan(meta.plan);
  const r = await store.rpc('usage_session_heartbeat', { account: p.accountId, session_id: p.sessionId, extend: chunk, quota: plan.minutes * 60, lease_seconds: lease });
  const notifications = await markUsageNotifications(store, { accountId: p.accountId, periodStart: sess.period_start, planMinutes: plan.minutes }, now);
  return { ok: r.status === 'active', session: r, notifications, ...(r.status === 'quota_exhausted' ? { denials: [{ check: 'usage', reason: 'allowance_exhausted' }], message: publicMessage([{ check: 'usage' }]) } : {}) };
}

/**
 * Finish and settle. Optionally records a cost-ledger row for the provider work:
 *   p.cost = { provider, model, source, target, items:[{provider,model,unit,quantity}] }, opts.rates from parseRates().
 * Cost is estimated from configured rates only (0 + rated:false when unknown), never fabricated.
 */
export async function finishSession(store, p, opts = {}) {
  const now = opts.now ?? Date.now();
  const [sess] = await store.select('usage_sessions', { id: p.sessionId, account_id: p.accountId });
  if (!sess || sess.actor_id !== p.userId) return { ok: false, denials: [{ check: 'session', reason: 'session_not_found' }], message: 'Session not found.' };
  const session = await store.rpc('usage_session_finish', { account: p.accountId, session_id: p.sessionId, outcome: p.outcome === 'provider_failed' ? 'provider_failed' : 'completed', provider_duration: p.providerSeconds ?? null });
  let cost = null;
  if (p.cost && opts.rates) {
    const est = estimateSessionCost(opts.rates, p.cost.items ?? []);
    try {
      await store.rpc('usage_record_cost', {
        account: p.accountId, session_id: p.sessionId, module_name: sess.module, provider_name: p.cost.provider ?? 'unknown', model_name: p.cost.model ?? 'unknown',
        src: p.cost.source ?? null, tgt: p.cost.target ?? null, billable: session.consumed ?? 0, provider_duration: p.providerSeconds ?? null,
        cost_micros: est.micros, is_rated: est.rated, window_start: sess.period_start,
      });
      cost = est;
    } catch { cost = { ...est, recorded: false }; }
  }
  const notifications = p.planMinutes != null ? await markUsageNotifications(store, { accountId: p.accountId, periodStart: sess.period_start, planMinutes: p.planMinutes }, now) : { percent: 0, newlyCrossed: [] };
  return { ok: true, session, cost, notifications };
}

/** Settle lapsed sessions across all accounts (scheduled job). Returns the count settled. */
export async function sweepExpiredSessions(store, { maxRows = 500 } = {}) {
  return store.rpc('usage_sweep_expired', { max_rows: maxRows });
}

/** Read-only reconciliation of a workspace's period: billing_usage vs settled sessions vs legacy ledger. */
export async function reconcilePeriod(store, { accountId, periodStart }) {
  const report = await store.rpc('usage_reconcile', { account: accountId, window_start: periodStart });
  const billed = report.billing_used_seconds ?? 0;
  const accounted = (report.session_consumed_seconds ?? 0) + (report.ledger_customer_seconds ?? 0);
  return { ...report, accounted_seconds: accounted, drift_seconds: billed - accounted, balanced: billed === accounted };
}
