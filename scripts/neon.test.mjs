import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createNeonIdentity, createNeonStore } from '../api/neon.mjs';

const userId = '11111111-1111-4111-8111-111111111111';

test('Neon migration creates durable account, workspace, subscription and quota tables', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL('../neon/migrations/0001_avello.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../neon/migrations/0002_business_dashboard.sql', import.meta.url), 'utf8'));
    const tables = (await db.query("select table_name from information_schema.tables where table_schema='public'")).rows.map(row => row.table_name);
    for (const table of ['avello_users','avello_sessions','business_workspaces','business_daily_usage','billing_accounts','billing_members','billing_subscriptions','billing_usage','billing_devices']) assert.ok(tables.includes(table), table);
    const reserved = await db.query("select proname from pg_proc join pg_namespace on pg_namespace.oid=pronamespace where nspname='public'");
    assert.ok(reserved.rows.some(row => row.proname === 'billing_reserve_usage'));
    await db.exec(`insert into public.avello_users(id,email,password_hash) values('${userId}','owner@example.com','test')`);
    const account=(await db.query(`select public.billing_create_account('${userId}','business','Demo','US','Hotel','owner@example.com') as id`)).rows[0].id;
    assert.equal((await db.query('select name from public.billing_locations where account_id=$1',[account])).rows[0].name,'Main location');
    assert.ok((await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='billing_devices' and column_name='is_shared'")).rows.length===1);
    await db.exec(await readFile(new URL('../neon/migrations/0001_avello.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../neon/migrations/0002_business_dashboard.sql', import.meta.url), 'utf8'));
  } finally { await db.close(); }
});

test('Neon configuration stays server-only and missing Neon credentials fail closed', async () => {
  const store = createNeonStore({ environment: {} });
  await assert.rejects(store.query('select 1'), /Neon is not connected/);
});

test('session identity refuses missing bearer tokens before database access', async () => {
  const calls = [];
  const auth = createNeonIdentity({ query: async (...args) => { calls.push(args); return []; } });
  await assert.rejects(auth.identify(''), error => error.status === 401);
  assert.equal(calls.length, 0);
});

test('sign-in, native session rotation, expiration and sign-out use server-side session records', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL('../neon/migrations/0001_avello.sql', import.meta.url), 'utf8'));
    const auth = createNeonIdentity({ query: async (text, values = []) => (await db.query(text, values)).rows });
    const user = await auth.signUp('owner@example.com', 'long-test-password');
    assert.equal((await auth.signIn('owner@example.com', 'long-test-password')).id, user.id);
    const first = await auth.issue(user, true, null, false);
    assert.equal((await auth.identify(first.access_token)).id, user.id);
    const rotated = await auth.refresh(first.refresh_token, true, null, false);
    await assert.rejects(auth.identify(first.access_token), error => error.status === 401);
    await assert.rejects(auth.refresh(first.refresh_token, true, null, false), error => error.status === 401);
    assert.equal((await auth.identify(rotated.access_token)).id, user.id);
    await db.query("UPDATE public.avello_sessions SET access_expires_at=now()-interval '1 second' WHERE user_id=$1", [user.id]);
    await assert.rejects(auth.identify(rotated.access_token), error => error.status === 401);
    await auth.signOut(rotated.access_token, rotated.refresh_token);
  } finally { await db.close(); }
});
