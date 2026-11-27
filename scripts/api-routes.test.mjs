import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { GATES } from '../release/modules.mjs';
import { createSessionHandler } from '../api/sessions.mjs';
import { createAdminHandler } from '../api/admin.mjs';

// Exercises the HTTP handlers end-to-end against real SQL (PGlite) with a fake Supabase-auth fetcher.
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ADMIN = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const files = ['avello_monetization', 'avello_language_registry', 'avello_module_release', 'avello_session_usage'];
const sqls = await Promise.all(files.map((f) => readFile(new URL(`../supabase/pending/${f}.sql`, import.meta.url), 'utf8')));

function pgStore(db) {
  const id = (s) => { assert.match(s, /^[a-z_]+$/); return s; };
  return {
    async select(table, filters = {}) { const cols = Object.keys(filters).map(id);
      return (await db.query(`select * from public.${id(table)}${cols.length ? ' where ' + cols.map((c, i) => `${c}=$${i + 1}`).join(' and ') : ''}`, Object.values(filters))).rows; },
    async rpc(name, args) { const k = Object.keys(args).map(id);
      return (await db.query(`select public.${id(name)}(${k.map((c, i) => `${c} => $${i + 1}`).join(', ')}) as v`, Object.values(args))).rows[0].v; },
  };
}
// Minimal req/res doubles.
function call(handler, { method = 'POST', url, headers = {}, body = {} }) {
  const req = { method, url, headers: { 'content-type': 'application/json', host: '127.0.0.1', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) };
  let statusCode = 200; const chunks = [];
  const res = { setHeader() {}, set statusCode(v) { statusCode = v; }, get statusCode() { return statusCode; }, end(s) { if (s) chunks.push(s); this.ended = true; } };
  return Promise.resolve(handler(req, res)).then(() => ({ status: res.statusCode, json: chunks.length ? JSON.parse(chunks.join('')) : null }));
}
const authFetcher = (userId, { confirmed = true } = {}) => async (u) => {
  if (String(u).endsWith('/auth/v1/user')) return { ok: Boolean(userId), status: userId ? 200 : 401, json: async () => ({ id: userId, email_confirmed_at: confirmed ? '2026-01-01' : null }) };
  throw new Error('unexpected fetch ' + u);
};

