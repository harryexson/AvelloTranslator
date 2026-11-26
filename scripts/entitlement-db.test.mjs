import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { GATES } from '../release/modules.mjs';
import { createPostgrestStore, StoreError } from '../entitlements/loader.mjs';
import { startSession, heartbeatSession, finishSession } from '../entitlements/sessions.mjs';

// REAL SQL on in-process Postgres (PGlite) running the staged migrations as the service_role. Not a hosted-database test:
// concurrency is sequential (single connection) and wall-clock passage is simulated by moving timestamps back.
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', S = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  V = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', X = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const files = ['avello_monetization', 'avello_language_registry', 'avello_module_release', 'avello_session_usage'];
const sqls = await Promise.all(files.map((f) => readFile(new URL(`../supabase/pending/${f}.sql`, import.meta.url), 'utf8')));
const billing = { enabled: true, env: 'sandbox' };

function pgStore(db) {
  const T = new Set(['billing_accounts', 'billing_members', 'billing_subscriptions', 'billing_usage', 'module_config', 'language_directions', 'usage_sessions']);
  const id = (s) => { assert.match(s, /^[a-z_]+$/); return s; };
  return {
    async select(table, filters = {}) { assert.ok(T.has(table)); const cols = Object.keys(filters).map(id);
      return (await db.query(`select * from public.${table}${cols.length ? ' where ' + cols.map((c, i) => `${c}=$${i + 1}`).join(' and ') : ''}`, Object.values(filters))).rows; },
    async rpc(name, args) { const k = Object.keys(args).map(id);
      return (await db.query(`select public.${id(name)}(${k.map((c, i) => `${c} => $${i + 1}`).join(', ')}) as v`, Object.values(args))).rows[0].v; },
  };
}

