// Live-session metering route. DISABLED by default: every request is refused unless AVELLO_SESSIONS_ENABLED==='1'.
// Wires the entitlement check + atomic usage reservation (entitlements/*) behind Supabase auth, mirroring api/billing.mjs.
// No provider audio flows through here yet; this governs authorization, reservation, heartbeat and settlement only.
import { randomUUID } from 'node:crypto';
import { billingError as fail } from '../billing/verification.mjs';
import { languageCodes } from '../business/catalog.mjs';
import { MODULES } from '../release/modules.mjs';
import { parseRates } from '../billing/cost.mjs';
import { createPostgrestStore } from '../entitlements/loader.mjs';
import { startSession, heartbeatSession, finishSession } from '../entitlements/sessions.mjs';

const uuid = (x) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const SEMVER = /^\d+\.\d+\.\d+$/;
const PLATFORMS = new Set(['android', 'ios', 'windows', 'macos', 'web']);

export function createSessionHandler({ environment: e = process.env, fetcher = fetch, now = () => Date.now(), resolveProviders = () => 0, storeFactory } = {}) {
  const billing = { enabled: e.AVELLO_BILLING_ENABLED === '1', env: e.AVELLO_BILLING_ENV || 'sandbox', vercelEnv: e.VERCEL_ENV };
  const internalIds = new Set(String(e.AVELLO_INTERNAL_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const rates = parseRates(e.AVELLO_PROVIDER_RATES || '');
  const makeStore = storeFactory || (() => createPostgrestStore({ url: e.SUPABASE_URL, serviceKey: e.SUPABASE_SERVICE_ROLE_KEY, fetcher }));

  async function authenticate(req) {
    const cookies = Object.fromEntries((req.headers.cookie || '').split(';').filter((x) => x.includes('=')).map((x) => { const i = x.indexOf('='); return [x.slice(0, i).trim(), decodeURIComponent(x.slice(i + 1))]; }));
    const token = req.headers.authorization?.replace(/^Bearer /, '') || cookies.avello_biz_access;
    if (!token || !e.SUPABASE_URL || !e.SUPABASE_PUBLISHABLE_KEY) throw fail('Sign in to continue.', 401);
    const r = await fetcher(e.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: e.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw fail('Sign in again.', 401);
    const user = await r.json();
    if (!uuid(user.id) || !user.email_confirmed_at) throw fail('Confirm your email to continue.', 403);
    return user;
  }

  const audienceFor = (user) => (internalIds.has(user.id) ? 'internal' : 'public');

  function sessionParams(user, body) {
    const module = body.module;
    if (!MODULES.includes(module)) throw fail('Unknown module.');
    if (!Array.isArray(body.pair) || body.pair.length !== 2 || body.pair[0] === body.pair[1] || !body.pair.every((c) => languageCodes.includes(c))) throw fail('Choose two supported languages.');
    if (![...body.pair, 'auto'].includes(body.source)) throw fail('Invalid source language.');
    const target = body.pair.find((c) => c !== (body.source === 'auto' ? body.pair[0] : body.source)) ?? body.pair[1];
    const source = body.source === 'auto' ? body.pair[0] : body.source;
    if (!PLATFORMS.has(body.platform)) throw fail('Unsupported platform.');
    if (!SEMVER.test(body.clientVersion || '')) throw fail('Report a valid client version.');
    if (body.country !== undefined && !/^[A-Z]{2}$/.test(body.country)) throw fail('Invalid country.');
    return {
      accountId: body.account, userId: user.id, module, source, target, mode: body.mode === 'native_s2s' || body.mode === 'caption_only' ? body.mode : 'cascade',
      platform: body.platform, clientVersion: body.clientVersion, country: body.country || null, audience: audienceFor(user), cohort: body.cohort || null,
    };
  }

  return async (req, res) => {
    const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (e.AVELLO_SESSIONS_ENABLED !== '1') throw fail('Live sessions are not enabled.', 503);
      const url = new URL(req.url, 'http://localhost'), action = url.searchParams.get('action');
      if (req.method !== 'POST') throw fail('Use POST.', 405);
      if (!String(req.headers['content-type']).startsWith('application/json')) throw fail('Use JSON.', 415);
      const host = req.headers.host || '', origin = `${host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'http' : 'https'}://${host}`;
      if (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== e.AVELLO_BUSINESS_ORIGIN) throw fail('Origin not allowed.', 403);
      let raw = '';
      if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      else for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 65536) throw fail('Request too large.', 413); }
      const body = raw ? JSON.parse(raw) : {};
      if (!uuid(body.account)) throw fail('Select an account.');

      const user = await authenticate(req);
      const store = makeStore();

      if (action === 'start') {
        if (!uuid(body.requestId)) throw fail('A session request ID is required.');
        const params = sessionParams(user, body);
        const providersEligible = await resolveProviders(params);
        const r = await startSession(store, { ...params, requestId: body.requestId, providersEligible }, { billing, now: now() });
        if (!r.ok) return send(402, { ok: false, reason: 'not_entitled', message: r.message });
        return send(200, { ok: true, sessionId: r.sessionId, replay: r.replay, leaseSeconds: r.leaseSeconds, maxSeconds: r.grant?.maxSeconds, notifications: r.notifications?.newlyCrossed ?? [] });
      }
      if (action === 'heartbeat') {
        if (!uuid(body.sessionId)) throw fail('A session ID is required.');
        const providersEligible = await resolveProviders({ userId: user.id });
        const r = await heartbeatSession(store, {
          accountId: body.account, userId: user.id, sessionId: body.sessionId, source: body.source === 'auto' ? body.pair?.[0] : body.source,
          target: Array.isArray(body.pair) ? body.pair.find((c) => c !== body.source) : undefined, mode: body.mode || 'cascade',
          platform: body.platform, clientVersion: body.clientVersion, country: body.country || null, audience: audienceFor(user), cohort: body.cohort || null, providersEligible,
        }, { billing, now: now() });
        if (r.ended) return send(402, { ok: false, ended: true, reason: 'not_entitled', message: r.message, session: r.session });
        return send(200, { ok: r.ok, session: r.session, notifications: r.notifications?.newlyCrossed ?? [], ...(r.message ? { message: r.message } : {}) });
      }
      if (action === 'finish') {
        if (!uuid(body.sessionId)) throw fail('A session ID is required.');
        const outcome = body.outcome === 'provider_failed' ? 'provider_failed' : 'completed';
        const providerSeconds = Number.isFinite(body.providerSeconds) && body.providerSeconds >= 0 ? body.providerSeconds : null;
        const cost = body.cost && Array.isArray(body.cost.items) ? { provider: body.cost.provider, model: body.cost.model, source: body.cost.source, target: body.cost.target, items: body.cost.items } : null;
        const r = await finishSession(store, { accountId: body.account, userId: user.id, sessionId: body.sessionId, outcome, providerSeconds, cost, planMinutes: body.planMinutes }, { rates, now: now() });
        if (!r.ok) throw fail('Session not found.', 404);
        return send(200, { ok: true, session: r.session, notifications: r.notifications?.newlyCrossed ?? [] });
      }
      throw fail('Unknown session action.', 404);
    } catch (error) {
      send(error.status || 503, { ok: false, error: error.status ? error.message : 'Sessions are temporarily unavailable. Please retry.' });
    }
  };
}

export const config = { api: { bodyParser: false } };
export default createSessionHandler();
