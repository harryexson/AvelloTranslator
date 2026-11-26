import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { GATES } from '../release/modules.mjs';
import { sweepExpiredSessions, reconcilePeriod, finishSession, markUsageNotifications } from '../entitlements/sessions.mjs';
import { parseRates } from '../billing/cost.mjs';

// REAL SQL (PGlite) for the ops functions: sweep, cost ledger, notifications, reconciliation. Single connection,
// so concurrency is sequential and elapsed time is simulated by moving timestamps; not a hosted-database test.
const files = ['avello_monetization', 'avello_language_registry', 'avello_module_release', 'avello_session_usage'];
const sqls = await Promise.all(files.map((f) => readFile(new URL(`../supabase/pending/${f}.sql`, import.meta.url), 'utf8')));
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function pgStore(db) {
  const id = (s) => { assert.match(s, /^[a-z_]+$/); return s; };
  return {
    async select(table, filters = {}) { const cols = Object.keys(filters).map(id);
      return (await db.query(`select * from public.${id(table)}${cols.length ? ' where ' + cols.map((c, i) => `${c}=$${i + 1}`).join(' and ') : ''}`, Object.values(filters))).rows; },
    async rpc(name, args) { const k = Object.keys(args).map(id);
      return (await db.query(`select public.${id(name)}(${k.map((c, i) => `${c} => $${i + 1}`).join(', ')}) as v`, Object.values(args))).rows[0].v; },
  };
}
const W = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };

