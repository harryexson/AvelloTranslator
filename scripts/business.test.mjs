import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { activeBusinessEntitlement } from '../business/catalog.mjs';
import { createBusinessHandler } from '../api/business.mjs';

const userId='11111111-1111-4111-8111-111111111111', workspaceId='22222222-2222-4222-8222-222222222222';
const migration=(await readFile(new URL('../neon/migrations/0001_avello.sql',import.meta.url),'utf8'))+'\n'+(await readFile(new URL('../neon/migrations/0002_business_dashboard.sql',import.meta.url),'utf8'));
function customer(overrides={}){return{subscriber:{entitlements:{avello_business:{product_identifier:'business.monthly',expires_date:'2099-01-01T00:00:00Z',...overrides.entitlement}},subscriptions:{'business.monthly':{store:'app_store',...overrides.subscription}}}};}
function request(action,body,headers={}){return{url:`/api/business?action=${action}`,method:body===undefined?'GET':'POST',headers:{host:'avello.example','content-type':'application/json',...headers},body};}
async function invoke(handler,req){let body;const headers={};const res={setHeader:(k,v)=>headers[k]=v,end:v=>{body=JSON.parse(v);}};await handler(req,res);return{status:res.statusCode,body,headers};}
const environment={DATABASE_URL:'postgres://fake/neon',REVENUECAT_SECRET_API_KEY:'billing-secret',OPENAI_API_KEY:'provider-secret'};
const signatures={reserve_business_turn:['uuid','integer']};
async function fixture(){
 const database=new PGlite();await database.exec(migration);
 const calls=[];const store={query:async(text,values=[])=>{const result=await database.query(text,values);return result.rows;},db:async()=>[],rpc:async(name,args)=>{calls.push({name,args});const types=signatures[name];const values=Object.values(args);const result=await database.query(`select public.${name}(${types.map((t,i)=>`$${i+1}::${t}`).join(',')}) as result`,values);return result.rows[0].result;}};
 const handler=createBusinessHandler({environment,store,fetcher:async url=>url.includes('/subscribers/')?Response.json(customer()):Response.json({}),providerFactory:()=>({translate:async()=>({translation:'Hola',source:'en',target:'es',tokens:4}),speak:async()=>Buffer.from('audio')})});
 return{database,store,handler,calls};
}

