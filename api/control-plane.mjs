import { createNeonIdentity, createNeonStore } from './neon.mjs';
import { createControlPlane, problem } from '../packages/control-plane/policy.mjs';

export function createControlPlaneHandler({environment=process.env,store=createNeonStore({environment})}={}) {
  const identity=createNeonIdentity(store), plane=createControlPlane(store);
  return async (req,res) => {
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
    try {
      const action=new URL(req.url,'http://localhost').searchParams.get('action') || 'overview';
      if (!['GET','POST'].includes(req.method)) throw problem('Method not allowed.',405);
      if ((action==='overview' && req.method!=='GET') || (action==='update' && req.method!=='POST') || !['overview','update'].includes(action)) throw problem('Unknown control operation.',400);
      const host=req.headers.host || '';
      const ownOrigin=`${/^(localhost|127\.0\.0\.1)(:|$)/.test(host)?'http':'https'}://${host}`;
      if (req.headers.origin && ![ownOrigin,environment.AVELLO_BUSINESS_ORIGIN].includes(req.headers.origin)) throw problem('Origin not allowed.');
      const bearer=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      const cookie=(req.headers.cookie || '').split(';').find(c=>c.trim().startsWith('avello_biz_access='))?.trim().slice(18);
      if (req.method==='POST' && !bearer && !req.headers.origin) throw problem('An origin is required for browser changes.');
      const user=await identity.identify(bearer || (cookie?decodeURIComponent(cookie):''));
      if (action==='overview') return send(200,await plane.overview(user.id));
      if (!String(req.headers['content-type']).startsWith('application/json')) throw problem('Use JSON.',415);
      let raw='';
      if (req.body!==undefined) raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
      else for await (const chunk of req) {raw+=chunk.toString();if(Buffer.byteLength(raw)>65536) throw problem('Configuration is too large.',413);}
      if (Buffer.byteLength(raw)>65536) throw problem('Configuration is too large.',413);
      let body;try {body=JSON.parse(raw);} catch {throw problem('Invalid JSON.',400);}
      if (!body || typeof body!=='object' || Array.isArray(body)) throw problem('Invalid configuration.',400);
      return send(200,await plane.update(user.id,body));
    } catch(error) {send(error.status || 503,{error:error.status?error.message:'Administration is unavailable. Check the server configuration and schema.'});}
  };
}
export const config={api:{bodyParser:false}};
export default createControlPlaneHandler();