async function world() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key);
    insert into auth.users values ('${A}'),('${B}'),('${S}'),('${V}'),('${X}');`);
  for (const s of sqls) await db.exec(s);
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  const personal = (await one(`select public.billing_create_account('${A}','consumer','Ada','US',null,'a@x.invalid') as id`)).id;
  const org = (await one(`select public.billing_create_account('${B}','business','Org','US','retail','b@x.invalid') as id`)).id;
  await db.exec(`insert into public.billing_members(account_id,user_id,role) values ('${org}','${S}','staff'),('${org}','${V}','viewer')`);
  await db.query(`select public.billing_save_subscription($1,'stripe','evt1',$2::jsonb)`, [org, JSON.stringify({ plan: 'business_growth', channel: 'stripe', external_id: 'sub_1', customer_id: 'cus_1', product: 'price_1', status: 'active',
    period_start: new Date(Date.now() - 86400e3).toISOString(), period_end: new Date(Date.now() + 20 * 86400e3).toISOString(), cancel_at_end: false, environment: 'sandbox', source_at: new Date().toISOString() })]);
  const gates = JSON.stringify(Object.fromEntries(GATES.map((g) => [g, { status: 'pass', evidence: 'ev' }])));
  await db.query(`update public.module_config set stage='PRODUCTION', approved_by='admin', rollout_percent=100, platforms='{android}', min_client_version='{"android":"1.0.0"}', gates=$1::jsonb where module='face_to_face'`, [gates]);
  await db.exec(`insert into public.language_registry(code,name) values ('en','English'),('sw','Swahili');
    insert into public.language_directions(source,target,provider,model,status,modes,evidence,approved_by) values ('en','sw','p','m','production','{cascade}','[{"kind":"review"}]','admin')`);
  await db.exec('set role service_role');
  const store = pgStore(db);
  const req = (userId, accountId, extra = {}) => ({ accountId, userId, module: 'face_to_face', source: 'en', target: 'sw', mode: 'cascade', platform: 'android', clientVersion: '1.2.0', country: 'US', providersEligible: 1, requestId: randomUUID(), ...extra });
  const usage = async (acct) => (await db.query('select used_seconds,reserved_seconds from public.billing_usage where account_id=$1', [acct])).rows[0];
  const back = (sid, secs) => db.query(`update public.usage_sessions set started_at=now()-make_interval(secs=>$2), last_heartbeat_at=now()-make_interval(secs=>$2) where id=$1`, [sid, secs]);
  return { db, store, personal, org, req, usage, back };
}
const raw = (w, q, p) => w.db.query(q, p);
const window0 = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };

test('start reserves one chunk atomically, replay is idempotent, and nothing double-reserves', async () => {
  const w = await world();
  const request = randomUUID();
  const s1 = await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, request, A, 'face_to_face', window0()]);
  const s2 = await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, request, A, 'face_to_face', window0()]);
  assert.equal(s1.rows[0].v, s2.rows[0].v);
  assert.deepEqual(await w.usage(w.personal), { used_seconds: 0, reserved_seconds: 60 });
});

test('reservations can never exceed the allowance, and invalid parameters are refused', async () => {
  const w = await world();
  const start = (quota, chunk, max, lease, req = randomUUID()) => raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,$6,$7,$8,$9)', [w.personal, req, A, 'face_to_face', window0(), quota, chunk, max, lease]);
  await assert.rejects(start(50, 60, 1, 30), /allowance reached/);
  await start(100, 60, 2, 30);
  await assert.rejects(start(100, 60, 2, 30), /allowance reached/); // 60 + 60 > 100
  for (const bad of [[100, 0, 1, 30], [100, 4000, 1, 30], [0, 60, 1, 30], [100, 60, 0, 30], [100, 60, 1, 1]]) await assert.rejects(start(...bad), /Invalid usage session/);
  const u = await w.usage(w.personal); assert.ok(u.reserved_seconds <= 100 && u.used_seconds >= 0);
});

test('concurrent-session limit is enforced inside the database and frees on finish', async () => {
  const w = await world();
  const start = () => raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()]);
  const first = (await start()).rows[0].v;
  await assert.rejects(start(), /Concurrent session limit/);
  await raw(w, `select public.usage_session_finish($1,$2,'completed')`, [w.personal, first]);
  await start();
});

test('finish measures with the database clock, caps at the reservation, and is idempotent', async () => {
  const w = await world();
  const sid = (await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()])).rows[0].v;
  await w.back(sid, 25);
  const r = (await raw(w, `select public.usage_session_finish($1,$2,'completed') v`, [w.personal, sid])).rows[0].v;
  assert.equal(r.status, 'completed'); assert.ok(r.consumed >= 25 && r.consumed <= 26);
  const u = await w.usage(w.personal); assert.equal(u.used_seconds, r.consumed); assert.equal(u.reserved_seconds, 0);
  await raw(w, `select public.usage_session_finish($1,$2,'completed')`, [w.personal, sid]);
  assert.deepEqual(await w.usage(w.personal), u); // second finish changes nothing
  const sid2 = (await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()])).rows[0].v;
  await w.back(sid2, 40);
  await raw(w, `select public.usage_session_finish($1,$2,'provider_failed')`, [w.personal, sid2]);
  assert.equal((await w.usage(w.personal)).used_seconds, u.used_seconds); // provider failure is not charged
});

test('heartbeat reserves further chunks only while allowance remains, then ends the session as quota_exhausted', async () => {
  const w = await world();
  const beat = (sid, quota) => raw(w, 'select public.usage_session_heartbeat($1,$2,30,$3,30) v', [w.personal, sid, quota]).then((r) => r.rows[0].v);
  const sid = (await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,100,60,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()])).rows[0].v;
  assert.deepEqual(await beat(sid, 100), { status: 'active', reserved: 60, consumed: 1 });
  await w.back(sid, 50);
  const ext = await beat(sid, 100); assert.equal(ext.status, 'active'); assert.equal(ext.reserved, 90);
  assert.equal((await w.usage(w.personal)).reserved_seconds, 90);
  await w.back(sid, 85);
  const ext2 = await beat(sid, 100); assert.equal(ext2.reserved, 100); // only 10 left in the allowance
  await w.back(sid, 200);
  const done = await beat(sid, 100);
  assert.equal(done.status, 'quota_exhausted'); assert.equal(done.consumed, 100); // capped at what was reserved, never more
  assert.deepEqual(await w.usage(w.personal), { used_seconds: 100, reserved_seconds: 0 });
});

test('lost heartbeats expire a session and charge only up to the last heartbeat; the sweep frees concurrency', async () => {
  const w = await world();
  const sid = (await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,120,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()])).rows[0].v;
  await raw(w, `update public.usage_sessions set started_at=now()-interval '100 seconds', last_heartbeat_at=now()-interval '40 seconds', expires_at=now()-interval '10 seconds' where id=$1`, [sid]);
  const next = (await raw(w, 'select public.usage_session_start($1,$2,$3,$4,$5,600,60,1,30) v', [w.personal, randomUUID(), A, 'face_to_face', window0()])).rows[0].v;
  assert.notEqual(next, sid);
  const old = (await raw(w, 'select status, consumed_seconds from public.usage_sessions where id=$1', [sid])).rows[0];
  assert.equal(old.status, 'expired'); assert.ok(old.consumed_seconds >= 60 && old.consumed_seconds <= 61);
  const u = await w.usage(w.personal); assert.equal(u.reserved_seconds, 60); assert.equal(u.used_seconds, old.consumed_seconds);
});

test('database functions are not callable by client roles', async () => {
  const w = await world();
  await w.db.exec('reset role; set role authenticated');
  await assert.rejects(w.db.query(`select public.usage_session_start('${w.personal}','${randomUUID()}','${A}','face_to_face',now(),600,60,1,30)`), /permission denied/);
  await assert.rejects(w.db.query('select * from public.usage_sessions'), /permission denied/);
});

// ---------- loader + session service ----------
test('personal Free account: authorized, reserves one chunk, replay returns the same session', async () => {
  const w = await world(); const p = w.req(A, w.personal);
  const r = await startSession(w.store, p, { billing });
  assert.equal(r.ok, true); assert.equal(r.chargeTo, w.personal); assert.equal(r.grant.plan, 'free');
  assert.equal((await w.usage(w.personal)).reserved_seconds, 60);
  const again = await startSession(w.store, p, { billing });
  assert.deepEqual([again.ok, again.replay, again.sessionId], [true, true, r.sessionId]);
  assert.equal((await w.usage(w.personal)).reserved_seconds, 60);
  assert.equal((await startSession(w.store, { ...p, userId: X }, { billing })).ok, false); // replay is bound to the requesting user
});

test('a disabled module, kill switch or old client denies and reserves nothing', async () => {
  const w = await world();
  await w.db.exec('reset role'); await w.db.exec("update public.module_config set kill_switch=true where module='face_to_face'"); await w.db.exec('set role service_role');
  const r = await startSession(w.store, w.req(A, w.personal), { billing });
  assert.equal(r.ok, false); assert.ok(r.denials.some((d) => d.reason === 'kill_switch'));
  assert.equal(await w.usage(w.personal), undefined);
  await w.db.exec('reset role'); await w.db.exec("update public.module_config set kill_switch=false where module='face_to_face'"); await w.db.exec('set role service_role');
  assert.ok((await startSession(w.store, w.req(A, w.personal, { clientVersion: '0.9.0' }), { billing })).denials.some((d) => d.reason === 'client_update_required'));
  assert.ok((await startSession(w.store, w.req(A, w.personal, { module: 'meetings' }), { billing })).denials.some((d) => d.check === 'module'));
});

test('workspace isolation against real rows: other users, viewers and revoked members are denied', async () => {
  const w = await world();
  const ok = await startSession(w.store, w.req(S, w.org), { billing }); assert.equal(ok.ok, true); assert.equal(ok.grant.plan, 'business_growth');
  const deny = async (user, acct) => (await startSession(w.store, w.req(user, acct), { billing })).denials.map((d) => d.reason);
  assert.ok((await deny(X, w.org)).includes('not_a_member'));
  assert.ok((await deny(V, w.org)).includes('role_cannot_interpret'));
  assert.ok((await deny(X, w.personal)).includes('not_workspace_owner'));
  await w.db.exec('reset role'); await w.db.exec(`update public.billing_members set revoked_at=now() where user_id='${S}'`); await w.db.exec('set role service_role');
  await w.db.exec(`update public.usage_sessions set status='completed'`);
  assert.ok((await deny(S, w.org)).includes('not_a_member'));
  assert.equal((await w.usage(w.personal)), undefined); // nothing was charged to the personal workspace
});

test('billing disabled or stale verification: business is denied, consumer falls back to Free (existing policy)', async () => {
  const w = await world();
  const off = await startSession(w.store, w.req(B, w.org), { billing: { enabled: false } });
  assert.equal(off.ok, false); assert.ok(off.denials.some((d) => d.reason === 'subscription_not_in_service'));
  assert.equal((await startSession(w.store, w.req(A, w.personal), { billing: { enabled: false } })).grant.plan, 'free');
  await w.db.exec('reset role'); await w.db.exec("update public.billing_subscriptions set verified_at=now()-interval '25 hours'"); await w.db.exec('set role service_role');
  const stale = await startSession(w.store, w.req(B, w.org), { billing });
  assert.ok(stale.denials.some((d) => d.reason === 'verification_stale'));
});

test('exhausted allowance is denied before any reservation; a stale concurrency read is still stopped by the database', async () => {
  const w = await world();
  await w.db.exec('reset role'); await w.db.query('insert into public.billing_usage(account_id,period_start,used_seconds) values ($1,$2,600)', [w.personal, window0()]); await w.db.exec('set role service_role');
  const r = await startSession(w.store, w.req(A, w.personal), { billing });
  assert.ok(r.denials.some((d) => d.reason === 'allowance_exhausted'));
  const w2 = await world();
  assert.equal((await startSession(w2.store, w2.req(A, w2.personal), { billing })).ok, true);
  const stale = { ...w2.store, rpc: (n, a) => (n === 'usage_active_sessions' ? 0 : w2.store.rpc(n, a)) }; // simulates the check-then-act race
  const race = await startSession(stale, w2.req(A, w2.personal), { billing });
  assert.equal(race.ok, false); assert.ok(race.denials.some((d) => d.reason === 'concurrent_session_limit'));
  assert.equal((await w2.usage(w2.personal)).reserved_seconds, 60);
});

test('heartbeat re-checks entitlement: a kill switch ends the session and releases the reservation', async () => {
  const w = await world(); const p = w.req(A, w.personal);
  const s = await startSession(w.store, p, { billing });
  await w.back(s.sessionId, 20);
  const hb = { accountId: w.personal, userId: A, sessionId: s.sessionId, platform: 'android', clientVersion: '1.2.0', country: 'US', source: 'en', target: 'sw', mode: 'cascade', providersEligible: 1 };
  assert.equal((await heartbeatSession(w.store, hb, { billing })).ok, true);
  assert.equal((await heartbeatSession(w.store, { ...hb, userId: X }, { billing })).ok, false); // another user's session
  await w.db.exec('reset role'); await w.db.exec("update public.module_config set kill_switch=true where module='face_to_face'"); await w.db.exec('set role service_role');
  const cut = await heartbeatSession(w.store, hb, { billing });
  assert.equal(cut.ok, false); assert.equal(cut.ended, true); assert.ok(cut.denials.some((d) => d.reason === 'kill_switch'));
  const u = await w.usage(w.personal); assert.equal(u.reserved_seconds, 0); assert.ok(u.used_seconds >= 20 && u.used_seconds <= 22);
  assert.equal((await finishSession(w.store, { accountId: w.personal, userId: A, sessionId: s.sessionId })).session.status, 'completed'); // idempotent
});

// ---------- PostgREST store ----------
test('PostgREST store encodes filters, sends the service key only as headers, and maps failures without leaking it', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => '[{"id":1}]' }; };
  const st = createPostgrestStore({ url: 'https://db.example.invalid/', serviceKey: 'SECRET-KEY', fetcher });
  assert.deepEqual(await st.select('billing_usage', { account_id: 'a b', period_start: '2026-11-01T00:00:00.000Z' }), [{ id: 1 }]);
  assert.equal(calls[0].url, 'https://db.example.invalid/rest/v1/billing_usage?account_id=eq.a%20b&period_start=eq.2026-11-01T00%3A00%3A00.000Z');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer SECRET-KEY');
  await st.rpc('usage_active_sessions', { account: 'x' });
  assert.equal(calls[1].url, 'https://db.example.invalid/rest/v1/rpc/usage_active_sessions');
  const failing = createPostgrestStore({ url: 'https://db.example.invalid', serviceKey: 'SECRET-KEY', fetcher: async () => ({ ok: false, status: 400, text: async () => '{"message":"Interpretation allowance reached"}' }) });
  await assert.rejects(failing.rpc('x', {}), (e) => e instanceof StoreError && e.status === 400 && /allowance/.test(e.message) && !/SECRET/.test(e.message));
  const down = createPostgrestStore({ url: 'https://db.example.invalid', serviceKey: 'SECRET-KEY', fetcher: async () => { throw new Error('connect ECONNREFUSED SECRET-KEY'); } });
  await assert.rejects(down.select('t'), (e) => e.status === 503 && !/SECRET/.test(e.message));
  assert.throws(() => createPostgrestStore({ url: '', serviceKey: '' }), StoreError);
});
