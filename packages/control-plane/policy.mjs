import { createHash } from 'node:crypto';
import { languageCodes } from '../../business/catalog.mjs';
import { modules } from '../modules/registry.mjs';

export const stages = ['DISABLED','DEVELOPMENT','INTERNAL_TESTING','BETA','RELEASE_CANDIDATE','PRODUCTION'];
export const problem = (message, status = 403) => Object.assign(new Error(message), {status});
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const keys = (object, allowed) => object && typeof object === 'object' && !Array.isArray(object) && Object.keys(object).every(key => allowed.includes(key));
const boundedList = (value, valid, max = 250) => Array.isArray(value) && value.length <= max && new Set(value.map(x=>JSON.stringify(x))).size === value.length && value.every(valid);

export function validatePolicy(value) {
  if (!keys(value,['stage','emergencyStop','rolloutPercent','countries','plans','testers','pairs','capabilities','limits'])) throw problem('Invalid policy fields.',400);
  if (!stages.includes(value.stage) || typeof value.emergencyStop !== 'boolean' || !Number.isInteger(value.rolloutPercent) || value.rolloutPercent < 0 || value.rolloutPercent > 100) throw problem('Invalid release policy.',400);
  if (!boundedList(value.countries, x=>typeof x==='string' && /^[A-Z]{2}$/.test(x)) || !boundedList(value.plans,x=>typeof x==='string' && /^[a-z][a-z0-9_]{0,60}$/.test(x)) || !boundedList(value.testers,uuid)) throw problem('Invalid eligibility restrictions.',400);
  if (!boundedList(value.pairs,p=>keys(p,['source','target','provider','quality','input','output']) && languageCodes.includes(p.source) && languageCodes.includes(p.target) && p.source!==p.target && p.provider==='openai' && ['candidate','testing','certified'].includes(p.quality) && p.input===true && p.output===true,500)) throw problem('Invalid directional language capability.',400);
  if (new Set(value.pairs.map(p=>`${p.source}:${p.target}`)).size !== value.pairs.length) throw problem('Only one provider route per direction is allowed.',400);
  const capabilities=['microphone','camera','captions','screenShare','recording'];
  if (!keys(value.capabilities,capabilities) || !capabilities.every(k=>typeof value.capabilities[k]==='boolean')) throw problem('Invalid capabilities.',400);
  const ranges={participants:[2,100],durationSeconds:[60,14400],concurrentSessions:[1,10]};
  if (!keys(value.limits,Object.keys(ranges)) || !Object.entries(ranges).every(([k,[min,max]])=>Number.isInteger(value.limits[k]) && value.limits[k]>=min && value.limits[k]<=max)) throw problem('Invalid session limits.',400);
  if (value.stage==='PRODUCTION' && value.pairs.some(p=>p.quality!=='certified')) throw problem('Production requires certified directional language pairs.',400);
  return structuredClone(value);
}

export function evaluatePolicy(row, context) {
  if (!row || !modules.some(m=>m.id===row.module_id)) throw problem('Module configuration is unavailable.',503);
  const policy=validatePolicy(row.document);
  if (!uuid(context.userId) || !context.entitled) throw problem('An eligible signed-in account is required.');
  if (policy.emergencyStop || ['DISABLED','DEVELOPMENT'].includes(policy.stage)) throw problem('This module is currently unavailable.');
  if (policy.stage!=='PRODUCTION' && !policy.testers.includes(context.userId)) throw problem('This module is limited to approved testers.');
  if (!policy.countries.includes(context.country) || !policy.plans.includes(context.plan)) throw problem('This module is unavailable for your account or region.');
  const bucket=createHash('sha256').update(`${row.module_id}:${context.userId}`).digest().readUInt32BE(0)%100;
  if (bucket>=policy.rolloutPercent) throw problem('This account is outside the current rollout.');
  const directions=context.directions || [];
  if (!directions.length || directions.some(([source,target])=>!policy.pairs.some(p=>p.source===source && p.target===target))) throw problem('This language direction is not activated.');
  if ((context.capabilities || []).some(capability=>policy.capabilities[capability]!==true)) throw problem('This media capability is not enabled.');
  return {version:row.version, module:row.module_id, limits:policy.limits, capabilities:policy.capabilities, routes:directions.map(([source,target])=>policy.pairs.find(p=>p.source===source && p.target===target))};
}

export function createControlPlane(store) {
  async function roles(userId) {return (await store.query('SELECT role FROM public.avello_platform_roles WHERE user_id=$1 AND revoked_at IS NULL',[userId])).map(r=>r.role);}
  async function snapshot(moduleId) {return (await store.query('SELECT module_id,version,document FROM public.avello_module_policies WHERE module_id=$1',[moduleId]))[0];}
  async function authorize(moduleId, context) {return evaluatePolicy(await snapshot(moduleId),context);}
  async function overview(userId) {
    const granted=await roles(userId);
    if (!granted.some(r=>['platform_admin','release_manager','auditor'].includes(r))) throw problem('Platform administrator access is required.');
    return {roles:granted,policies:await store.query('SELECT module_id,version,document,updated_at FROM public.avello_module_policies ORDER BY module_id'),audit:await store.query('SELECT sequence,module_id,version,reason,created_at,previous_hash,entry_hash FROM public.avello_control_audit ORDER BY sequence DESC LIMIT 50')};
  }
  async function update(userId, input) {
    if (!(await roles(userId)).includes('platform_admin')) throw problem('Platform administrator access is required.');
    if (!modules.some(m=>m.id===input.module) || !Number.isInteger(input.expectedVersion) || typeof input.reason!=='string' || input.reason.trim().length<8 || input.reason.length>500) throw problem('Provide a valid module, version, and change reason.',400);
    const policy=validatePolicy(input.policy);
    try {
      const rows=await store.query('SELECT public.avello_update_module($1,$2,$3,$4::jsonb,$5) AS version',[userId,input.module,input.expectedVersion,JSON.stringify(policy),input.reason.trim()]);
      return {version:rows[0].version};
    } catch(error) {
      if (/version conflict/.test(error.message)) throw problem('This configuration changed. Refresh before saving.',409);
      if (/release gates|Release manager/.test(error.message)) throw problem('Independent release approval and all seven gates are required.');
      throw problem('The configuration was not saved.',503);
    }
  }
  return {roles,snapshot,authorize,overview,update};
}
