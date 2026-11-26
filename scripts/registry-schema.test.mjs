import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
// Runs the staged migration on an in-process Postgres (PGlite). This is a SCHEMA test, not a hosted-database test.
const sql = (await readFile(new URL('../supabase/pending/avello_language_registry.sql', import.meta.url), 'utf8'))
  ; 
async function db() { const d = new PGlite(); await d.exec('create role anon; create role authenticated; create role service_role bypassrls;'); await d.exec(sql); await d.exec("insert into public.language_registry(code,name) values ('en','English'),('sw','Swahili')"); return d; }
const ins = (d, status, extra = '') => d.exec(`insert into public.language_directions(source,target,provider,model,status${extra ? ',' + extra.split('|')[0] : ''}) values ('en','sw','p','m','${status}'${extra ? ',' + extra.split('|')[1] : ''})`);
test('registered directions are accepted; same-language and malformed tags are rejected', async () => {
  const d = await db(); await ins(d, 'registered');
  await assert.rejects(d.exec("insert into public.language_directions(source,target,provider,model) values ('en','en','p','m')"));
  await assert.rejects(d.exec("insert into public.language_registry(code,name) values ('English','x')"));
  await assert.rejects(ins(d, 'registered'), /unique|duplicate/i);
});
test('beta needs evidence; certified/production need approver and a verified mode', async () => {
  const d = await db();
  await assert.rejects(ins(d, 'beta'));
  await ins(d, 'beta', `evidence|'[{"kind":"review"}]'::jsonb`);
  await assert.rejects(d.exec("update public.language_directions set status='production'"));
  await d.exec("update public.language_directions set status='production', approved_by='a', modes='{cascade}'");
});
test('history records every status change and is append-only', async () => {
  const d = await db(); await ins(d, 'registered');
  await d.exec("update public.language_directions set status='development'");
  const r = await d.query('select from_status,to_status from public.language_direction_history order by id');
  assert.deepEqual(r.rows, [{ from_status: null, to_status: 'registered' }, { from_status: 'registered', to_status: 'development' }]);
  await assert.rejects(d.exec('delete from public.language_direction_history'), /append-only/);
  await assert.rejects(d.exec("update public.language_direction_history set to_status='production'"), /append-only/);
});
test('RLS is enabled on every registry table', async () => {
  const d = await db();
  const r = await d.query("select relname from pg_class where relname like 'language_%' and relkind='r' and not relrowsecurity");
  assert.deepEqual(r.rows, []);
});