async function world() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); insert into auth.users values ('${A}'),('${ADMIN}');`);
  for (const s of sqls) await db.exec(s);
  const acct = (await db.query(`select public.billing_create_account('${A}','consumer','Ada','US',null,'a@x.invalid') as id`)).rows[0].id;
  await db.exec(`insert into public.language_registry(code,name) values ('en','English'),('sw','Swahili'); insert into public.language_directions(source,target,provider,model,status,modes,evidence,approved_by) values ('en','sw','p','m','production','{cascade}','[{"kind":"review"}]','admin');`);
  const gates = JSON.stringify(Object.fromEntries(GATES.map((g) => [g, { status: 'pass', evidence: 'ev' }])));
  await db.query(`update public.module_config set stage='PRODUCTION', approved_by='admin', rollout_percent=100, platforms='{android}', min_client_version='{"android":"1.0.0"}', gates=$1::jsonb where module='face_to_face'`, [gates]);
  await db.exec('set role service_role');
  return { db, store: pgStore(db), acct };
}
const env = (over = {}) => ({ AVELLO_SESSIONS_ENABLED: '1', SUPABASE_URL: 'https://db.invalid', SUPABASE_PUBLISHABLE_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', AVELLO_BILLING_ENABLED: '0', ...over });
const startBody = (account, over = {}) => ({ account, requestId: randomUUID(), module: 'face_to_face', pair: ['en', 'sw'], source: 'en', platform: 'android', clientVersion: '1.2.0', country: 'US', ...over });

test('sessions route: disabled by default, and refuses unauthenticated callers', async () => {
  const w = await world();
  const off = createSessionHandler({ environment: env({ AVELLO_SESSIONS_ENABLED: '0' }), fetcher: authFetcher(A), storeFactory: () => w.store, resolveProviders: () => 1 });
  assert.equal((await call(off, { url: '/api/sessions?action=start', body: startBody(w.acct) })).status, 503);
  const anon = createSessionHandler({ environment: env(), fetcher: authFetcher(null), storeFactory: () => w.store, resolveProviders: () => 1 });
  assert.equal((await call(anon, { url: '/api/sessions?action=start', body: startBody(w.acct) })).status, 401);
});

test('sessions route: start reserves, heartbeat extends, finish settles — full lifecycle on the Free plan', async () => {
  const w = await world();
  const h = createSessionHandler({ environment: env(), fetcher: authFetcher(A), storeFactory: () => w.store, resolveProviders: () => 1 });
  const started = await call(h, { url: '/api/sessions?action=start', headers: { authorization: 'Bearer t' }, body: startBody(w.acct) });
  assert.equal(started.status, 200); assert.equal(started.json.ok, true); assert.ok(started.json.sessionId);
  const used0 = (await w.db.query('select reserved_seconds from public.billing_usage where account_id=$1', [w.acct])).rows[0];
  assert.equal(used0.reserved_seconds, 60);
  // Heartbeat re-checks entitlement, so the client re-sends its context (platform, version, languages) each beat.
  const hbBody = { account: w.acct, sessionId: started.json.sessionId, pair: ['en', 'sw'], source: 'en', platform: 'android', clientVersion: '1.2.0', country: 'US' };
  const hb = await call(h, { url: '/api/sessions?action=heartbeat', headers: { authorization: 'Bearer t' }, body: hbBody });
  assert.equal(hb.status, 200); assert.equal(hb.json.ok, true);
  const fin = await call(h, { url: '/api/sessions?action=finish', headers: { authorization: 'Bearer t' }, body: { account: w.acct, sessionId: started.json.sessionId } });
  assert.equal(fin.status, 200); assert.equal(fin.json.session.status, 'completed');
  assert.equal((await w.db.query('select reserved_seconds from public.billing_usage where account_id=$1', [w.acct])).rows[0].reserved_seconds, 0);
});

test('sessions route: no eligible provider denies with a safe message (no internal codes leaked)', async () => {
  const w = await world();
  const h = createSessionHandler({ environment: env(), fetcher: authFetcher(A), storeFactory: () => w.store, resolveProviders: () => 0 });
  const r = await call(h, { url: '/api/sessions?action=start', headers: { authorization: 'Bearer t' }, body: startBody(w.acct) });
  assert.equal(r.status, 402); assert.equal(r.json.ok, false);
  assert.ok(!/provider|circuit|no_provider/i.test(JSON.stringify(r.json)));
});

test('sessions route: rejects bad input before touching the database', async () => {
  const w = await world();
  const h = createSessionHandler({ environment: env(), fetcher: authFetcher(A), storeFactory: () => w.store, resolveProviders: () => 1 });
  for (const [body, status] of [
    [startBody(w.acct, { pair: ['en', 'en'] }), 400],
    [startBody(w.acct, { clientVersion: 'x' }), 400],
    [startBody(w.acct, { platform: 'blackberry' }), 400],
    [startBody('not-a-uuid'), 400],
    [{ ...startBody(w.acct), module: 'telepathy' }, 400],
  ]) assert.equal((await call(h, { url: '/api/sessions?action=start', headers: { authorization: 'Bearer t' }, body })).status, status, JSON.stringify(body));
});

// -------- admin --------
const adminEnv = (over = {}) => ({ SUPABASE_URL: 'https://db.invalid', SUPABASE_PUBLISHABLE_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', AVELLO_ADMIN_IDS: ADMIN, ...over });

test('admin route: non-admins are refused; the allow-list is required', async () => {
  const w = await world();
  const asUser = createAdminHandler({ environment: adminEnv(), fetcher: authFetcher(A), storeFactory: () => w.store });
  assert.equal((await call(asUser, { url: '/api/admin?action=modules', headers: { authorization: 'Bearer t' } })).status, 403);
  const noList = createAdminHandler({ environment: adminEnv({ AVELLO_ADMIN_IDS: '' }), fetcher: authFetcher(ADMIN), storeFactory: () => w.store });
  assert.equal((await call(noList, { url: '/api/admin?action=modules', headers: { authorization: 'Bearer t' } })).status, 403);
});

test('admin route: a module cannot reach PRODUCTION until gates, platform, version, approver and rollout are all set', async () => {
  const w = await world();
  const admin = createAdminHandler({ environment: adminEnv(), fetcher: authFetcher(ADMIN), storeFactory: () => w.store });
  const act = (action, body) => call(admin, { url: `/api/admin?action=${action}`, headers: { authorization: 'Bearer t' }, body });
  // Skipping straight to production is refused.
  assert.equal((await act('set-stage', { module: 'video', stage: 'PRODUCTION' })).status, 409);
  for (const stage of ['DEVELOPMENT', 'INTERNAL_TESTING']) assert.equal((await act('set-stage', { module: 'video', stage })).status, 200);
  // BETA needs a platform + version floor.
  assert.equal((await act('set-stage', { module: 'video', stage: 'BETA' })).status, 409);
  await act('set-targeting', { module: 'video', platforms: ['android'], minClientVersion: { android: '1.0.0' } });
  assert.equal((await act('set-stage', { module: 'video', stage: 'BETA' })).status, 200);
  assert.equal((await act('set-stage', { module: 'video', stage: 'RELEASE_CANDIDATE' })).status, 200);
  // PRODUCTION still blocked until all gates pass and a rollout is set.
  assert.equal((await act('set-stage', { module: 'video', stage: 'PRODUCTION' })).status, 409);
  for (const g of GATES) assert.equal((await act('set-gate', { module: 'video', gate: g, status: 'pass', evidence: `ev:${g}` })).status, 200);
  assert.equal((await act('set-stage', { module: 'video', stage: 'PRODUCTION' })).status, 409); // rollout still 0
  await act('set-rollout', { module: 'video', percent: 10 });
  const prod = await act('set-stage', { module: 'video', stage: 'PRODUCTION' });
  assert.equal(prod.status, 200); assert.equal(prod.json.module.stage, 'PRODUCTION'); assert.equal(prod.json.module.approvedBy, ADMIN);
  // An approval row and a change-history snapshot were recorded.
  const appr = (await w.db.query(`select approved_by,to_stage from public.module_release_approvals where module='video' and to_stage='PRODUCTION'`)).rows;
  assert.equal(appr.length, 1); assert.equal(appr[0].approved_by, ADMIN);
  const hist = (await w.db.query(`select changed_by from public.module_config_history where module='video' order by id`)).rows;
  assert.ok(hist.length >= 6 && hist.every((h) => h.changed_by === ADMIN));
});

test('admin route: a passing gate requires evidence, and kill switch flips immediately', async () => {
  const w = await world();
  const admin = createAdminHandler({ environment: adminEnv(), fetcher: authFetcher(ADMIN), storeFactory: () => w.store });
  const act = (action, body) => call(admin, { url: `/api/admin?action=${action}`, headers: { authorization: 'Bearer t' }, body });
  assert.equal((await act('set-gate', { module: 'meetings', gate: 'security', status: 'pass' })).status, 400); // no evidence
  assert.equal((await act('set-gate', { module: 'meetings', gate: 'security', status: 'pass', evidence: 'rep-1' })).status, 200);
  const k = await act('set-kill-switch', { module: 'meetings', on: true });
  assert.equal(k.json.module.killSwitch, true);
  assert.equal((await act('set-rollout', { module: 'meetings', percent: 250 })).status, 400);
});

test('admin route: ops actions (sweep, reconcile) run and admin-apply records the actor', async () => {
  const w = await world();
  const admin = createAdminHandler({ environment: adminEnv(), fetcher: authFetcher(ADMIN), storeFactory: () => w.store });
  const sweep = await call(admin, { url: '/api/admin?action=sweep', headers: { authorization: 'Bearer t' }, body: { maxRows: 10 } });
  assert.equal(sweep.status, 200); assert.equal(sweep.json.settled, 0);
  const window = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const rec = await call(admin, { url: '/api/admin?action=reconcile', headers: { authorization: 'Bearer t' }, body: { account: w.acct, periodStart: window } });
  assert.equal(rec.status, 200); assert.equal(rec.json.report.balanced, true);
});

test('cron sweep: accepts Vercel-native CRON_SECRET and AVELLO_CRON_SECRET; rejects otherwise', async () => {
  const { createCronSweepHandler } = await import('../api/cron-sweep.mjs');
  const w = await world();
  const run = (env, headers) => { const h = createCronSweepHandler({ environment: { SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: 'svc', AVELLO_SESSIONS_ENABLED: '1', ...env }, storeFactory: () => w.store });
    return call(h, { method: 'GET', url: '/api/cron-sweep', headers }); };
  // Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically when CRON_SECRET is set.
  assert.equal((await run({ CRON_SECRET: 'vercel-secret' }, { authorization: 'Bearer vercel-secret' })).status, 200);
  assert.equal((await run({ AVELLO_CRON_SECRET: 's3cret' }, { authorization: 'Bearer s3cret' })).status, 200);
  assert.equal((await run({ CRON_SECRET: 'vercel-secret', AVELLO_SESSIONS_ENABLED: '0' }, { authorization: 'Bearer vercel-secret' })).status, 503);
  assert.equal((await run({ CRON_SECRET: 'vercel-secret' }, {})).status, 401);
  assert.equal((await run({ CRON_SECRET: 'vercel-secret' }, { authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await run({}, { authorization: 'Bearer ' })).status, 401); // no secret configured at all
});

test('cron sweep: end-to-end settles a real lapsed session through the handler', async () => {
  const { createCronSweepHandler } = await import('../api/cron-sweep.mjs');
  const { startSession } = await import('../entitlements/sessions.mjs');
  const w = await world();
  // Start a real session on the live (PRODUCTION) face_to_face module, then let its lease lapse.
  const s = await startSession(w.store, { accountId: w.acct, userId: A, module: 'face_to_face', source: 'en', target: 'sw', mode: 'cascade', platform: 'android', clientVersion: '1.2.0', country: 'US', audience: 'public', providersEligible: 1, requestId: randomUUID() }, { billing: { enabled: false, env: 'sandbox' } });
  assert.ok(s.ok);
  await w.db.query(`update public.usage_sessions set started_at=now()-interval '40 seconds', last_heartbeat_at=now()-interval '15 seconds', expires_at=now()-interval '5 seconds' where id=$1`, [s.sessionId]);
  const h = createCronSweepHandler({ environment: { AVELLO_SESSIONS_ENABLED: '1', CRON_SECRET: 'vercel-secret' }, storeFactory: () => w.store });
  const r = await call(h, { method: 'GET', url: '/api/cron-sweep', headers: { authorization: 'Bearer vercel-secret' } });
  assert.equal(r.status, 200); assert.equal(r.json.settled, 1);
  const row = (await w.db.query('select status,consumed_seconds from public.usage_sessions where id=$1', [s.sessionId])).rows[0];
  assert.equal(row.status, 'expired'); assert.ok(row.consumed_seconds >= 25 && row.consumed_seconds <= 26);
  assert.equal((await w.db.query('select reserved_seconds from public.billing_usage where account_id=$1', [w.acct])).rows[0].reserved_seconds, 0);
});

test('vercel.json cron is configured: valid 5-field schedule and path maps to an existing function file', async () => {
  const { readFile, access } = await import('node:fs/promises');
  const v = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(v.crons) && v.crons.length >= 1, 'crons[] present');
  const cron = v.crons.find((c) => c.path === '/api/cron-sweep');
  assert.ok(cron, '/api/cron-sweep cron present');
  assert.match(cron.schedule, /^(\S+\s+){4}\S+$/, 'five-field cron schedule');
  assert.ok(Object.prototype.hasOwnProperty.call(v.functions, 'api/cron-sweep.mjs'), 'function registered');
  await access(new URL('../api/cron-sweep.mjs', import.meta.url)); // throws if the file is missing
});