test('paid access rejects expired, refunded, unknown-store, sandbox and non-subscription grants',()=>{
 assert.equal(activeBusinessEntitlement(customer(),'avello_business').active,true);
 for(const c of [customer({entitlement:{expires_date:'2020-01-01'}}),customer({entitlement:{expires_date:null}}),customer({entitlement:{expires_date:'invalid'}}),customer({subscription:{store:'stripe'}}),customer({subscription:{refunded_at:'2026-01-01'}}),customer({subscription:{is_sandbox:true}}),{}])assert.equal(activeBusinessEntitlement(c,'avello_business').active,false);
 assert.equal(activeBusinessEntitlement(customer({subscription:{store:'play_store'}}),'avello_business').active,true);
 assert.equal(activeBusinessEntitlement(customer({subscription:{is_sandbox:true}}),'avello_business',Date.now(),true).active,true);
});
test('unconfigured business API reports Neon setup is incomplete and fails closed',async()=>{const handler=createBusinessHandler({environment:{}});assert.equal((await invoke(handler,request('state'))).status,503);assert.equal((await invoke(handler,request('config'))).body.configured,false);});
test('origin and method protections reject cross-site mutations and GET sign-in',async()=>{const {handler,database}=await fixture();try{assert.equal((await invoke(handler,request('sign-in',{}, {origin:'https://attacker.example'}))).status,403);assert.equal((await invoke(handler,request('sign-in'))).status,405);}finally{await database.close();}});
test('Neon signup, salted password verification, secure web cookies and native login work',async()=>{
 const {handler,database,calls}=await fixture();try{
  const body={email:'owner@example.com',password:'verylongpassword',company:'Reception',useCase:'hospitality'};
  const web=await invoke(handler,request('sign-up',body));assert.equal(web.status,200);assert.equal(web.body.session,undefined);assert.ok(web.headers['Set-Cookie'].every(c=>c.includes('HttpOnly')&&c.includes('Secure')&&c.includes('SameSite=Lax')));
  const duplicate=await invoke(handler,request('sign-up',body));assert.equal(duplicate.status,409);
  const bad=await invoke(handler,request('sign-in',{...body,password:'incorrect-password'}));assert.equal(bad.status,401);
  const native=await invoke(handler,request('sign-in',{...body,native:true}));assert.equal(native.status,200);assert.ok(native.body.session.access_token);assert.equal(native.headers['Set-Cookie'],undefined);
  const stored=(await database.query('select password_hash from public.avello_users')).rows[0].password_hash;assert.match(stored,/^scrypt\$/);assert.notEqual(stored,'verylongpassword');
 }finally{await database.close();}
});
test('legacy business interpreter requires a verified business subscription before speech',async()=>{
 const {handler,database,calls}=await fixture();try{
  const signup=await invoke(handler,request('sign-up',{email:'owner@example.com',password:'verylongpassword',company:'Reception',native:true}));const token=signup.body.session.access_token;
  const headers={authorization:`Bearer ${token}`};
  const created=await invoke(handler,request('create-workspace',{company:'Front desk',useCase:'hospitality'},headers));assert.equal(created.status,200);assert.equal(created.body.workspace.name,'Front desk');
  const interpreted=await invoke(handler,request('interpret',{text:'Hello',pair:['en','es'],source:'en',workspace:'other-tenant'},headers));assert.equal(interpreted.status,403);assert.match(interpreted.body.error,/no active organization membership/i);assert.equal(calls.filter(call=>call.name==='reserve_business_turn').length,0);
 }finally{await database.close();}
});
test('legacy business interpreter delegates to Stripe trial metering and preserves translation',async()=>{
 const database=new PGlite();await database.exec(migration);await database.exec(await readFile(new URL('../neon/migrations/0003_module_control_plane.sql',import.meta.url),'utf8'));const accountId=workspaceId,calls=[];
 const bindings=[['business_starter','price_starter',4900],['business_growth','price_growth',9900],['business_scale','price_scale',24900]].map(([plan,product,amountMinor])=>({plan,product,amountMinor,channel:'stripe',environment:'sandbox',interval:'monthly',country:'US',currency:'USD',approved:true}));
 const businessEnvironment={...environment,AVELLO_BILLING_ENABLED:'1',AVELLO_BILLING_ENV:'sandbox',AVELLO_BILLING_PRODUCTS:JSON.stringify(bindings),AVELLO_BUSINESS_ORIGIN:'https://avello.example',AVELLO_METERED_SPEECH_ENABLED:'1'};
 const store={query:async(text,values=[])=>{const result=await database.query(text,values);return result.rows;},db:async(path)=>{if(path.startsWith('billing_members?'))return[{account_id:accountId,user_id:userId,role:'owner'}];if(path.startsWith('billing_accounts?'))return[{id:accountId,kind:'business',country:'US',industry:'hospitality'}];if(path.startsWith('billing_subscriptions?'))return[{plan:'business_starter',channel:'stripe',environment:'sandbox',status:'trialing',period_end:'2099-01-01T00:00:00Z',verified_at:'2026-10-01T00:00:00Z'}];if(path.startsWith('billing_usage?'))return[];return[];},rpc:async(name,args)=>{calls.push({name,args});if(name==='billing_reserve_usage')return true;if(name==='billing_settle_usage')return null;throw Error(`Unexpected RPC ${name}`);}};
 const handler=createBusinessHandler({environment:businessEnvironment,store,fetcher:async()=>{throw Error('Unexpected provider HTTP call');},providerFactory:()=>({translate:async()=>({translation:'Hola',source:'en',target:'es',tokens:4}),speak:async()=>Buffer.from('audio')})});
 try{const signup=await invoke(handler,request('sign-up',{email:'owner@example.com',password:'verylongpassword',company:'Reception',native:true}));await database.query("UPDATE avello_module_policies SET document=jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(document,'{stage}','\"INTERNAL_TESTING\"'),'{rolloutPercent}','100'),'{countries}','[\"US\"]'),'{plans}','[\"business_starter\"]'),'{testers}',$1::jsonb),'{pairs}',$2::jsonb) WHERE module_id='face-to-face'",[JSON.stringify([signup.body.session.user.id]),JSON.stringify([{source:'en',target:'es',provider:'openai',quality:'testing',input:true,output:true}])]);const headers={authorization:`Bearer ${signup.body.session.access_token}`};const result=await invoke(handler,request('interpret',{text:'Hello',pair:['en','es'],source:'en'},headers));assert.equal(result.status,200);assert.equal(result.body.translation,'Hola');assert.equal(result.body.billing.subscription.status,'trialing');assert.equal(calls.filter(call=>call.name==='billing_reserve_usage').length,1);assert.equal(calls.find(call=>call.name==='billing_reserve_usage').args.quota,30000);assert.equal(calls.some(call=>call.name==='reserve_business_turn'),false);}finally{await database.close();}
});
test('legacy workspace without active billing membership is denied before quota use',async()=>{
 const database=new PGlite();await database.exec(migration);
 const store={query:async(text,values=[])=>{const result=await database.query(text,values);return result.rows;},db:async()=>[],rpc:async(name,args)=>{const sig=signatures[name];const result=await database.query(`select public.${name}(${sig.map((t,i)=>`$${i+1}::${t}`).join(',')}) as result`,Object.values(args));return result.rows[0].result;}};
 const handler=createBusinessHandler({environment,store,fetcher:async url=>url.includes('/subscribers/')?Response.json({subscriber:{entitlements:{}}}):Response.json({}),providerFactory:()=>{throw Error('provider must not be called');}});
 try{const signup=await invoke(handler,request('sign-up',{email:'owner@example.com',password:'verylongpassword',company:'Front desk',native:true}));const headers={authorization:`Bearer ${signup.body.session.access_token}`};await invoke(handler,request('create-workspace',{company:'Front desk'},headers));const result=await invoke(handler,request('interpret',{text:'Hello',pair:['en','es'],source:'en'},headers));assert.equal(result.status,403);assert.match(result.body.error,/no active organization membership/i);assert.equal((await database.query('select count(*)::int as count from public.business_daily_usage')).rows[0].count,0);}finally{await database.close();}
});
