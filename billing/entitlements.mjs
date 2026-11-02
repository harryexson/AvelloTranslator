import {modules} from '../packages/modules/registry.mjs';
import {evaluatePolicy} from '../packages/control-plane/policy.mjs';

/** Resolves the intersection; it never upgrades an expired or unverified billing snapshot.
 * The input state must come from billing.accountState on the server, never request JSON.
 */
export function resolveEntitlements(state, policies, userId) {
 const workspace=state.account;
 const eligible=Boolean(state.canInterpret && state.speechEnabled && state.plan && state.usage?.remainingSeconds>0);
 const access=modules.map(module=>{
  const row=policies.find(p=>p.module_id===module.id);
  const base={id:module.id,allowed:false,policyVersion:row?.version || null,languagePairs:[],limits:null};
  // Remote commercial allocations and transport certification are not yet approved.
  if(module.id!=='face-to-face') return {...base,reason:'remote_module_release_hold'};
  if(!eligible) return {...base,reason:state.usage?.remainingSeconds<=0?'allowance_exhausted':'workspace_not_eligible'};
  const routes=[];let limits=null;
  for(const pair of row?.document?.pairs || []) {
   try {
    const grant=evaluatePolicy(row,{userId,entitled:eligible,country:workspace.country,plan:state.plan.id,directions:[[pair.source,pair.target]],capabilities:['microphone','captions']});
    routes.push({source:pair.source,target:pair.target});limits=grant.limits;
   } catch(error) {if(!error.status)throw error;}
  }
  return {...base,allowed:routes.length>0,languagePairs:routes,limits,reason:routes.length?null:!workspace.country?'country_required':'module_or_language_unavailable'};
 });
 return {workspaceId:workspace.id,workspaceType:workspace.kind==='consumer'?'PERSONAL':'ORGANIZATION',role:state.role,plan:state.plan?.id || null,subscription:state.subscription,allowance:state.usage,modules:access,deviceLimit:null,seats:state.plan?.seats ?? null,locations:state.plan?.locations ?? null,premiumVoices:false,recording:false,transcriptRetentionDays:null};
}
