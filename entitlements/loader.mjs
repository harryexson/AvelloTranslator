// Loads the facts evaluateEntitlement() needs from the database, server-side only. Nothing here comes from the client
// except the identifiers being asked about (account, module, languages), and each is re-verified against stored rows.
import { monthWindow } from '../billing/catalog.mjs';
import { isEntitled } from '../billing/verification.mjs';

/** Store interface: { select(table, {col: value}) -> rows[], rpc(name, args) -> result }. */
export class StoreError extends Error { constructor(message, status = 503) { super(message); this.status = status; } }

/** PostgREST (Supabase) implementation. Service-role key stays server-side and is never put in error text. */
export function createPostgrestStore({ url, serviceKey, fetcher = fetch }) {
  if (!url || !serviceKey) throw new StoreError('Database is not configured.');
  const base = url.replace(/\/$/, '') + '/rest/v1/';
  async function call(path, init = {}) {
    let r;
    try {
      r = await fetcher(base + path, { ...init, headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    } catch { throw new StoreError('Database unavailable.'); }
    const text = await r.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
    if (!r.ok) throw new StoreError(typeof data?.message === 'string' ? data.message : 'Database request failed.', r.status >= 500 ? 503 : r.status);
    return data;
  }
  return {
    select: (table, filters = {}) => {
      const q = Object.entries(filters).map(([k, v]) => `${encodeURIComponent(k)}=eq.${encodeURIComponent(v)}`).join('&');
      return call(`${encodeURIComponent(table)}${q ? '?' + q : ''}`);
    },
    rpc: (name, args) => call(`rpc/${encodeURIComponent(name)}`, { method: 'POST', body: JSON.stringify(args) }),
  };
}

const iso = (v) => (v instanceof Date ? v.toISOString() : v);
const norm = (row) => (row ? Object.fromEntries(Object.entries(row).map(([k, v]) => [k, iso(v)])) : row);

export function rowToModuleConfig(r) {
  if (!r) return null;
  return {
    module: r.module, stage: r.stage, killSwitch: r.kill_switch, suspendedFrom: r.suspended_from, rolloutPercent: r.rollout_percent,
    testers: r.testers ?? [], platforms: r.platforms ?? [], minClientVersion: r.min_client_version ?? {}, countries: r.countries ?? [],
    gates: r.gates ?? {}, approvedBy: r.approved_by,
  };
}
export function rowToDirection(r) {
  return {
    source: r.source, target: r.target, provider: r.provider, model: r.model, status: r.status, suspendedFrom: r.suspended_from ?? undefined,
    modes: r.modes ?? [], evidence: r.evidence ?? [], approvedBy: r.approved_by,
    scope: { modules: r.scope_modules ?? [], countries: r.scope_countries ?? [], plans: r.scope_plans ?? [], cohorts: r.scope_cohorts ?? [] },
  };
}

/**
 * Builds the input for evaluateEntitlement().
 * p: { accountId, userId, module, source, target, mode, platform, clientVersion, country, audience, cohort, providersEligible, requestedSeconds }
 * billing: { enabled, env, vercelEnv } mirrors api/billing.mjs `active()`: billing disabled or an environment mismatch means a paid row is not honoured.
 * Policy carried over from api/billing.mjs: a consumer whose paid subscription is not currently entitled falls back to the Free plan;
 * a business account has no fallback.
 */
export async function loadEntitlementInput(store, p, { now = Date.now(), billing = {} } = {}) {
  const sel = async (t, f) => (await store.select(t, f)).map(norm);
  const [account] = p.accountId ? await sel('billing_accounts', { id: p.accountId }) : [];
  const window = monthWindow(now);
  const identity = { userId: p.userId, authenticated: Boolean(p.userId) };
  const [moduleRows, dirRows] = await Promise.all([sel('module_config', { module: p.module }), sel('language_directions', { source: p.source, target: p.target })]);
  const moduleConfig = rowToModuleConfig(moduleRows[0]);
  const providers = { eligibleCount: Number(p.providersEligible ?? 0) };
  const want = { module: p.module };
  const common = {
    identity, want, providers,
    module: { config: moduleConfig, ctx: { userId: p.userId, audience: p.audience ?? 'public', platform: p.platform, clientVersion: p.clientVersion, country: p.country } },
  };
  if (!account) return { input: { ...common, workspace: null, membership: null, subscription: null, language: { directions: [], ctx: {} }, usage: undefined, concurrency: undefined }, meta: { window, plan: null } };

  const workspace = { id: account.id, type: account.kind === 'consumer' ? 'personal' : 'organization', ownerId: account.owner_id };
  const [memberRows, subRows, usageRows, active] = await Promise.all([
    sel('billing_members', { account_id: account.id, user_id: p.userId ?? '00000000-0000-0000-0000-000000000000' }),
    sel('billing_subscriptions', { account_id: account.id }),
    sel('billing_usage', { account_id: account.id, period_start: window.start }),
    store.rpc('usage_active_sessions', { account: account.id }),
  ]);
  const m = memberRows[0];
  const membership = m ? { workspaceId: m.account_id, role: m.role, revokedAt: m.revoked_at } : null;

  const row = subRows[0];
  const envOk = Boolean(row) && billing.enabled === true && row.environment === (billing.env || 'sandbox') && (billing.vercelEnv !== 'production' || row.environment === 'production');
  let subscription;
  if (row && envOk && isEntitled(row, now)) subscription = { workspaceId: row.account_id, plan: row.plan, status: row.status, periodEnd: row.period_end, billingHold: row.billing_hold, verifiedAt: row.verified_at };
  else if (workspace.type === 'personal') subscription = { workspaceId: account.id, plan: 'free', status: 'active', periodEnd: window.end, billingHold: false, verifiedAt: null };
  else if (row) subscription = { workspaceId: row.account_id, plan: row.plan, status: envOk ? row.status : 'unverified_environment', periodEnd: row.period_end, billingHold: row.billing_hold, verifiedAt: row.verified_at };
  else subscription = null;

  const u = usageRows[0];
  const usage = { usedSeconds: u?.used_seconds ?? 0, reservedSeconds: u?.reserved_seconds ?? 0, requestedSeconds: p.requestedSeconds };
  return {
    input: {
      ...common, workspace, membership, subscription, usage, concurrency: { active: Number(active) },
      language: { directions: dirRows.map(rowToDirection), ctx: { module: p.module, audience: p.audience ?? 'public', country: p.country, plan: subscription?.plan, cohort: p.cohort ?? null, mode: p.mode } },
    },
    meta: { window, plan: subscription?.plan ?? null, workspace },
  };
}
