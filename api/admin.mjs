// Developer-dashboard control plane for module release stages, gates, kill switches and rollout, plus ops
// (expiry sweep, usage reconciliation). Server-authoritative. Access is restricted to the explicit admin
// allow-list AVELLO_ADMIN_IDS; a paid plan or ordinary account never reaches these actions.
// Every stage change is validated in code (release/modules.mjs) AND recorded as an append-only approval row.
import { billingError as fail } from '../billing/verification.mjs';
import { MODULES, GATES, PLATFORMS, transitionStage, setGate, setKillSwitch, setRollout, gatesComplete } from '../release/modules.mjs';
import { createPostgrestStore, rowToModuleConfig } from '../entitlements/loader.mjs';
import { sweepExpiredSessions, reconcilePeriod } from '../entitlements/sessions.mjs';

const uuid = (x) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const SEMVER = /^\d+\.\d+\.\d+$/;
const configToJson = (c) => ({ stage: c.stage, suspendedFrom: c.suspendedFrom ?? null, killSwitch: c.killSwitch, rolloutPercent: c.rolloutPercent, testers: c.testers, platforms: c.platforms, minClientVersion: c.minClientVersion, countries: c.countries, gates: c.gates, approvedBy: c.approvedBy ?? null });

export function createAdminHandler({ environment: e = process.env, fetcher = fetch, storeFactory } = {}) {
  const adminIds = new Set(String(e.AVELLO_ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const makeStore = storeFactory || (() => createPostgrestStore({ url: e.SUPABASE_URL, serviceKey: e.SUPABASE_SERVICE_ROLE_KEY, fetcher }));

  async function requireAdmin(req) {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    if (!token || !e.SUPABASE_URL || !e.SUPABASE_PUBLISHABLE_KEY) throw fail('Sign in to continue.', 401);
    const r = await fetcher(e.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: e.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw fail('Sign in again.', 401);
    const user = await r.json();
    if (!uuid(user.id) || !user.email_confirmed_at) throw fail('Confirm your email to continue.', 403);
    if (adminIds.size === 0 || !adminIds.has(user.id)) throw fail('Administrator access required.', 403);
    return user;
  }

  async function loadConfig(store, module) {
    if (!MODULES.includes(module)) throw fail('Unknown module.');
    const [row] = await store.select('module_config', { module });
    if (!row) throw fail('Module is not configured.', 404);
    return rowToModuleConfig(row);
  }
  async function apply(store, module, next, admin) {
    const row = await store.rpc('module_admin_apply', { p_module: module, p: configToJson(next), p_admin: admin });
    return rowToModuleConfig(row);
  }

  return async (req, res) => {
    const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url, 'http://localhost'), action = url.searchParams.get('action');
      if (req.method !== 'POST') throw fail('Use POST.', 405);
      if (!String(req.headers['content-type']).startsWith('application/json')) throw fail('Use JSON.', 415);
      const host = req.headers.host || '', origin = `${host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'http' : 'https'}://${host}`;
      if (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== e.AVELLO_BUSINESS_ORIGIN) throw fail('Origin not allowed.', 403);
      let raw = '';
      if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      else for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 65536) throw fail('Request too large.', 413); }
      const body = raw ? JSON.parse(raw) : {};
      const admin = await requireAdmin(req);
      const store = makeStore();

      if (action === 'modules') {
        const rows = await store.select('module_config', {});
        return send(200, { modules: rows.map(rowToModuleConfig).map((c) => ({ ...c, gatesComplete: gatesComplete(c) })) });
      }
      if (action === 'history') {
        if (!MODULES.includes(body.module)) throw fail('Unknown module.');
        return send(200, { history: await store.select('module_config_history', { module: body.module }) });
      }
      if (action === 'set-stage') {
        const cfg = await loadConfig(store, body.module);
        let next;
        try { next = transitionStage(cfg, body.stage, { approvedBy: admin.id }); } catch (err) { throw fail(err.message, 409); }
        const saved = await apply(store, body.module, next, admin.id);
        await store.rpc('module_record_approval', { p_module: body.module, p_to_stage: body.stage, p_admin: admin.id, p_gates: cfg.gates, p_note: typeof body.note === 'string' ? body.note.slice(0, 500) : null });
        return send(200, { module: saved });
      }
      if (action === 'set-gate') {
        const cfg = await loadConfig(store, body.module);
        if (!GATES.includes(body.gate)) throw fail('Unknown gate.');
        let next;
        try { next = setGate(cfg, body.gate, body.status, body.evidence); } catch (err) { throw fail(err.message, 400); }
        return send(200, { module: await apply(store, body.module, next, admin.id) });
      }
      if (action === 'set-kill-switch') {
        const cfg = await loadConfig(store, body.module);
        return send(200, { module: await apply(store, body.module, setKillSwitch(cfg, body.on === true), admin.id) });
      }
      if (action === 'set-rollout') {
        const cfg = await loadConfig(store, body.module);
        let next;
        try { next = setRollout(cfg, body.percent); } catch (err) { throw fail(err.message, 400); }
        return send(200, { module: await apply(store, body.module, next, admin.id) });
      }
      if (action === 'set-targeting') {
        const cfg = await loadConfig(store, body.module);
        const next = { ...cfg };
        if (body.platforms !== undefined) {
          if (!Array.isArray(body.platforms) || !body.platforms.every((p) => PLATFORMS.includes(p))) throw fail('Invalid platforms.');
          next.platforms = [...new Set(body.platforms)];
        }
        if (body.minClientVersion !== undefined) {
          if (typeof body.minClientVersion !== 'object' || body.minClientVersion === null || Object.entries(body.minClientVersion).some(([k, v]) => !PLATFORMS.includes(k) || !SEMVER.test(v))) throw fail('Invalid minimum client versions.');
          next.minClientVersion = body.minClientVersion;
        }
        if (body.testers !== undefined) {
          if (!Array.isArray(body.testers) || !body.testers.every(uuid)) throw fail('Testers must be user IDs.');
          next.testers = [...new Set(body.testers)];
        }
        if (body.countries !== undefined) {
          if (!Array.isArray(body.countries) || !body.countries.every((c) => /^[A-Z]{2}$/.test(c))) throw fail('Invalid countries.');
          next.countries = [...new Set(body.countries)];
        }
        return send(200, { module: await apply(store, body.module, next, admin.id) });
      }
      if (action === 'sweep') {
        const maxRows = Number.isInteger(body.maxRows) ? body.maxRows : 500;
        return send(200, { settled: await sweepExpiredSessions(store, { maxRows }) });
      }
      if (action === 'reconcile') {
        if (!uuid(body.account) || typeof body.periodStart !== 'string') throw fail('Provide an account and period start.');
        return send(200, { report: await reconcilePeriod(store, { accountId: body.account, periodStart: body.periodStart }) });
      }
      throw fail('Unknown admin action.', 404);
    } catch (error) {
      send(error.status || 503, { ok: false, error: error.status ? error.message : 'Admin service is temporarily unavailable.' });
    }
  };
}

export const config = { api: { bodyParser: false } };
export default createAdminHandler();
