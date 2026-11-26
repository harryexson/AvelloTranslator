import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
// SCHEMA test on in-process Postgres (PGlite); not a hosted-database test.
const sql = (await readFile(new URL('../supabase/pending/avello_module_release.sql', import.meta.url), 'utf8'));
const db = async () => { const d = new PGlite(); await d.exec('create role anon; create role authenticated; create role service_role bypassrls;'); await d.exec(sql); return d; };
test('all four modules seed as DISABLED with kill switch off and no rollout', async () => {
  const d = await db();
  const r = await d.query('select module,stage,kill_switch,rollout_percent from public.module_config order by module');
  assert.equal(r.rows.length, 4);
  assert.ok(r.rows.every((x) => x.stage === 'DISABLED' && x.kill_switch === false && x.rollout_percent === 0));
});
test('database refuses PRODUCTION without an approver or rollout, and invalid platforms/stages', async () => {
  const d = await db();
  await assert.rejects(d.exec("update public.module_config set stage='PRODUCTION' where module='face_to_face'"));
  await assert.rejects(d.exec("update public.module_config set stage='PRODUCTION', approved_by='a' where module='face_to_face'"));
  await d.exec("update public.module_config set stage='PRODUCTION', approved_by='a', rollout_percent=5 where module='face_to_face'");
  await assert.rejects(d.exec("update public.module_config set platforms='{plan9}' where module='video'"));
  await assert.rejects(d.exec("update public.module_config set stage='LIVE' where module='video'"));
  await assert.rejects(d.exec("update public.module_config set rollout_percent=101 where module='video'"));
});
test('every change snapshots the prior row for rollback; history and approvals are append-only', async () => {
  const d = await db();
  await d.exec("update public.module_config set stage='DEVELOPMENT' where module='meetings'");
  await d.exec("update public.module_config set kill_switch=true where module='meetings'");
  const h = await d.query("select snapshot from public.module_config_history where module='meetings' order by id");
  assert.equal(h.rows.length, 2); assert.equal(h.rows[0].snapshot.stage, 'DISABLED'); assert.equal(h.rows[1].snapshot.stage, 'DEVELOPMENT');
  await assert.rejects(d.exec('delete from public.module_config_history'), /append-only/);
  await d.exec("insert into public.module_release_approvals(module,to_stage,approved_by,gate_snapshot) values ('meetings','BETA','a','{}')");
  await assert.rejects(d.exec("update public.module_release_approvals set approved_by='b'"), /append-only/);
});
test('RLS is enabled on every release table', async () => {
  const d = await db();
  const r = await d.query("select relname from pg_class where relname in ('module_config','module_config_history','module_release_approvals') and not relrowsecurity");
  assert.deepEqual(r.rows, []);
});