async function world() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); insert into auth.users values ('${A}');`);
  for (const s of sqls) await db.exec(s);
  const acct = (await db.query(`select public.billing_create_account('${A}','consumer','Ada','US',null,'a@x.invalid') as id`)).rows[0].id;
  await db.exec('set role service_role');
  const store = pgStore(db);
  const start = async (quota = 600, chunk = 60, lease = 30) => (await db.query('select public.usage_session_start($1,$2,$3,$4,$5,$6,$7,1,$8) v', [acct, randomUUID(), A, 'face_to_face', W(), quota, chunk, lease])).rows[0].v;
  const expire = (sid, startedAgo = 40, beatAgo = 15) => db.query(`update public.usage_sessions set started_at=now()-make_interval(secs=>$2), last_heartbeat_at=now()-make_interval(secs=>$3), expires_at=now()-interval '5 seconds' where id=$1`, [sid, startedAgo, beatAgo]);
  const usage = async () => (await db.query('select used_seconds,reserved_seconds from public.billing_usage where account_id=$1', [acct])).rows[0];
  return { db, store, acct, start, expire, usage };
}

test('sweep settles lapsed active sessions, charging up to the last heartbeat, and is bounded', async () => {
  const w = await world();
  const live = await w.start();                     // reserved 60s
  await w.expire(live, 40, 15);                      // ran 40s wall, last heartbeat 15s ago, lease lapsed
  const n = await sweepExpiredSessions(w.store, { maxRows: 100 });
  assert.equal(n, 1);
  const row = (await w.db.query('select status,consumed_seconds from public.usage_sessions where id=$1', [live])).rows[0];
  assert.equal(row.status, 'expired'); assert.ok(row.consumed_seconds >= 25 && row.consumed_seconds <= 26, `charged to last heartbeat: ${row.consumed_seconds}`);
  assert.equal((await w.usage()).reserved_seconds, 0);                       // reservation released
  assert.equal(await sweepExpiredSessions(w.store, { maxRows: 100 }), 0);    // nothing left
  await assert.rejects(w.store.rpc('usage_sweep_expired', { max_rows: 0 }), /Invalid sweep bound/);
});

test('cost ledger records integer micro-USD from configured rates; unknown rates record 0 and rated=false', async () => {
  const w = await world();
  const sid = await w.start();
  await w.db.query(`update public.usage_sessions set started_at=now()-interval '30 seconds' where id=$1`, [sid]);
  const rates = parseRates('{"openai:gpt-4o-mini-tts":{"unit":"second","usdPerUnit":0.00015}}');
  const r = await finishSession(w.store, { accountId: w.acct, userId: A, sessionId: sid, outcome: 'completed', providerSeconds: 30,
    cost: { provider: 'openai', model: 'gpt-4o-mini-tts', source: 'en', target: 'sw', items: [{ provider: 'openai', model: 'gpt-4o-mini-tts', unit: 'second', quantity: 30 }] } }, { rates });
  assert.equal(r.cost.micros, 4500); assert.equal(r.cost.rated, true);
  const led = (await w.db.query('select provider,model,billable_seconds,est_cost_micros,rated,source_language from public.usage_cost_ledger where account_id=$1', [w.acct])).rows;
  assert.equal(led.length, 1); assert.equal(Number(led[0].est_cost_micros), 4500); assert.equal(led[0].rated, true); assert.equal(led[0].source_language, 'en');
  const sid2 = await w.start();
  const r2 = await finishSession(w.store, { accountId: w.acct, userId: A, sessionId: sid2, outcome: 'completed', cost: { provider: 'openai', model: 'mystery', items: [{ provider: 'openai', model: 'mystery', unit: 'second', quantity: 10 }] } }, { rates });
  assert.equal(r2.cost.micros, 0); assert.equal(r2.cost.rated, false);
});

test('usage notifications fire once per threshold per period and are idempotent', async () => {
  const w = await world();
  // drive used+reserved to ~80% of a 600s (10 min) allowance via a reservation, then mark
  await w.db.query('insert into public.billing_usage(account_id,period_start,used_seconds,reserved_seconds) values ($1,$2,480,0)', [w.acct, W()]);
  const first = await markUsageNotifications(w.store, { accountId: w.acct, periodStart: W(), planMinutes: 10 });
  assert.equal(first.percent, 80); assert.deepEqual(first.newlyCrossed, [75]);
  const again = await markUsageNotifications(w.store, { accountId: w.acct, periodStart: W(), planMinutes: 10 });
  assert.deepEqual(again.newlyCrossed, []); // already recorded
  await w.db.query('update public.billing_usage set used_seconds=600 where account_id=$1', [w.acct]);
  const full = await markUsageNotifications(w.store, { accountId: w.acct, periodStart: W(), planMinutes: 10 });
  assert.equal(full.percent, 100); assert.deepEqual(full.newlyCrossed, [90, 100]); // 75 already recorded; 90 and 100 new
  const rows = (await w.db.query('select threshold from public.usage_notifications where account_id=$1 order by threshold', [w.acct])).rows;
  assert.deepEqual(rows.map((r) => r.threshold), [75, 90, 100]);
  await assert.rejects(w.store.rpc('usage_mark_notification', { account: w.acct, window_start: W(), pct: 50 }), /Invalid threshold/);
});

test('reconciliation reports zero drift when billing_used matches settled sessions, and surfaces drift otherwise', async () => {
  const w = await world();
  const sid = await w.start();
  await w.db.query(`update public.usage_sessions set started_at=now()-interval '42 seconds' where id=$1`, [sid]);
  await finishSession(w.store, { accountId: w.acct, userId: A, sessionId: sid, outcome: 'completed' });
  const used = (await w.usage()).used_seconds;
  const balanced = await reconcilePeriod(w.store, { accountId: w.acct, periodStart: W() });
  assert.equal(balanced.billing_used_seconds, used); assert.equal(balanced.session_consumed_seconds, used);
  assert.equal(balanced.drift_seconds, 0); assert.equal(balanced.balanced, true);
  await w.db.query('update public.billing_usage set used_seconds=used_seconds+5 where account_id=$1', [w.acct]); // inject drift
  const drifted = await reconcilePeriod(w.store, { accountId: w.acct, periodStart: W() });
  assert.equal(drifted.drift_seconds, 5); assert.equal(drifted.balanced, false);
});

test('ops functions are not callable by client roles', async () => {
  const w = await world();
  await w.db.exec('reset role; set role authenticated');
  await assert.rejects(w.db.query('select public.usage_sweep_expired(10)'), /permission denied/);
  await assert.rejects(w.db.query(`select public.usage_reconcile('${w.acct}', now())`), /permission denied/);
  await assert.rejects(w.db.query('select * from public.usage_cost_ledger'), /permission denied/);
});
