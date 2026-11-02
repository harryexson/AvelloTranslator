import {moduleAvailability} from '../packages/modules/registry.mjs';
import {desktopPolicy} from '../packages/modules/policy.mjs';
import {createNeonStore} from './neon.mjs';
import {validatePolicy} from '../packages/control-plane/policy.mjs';
export function createModulesHandler({environment=process.env,store=createNeonStore({environment})}={}) {
 return async function modulesHandler(req,res){
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'){res.statusCode=503;return res.end(JSON.stringify({error:'Remote conversation creation remains on release hold. Use the authorized control plane for settings.'}));}
  try {
   const rows=await store.query('SELECT module_id,version,document FROM public.avello_module_policies');
   const policies=new Map(rows.map(row=>[row.module_id,{...row,document:validatePolicy(row.document)}]));
   const face=policies.get('face-to-face'),policy=desktopPolicy(environment);
   const eligible=face && !face.document.emergencyStop && !['DISABLED','DEVELOPMENT'].includes(face.document.stage);
   policy.faceToFaceEnabled=Boolean(policy.faceToFaceEnabled && eligible);
   policy.enabledLanguages=policy.faceToFaceEnabled?[...new Set(face.document.pairs.flatMap(p=>[p.source,p.target]))].filter(code=>policy.enabledLanguages.includes(code)):[];
   res.statusCode=200;res.end(JSON.stringify({version:2,modules:moduleAvailability().map(m=>({...m,stage:policies.get(m.id)?.document.stage || 'DISABLED',policyVersion:policies.get(m.id)?.version || null})),configurationWritable:false,policy}));
  } catch {res.statusCode=503;res.end(JSON.stringify({error:'Module configuration is unavailable. No access has been granted.',policy:{faceToFaceEnabled:false,enabledLanguages:[],callsEnabled:false,meetingsEnabled:false,streamingEnabled:false}}));}
 };
}
export default createModulesHandler();
