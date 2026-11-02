import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';
import {resolveEntitlements} from '../billing/entitlements.mjs';import {getPlan,monthWindow} from '../billing/catalog.mjs';
const user='11111111-1111-4111-8111-111111111111';
const state={account:{id:'personal-one',kind:'consumer',country:'US'},role:'owner',plan:getPlan('free'),canInterpret:true,speechEnabled:true,usage:{remainingSeconds:600},subscription:null};
const policy={module_id:'face-to-face',version:2,document:{stage:'INTERNAL_TESTING',emergencyStop:false,rolloutPercent:100,countries:['US'],plans:['free'],testers:[user],pairs:[{source:'en',target:'es',provider:'openai',quality:'testing',input:true,output:true}],capabilities:{microphone:true,camera:false,captions:true,screenShare:false,recording:false},limits:{participants:2,durationSeconds:600,concurrentSessions:1}}};
test('Free allowance intersects workspace, policy, country and directional language permissions',()=>{
 const result=resolveEntitlements(state,[policy],user);assert.equal(result.workspaceType,'PERSONAL');assert.equal(result.modules[0].allowed,true);assert.deepEqual(result.modules[0].languagePairs,[{source:'en',target:'es'}]);assert.ok(result.modules.slice(1).every(m=>!m.allowed));
 for(const altered of [{...state,canInterpret:false},{...state,usage:{remainingSeconds:0}},{...state,account:{...state.account,country:null}}])assert.equal(resolveEntitlements(altered,[policy],user).modules[0].allowed,false);
 assert.equal(resolveEntitlements(state,[{...policy,document:{...policy.document,emergencyStop:true}}],user).modules[0].allowed,false);
 assert.equal(resolveEntitlements(state,[],user).modules[0].allowed,false);
});
test('subscription plan cannot silently add unapproved call, meeting or video allowances',()=>{
 const paid={...state,plan:getPlan('business_scale'),account:{...state.account,kind:'business'}};
 assert.ok(resolveEntitlements(paid,[policy],user).modules.every(m=>!m.allowed));
 assert.equal(resolveEntitlements(paid,[policy],user).seats,30);
 assert.equal(monthWindow(Date.parse('2026-10-30T12:00:00Z')).end,'2026-11-01T00:00:00.000Z');
});
test('migration creates exactly one personal workspace per identity and does not overwrite business billing',async()=>{
 const db=new PGlite();try {
  await db.exec(await readFile(new URL('../neon/migrations/0001_avello.sql',import.meta.url),'utf8'));
  await db.query("insert into avello_users(id,email,password_hash) values($1,'existing@example.com','test')",[user]);
  const business=(await db.query("select billing_create_account($1,'business','Existing','US','Hotel','existing@example.com') as id",[user])).rows[0].id;
  const migration=await readFile(new URL('../neon/migrations/0004_personal_workspace.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
  await db.query("insert into avello_users(email,password_hash) values('new@example.com','test')");
  assert.equal((await db.query("select count(*)::int n from billing_accounts where kind='consumer'")).rows[0].n,2);
  assert.equal((await db.query('select name from billing_accounts where id=$1',[business])).rows[0].name,'Existing');
  assert.equal((await db.query('select count(*)::int n from billing_subscriptions')).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int n from billing_members where role='owner'")).rows[0].n,3);
 } finally {await db.close();}
});
