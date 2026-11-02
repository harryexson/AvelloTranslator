import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {validatePolicy,evaluatePolicy,createControlPlane} from '../packages/control-plane/policy.mjs';
import {createControlPlaneHandler} from '../api/control-plane.mjs';
const admin='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222';
const policy=()=>({stage:'INTERNAL_TESTING',emergencyStop:false,rolloutPercent:100,countries:['US'],plans:['free'],testers:[admin],pairs:[{source:'en',target:'es',provider:'openai',quality:'testing',input:true,output:true}],capabilities:{microphone:true,camera:false,captions:true,screenShare:false,recording:false},limits:{participants:2,durationSeconds:1800,concurrentSessions:1}});
const context={userId:admin,country:'US',plan:'free',entitled:true,directions:[['en','es']],capabilities:['microphone','captions']};
const row=document=>({module_id:'face-to-face',version:1,document});
test('module policy gates user, country, plan, rollout, direction and capability independently',()=>{
 assert.equal(evaluatePolicy(row(policy()),context).routes[0].provider,'openai');
 for(const change of [{userId:owner},{country:'GB'},{plan:'plus'},{entitled:false},{directions:[['es','en']]},{capabilities:['camera']},{directions:[]}]) assert.throws(()=>evaluatePolicy(row(policy()),{...context,...change}));
 for(const change of [{stage:'DISABLED'},{stage:'DEVELOPMENT'},{emergencyStop:true},{rolloutPercent:0}]) assert.throws(()=>evaluatePolicy(row({...policy(),...change}),context));
 assert.throws(()=>evaluatePolicy(null,context),e=>e.status===503);
});
test('invalid settings cannot masquerade as certified capabilities',()=>{
 for(const value of [{...policy(),rolloutPercent:101},{...policy(),secret:'bad'},{...policy(),testers:['*']},{...policy(),pairs:[{...policy().pairs[0],provider:'made-up'}]},{...policy(),stage:'PRODUCTION'},{...policy(),capabilities:{...policy().capabilities,camera:'true'}},{...policy(),pairs:[...policy().pairs,...policy().pairs]}]) assert.throws(()=>validatePolicy(value),e=>e.status===400);
});
test('Postgres persists independent policies, blocks owners, serializes edits and protects release/audit gates',async()=>{
 const db=new PGlite();
 try {
  for(const file of ['0001_avello.sql','0003_module_control_plane.sql']) await db.exec(await readFile(new URL(`../neon/migrations/${file}`,import.meta.url),'utf8'));
  const store={query:async(q,p=[])=>(await db.query(q,p)).rows};const plane=createControlPlane(store);
  await db.query("insert into avello_users(id,email,password_hash) values($1,'admin@example.com','test'),($2,'owner@example.com','test')",[admin,owner]);
  await db.query("insert into avello_platform_roles(user_id,role) values($1,'platform_admin')",[admin]);
  assert.equal((await plane.overview(admin)).policies.length,4);
  assert.ok((await plane.overview(admin)).policies.every(p=>p.document.stage==='DISABLED'));
  await assert.rejects(plane.overview(owner),e=>e.status===403);
  const input={module:'face-to-face',expectedVersion:1,policy:policy(),reason:'Enable named internal tester'};
  await assert.rejects(plane.update(owner,input),e=>e.status===403);
  assert.equal((await plane.update(admin,input)).version,2);
  assert.equal((await plane.authorize('face-to-face',context)).version,2);
  await assert.rejects(plane.update(admin,input),e=>e.status===409);
  await assert.rejects(plane.authorize('live-video',context),e=>e.status===403);
  const prod={...policy(),stage:'PRODUCTION',pairs:policy().pairs.map(p=>({...p,quality:'certified'}))};
  await assert.rejects(plane.update(admin,{...input,expectedVersion:2,policy:prod}),e=>e.status===403);
  await db.query("insert into avello_platform_roles(user_id,role) values($1,'release_manager')",[admin]);
  await assert.rejects(plane.update(admin,{...input,expectedVersion:2,policy:prod}),e=>e.status===403);
  await plane.update(admin,{...input,expectedVersion:2,policy:{...policy(),emergencyStop:true},reason:'Emergency shutdown test'});
  await assert.rejects(plane.authorize('face-to-face',context),e=>e.status===403);
  const audit=(await plane.overview(admin)).audit;
  assert.equal(audit.length,2);assert.equal(audit[0].previous_hash,audit[1].entry_hash);
  await assert.rejects(db.query('delete from avello_control_audit'),/append-only/);
  await db.exec(await readFile(new URL('../neon/migrations/0003_module_control_plane.sql',import.meta.url),'utf8'));
  assert.equal((await plane.snapshot('face-to-face')).version,3);
 } finally {await db.close();}
});
test('admin HTTP route rejects anonymous, foreign origins and cookie writes without an origin',async()=>{
 const store={query:async()=>{throw Error('Unexpected database call');}};
 for(const [method,headers,status] of [['GET',{},401],['POST',{origin:'https://evil.example'},403],['POST',{cookie:'avello_biz_access=fake'},403]]) {
  let data;const res={setHeader(){},end(x){data=JSON.parse(x);}};
  await createControlPlaneHandler({environment:{},store})({url:`/api/control-plane?action=${method==='POST'?'update':'overview'}`,method,headers:{host:'avello.example',...headers}},res);
  assert.equal(res.statusCode,status);assert.ok(data.error);
 }
});
