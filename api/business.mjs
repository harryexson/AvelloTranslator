import { randomUUID } from 'node:crypto';
import { OpenAIProvider, interpret } from '../apps/api/providers.mjs';
import { languageCodes, scenarios } from '../business/catalog.mjs';
import { businessStripeCheckoutReady, getPlan } from '../billing/catalog.mjs';
import { isEntitled } from '../billing/verification.mjs';
import { createBillingHandler } from './billing.mjs';
import { createNeonIdentity, createNeonStore } from './neon.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const env = process.env;
const cookieNames = ['avello_biz_access', 'avello_biz_refresh'];
export function createBusinessHandler({ fetcher = fetch, environment = env, providerFactory = config => new OpenAIProvider(config), store = createNeonStore({ environment, fetcher }) } = {}) {
  const e = environment;
  const auth = createNeonIdentity(store);
  const meteredBilling = createBillingHandler({ environment:e, fetcher, providerFactory, store });
  const authReady = () => Boolean(e.DATABASE_URL);
  async function entitlement(userId) {
    const memberships=await store.db(`billing_members?user_id=eq.${userId}&revoked_at=is.null`);
    for(const member of memberships){
      const accounts=await store.db(`billing_accounts?id=eq.${member.account_id}&kind=eq.business`);if(!accounts[0])continue;
      const rows=await store.db(`billing_subscriptions?account_id=eq.${member.account_id}`),subscription=rows[0];
      const active=Boolean(e.AVELLO_BILLING_ENABLED==='1'&&subscription?.channel==='stripe'&&subscription.environment===(e.AVELLO_BILLING_ENV||'sandbox')&&(e.VERCEL_ENV!=='production'||subscription.environment==='production')&&getPlan(subscription.plan)?.id.startsWith('business_')&&isEntitled(subscription,Date.now(),Infinity));
      if(active)return{active:true,configured:true,channel:'stripe',plan:subscription.plan,periodEnd:subscription.period_end};
    }
    return { active:false, configured:Boolean(e.DATABASE_URL) };
  }
  return async function handler(req, res) {
    const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, 'http://localhost');
    const action = url.searchParams.get('action') || 'state';
    const secure = !['127.0.0.1','localhost'].includes((req.headers.host || '').split(':')[0]);
    const origin = `${secure ? 'https' : 'http'}://${req.headers.host}`;
    const setSession = (session) => res.setHeader('Set-Cookie', [session.access_token, session.refresh_token].map((v, i) => `${cookieNames[i]}=${encodeURIComponent(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${i ? 2592000 : session.expires_in || 3600}${secure ? '; Secure' : ''}`));
    const clearSession = () => auth.clear(res, secure);
    try {
      if (!['GET','POST'].includes(req.method)) throw fail('Method not allowed.', 405);
      if (req.method === 'GET' && !['config','state','identity'].includes(action)) throw fail('Use POST for this action.', 405);
      if (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== e.AVELLO_BUSINESS_ORIGIN) throw fail('Request origin is not allowed.', 403);
      if (req.method === 'POST' && !String(req.headers['content-type']).startsWith('application/json')) throw fail('Send a JSON request.', 415);
      if (action === 'config') return send(200, { configured: authReady(), billingConfigured: businessStripeCheckoutReady(e), speechConfigured: Boolean(e.OPENAI_API_KEY && e.DATABASE_URL && e.AVELLO_METERED_SPEECH_ENABLED === '1'), storeLinks: { apple: e.AVELLO_APP_STORE_URL || null, google: e.AVELLO_GOOGLE_PLAY_URL || null }, languageCodes, scenarios });
      if (!authReady()) throw fail('Business accounts are being connected. Sign-up will be available once setup is complete.', 503);
      let body = req.body;
      if (req.method === 'POST' && body === undefined) {
        let input = ''; for await (const chunk of req) { input += chunk; if (Buffer.byteLength(input) > 3_500_000) throw fail('Please use a shorter recording.', 413); }
        try { body = JSON.parse(input || '{}'); } catch { throw fail('Invalid request.'); }
      }
      body ||= {};
      if (Buffer.byteLength(JSON.stringify(body)) > 3_500_000) throw fail('Please use a shorter recording.', 413);
      if (action === 'recover') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || '')) throw fail('Enter your work email first.');
        throw fail('Password recovery is unavailable until an email delivery provider is connected.', 503);
      }
      if (['sign-in','sign-up'].includes(action)) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || '') || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256) throw fail('Enter a valid email and a password with at least 8 characters.');
        if (action === 'sign-up' && (typeof body.company !== 'string' || body.company.trim().length < 2 || body.company.length > 100)) throw fail('Enter your organization name (2–100 characters).');
        const email = body.email.trim().toLowerCase();
        const user = action === 'sign-up' ? await auth.signUp(email, body.password) : await auth.signIn(email, body.password);
        const session = await auth.issue(user, body.native === true, res, secure);
        if (body.native !== true) setSession(session);
        return send(200, { signedIn: true, ...(body.native === true ? { session } : {}) });
      }
      if (action === 'refresh') {
        const webRefresh = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith('avello_biz_refresh='));
        const refreshToken = body.refreshToken || (webRefresh ? decodeURIComponent(webRefresh.slice('avello_biz_refresh='.length)) : '');
        if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 4096) throw fail('Sign in again.', 401);
        const session = await auth.refresh(refreshToken, Boolean(body.refreshToken), res, secure);
        if (!body.refreshToken) { setSession(session); return send(200, { signedIn: true }); }
        return send(200, { session });
      }
      const cookies = Object.fromEntries((req.headers.cookie || '').split(';').filter(x => x.includes('=')).map(x => { const i = x.indexOf('='); return [x.slice(0,i).trim(), decodeURIComponent(x.slice(i+1))]; }));
      let token = (req.headers.authorization || '').replace(/^Bearer /, '') || cookies[cookieNames[0]];
      const native = Boolean(req.headers.authorization);
      let user;
      try { if (!token) throw fail('Please sign in.', 401); user = await auth.identify(token); }
      catch (error) {
        if (native || !cookies[cookieNames[1]] || error.status !== 401) throw error;
        const session = await auth.refresh(cookies[cookieNames[1]], false, res, secure);
        setSession(session); token = session.access_token; user = await auth.identify(token);
      }
      if (!user?.id) throw fail('Please sign in.', 401);
      if (action === 'sign-out') { clearSession(); await auth.signOut(token, cookies[cookieNames[1]]); return send(200, { signedOut: true }); }
      if (action === 'update-password') {
        throw fail('Password reset is unavailable until an email delivery provider is connected.', 503);
      }
      if (action === 'identity') return send(200, { user: { id: user.id, email: user.email } });
      if(action==='interpret'){
        const memberships=await store.db(`billing_members?user_id=eq.${user.id}&revoked_at=is.null`);let accountId='';
        for(const member of memberships){const accounts=await store.db(`billing_accounts?id=eq.${member.account_id}&kind=eq.business`);if(accounts[0]){accountId=accounts[0].id;break;}}
        if(!accountId)throw fail('This login has no active organization membership. Sign in with the owner account or ask an organization owner to invite this email.',403);
        req.url='/api/billing?action=interpret';req.body={...body,account:accountId,requestId:uuid(body.requestId)?body.requestId:randomUUID()};
        return await meteredBilling(req,res);
      }
      let rows = await store.query('SELECT id,name,use_case FROM public.business_workspaces WHERE owner_id=$1', [user.id]);
      let workspace = rows[0] || null;
      if (action === 'create-workspace') {
        if (!workspace) {
          const name = body.company?.trim();
          if (!name || name.length < 2 || name.length > 100) throw fail('Enter your organization name (2–100 characters).');
          rows = await store.query('INSERT INTO public.business_workspaces(owner_id,name,use_case) VALUES($1,$2,$3) RETURNING id,name,use_case', [user.id,name,Object.hasOwn(scenarios, body.useCase) ? body.useCase : 'hospitality']); workspace = rows[0];
        }
        return send(200, { workspace });
      }
      const subscription = await entitlement(user.id);
      if (action === 'state') return send(200, { user: { id: user.id, email: user.email }, workspace, subscription });
      if (action === 'interpret' && e.VERCEL_ENV === 'production') throw fail('Use the metered billing service for production interpretation.', 503);
      if (action !== 'interpret') throw fail('Unknown action.', 404);
      if (!workspace) throw fail('Create your company workspace first.', 403);
      if (!subscription.active) throw fail('An active Speakira Business Stripe trial or subscription is required. Choose a business plan on this website, then refresh access here.', 402);
      if (!e.OPENAI_API_KEY || !e.DATABASE_URL) throw fail('The business speech service is not connected yet.', 503);
      if (!Array.isArray(body.pair) || body.pair.length !== 2 || body.pair[0] === body.pair[1] || !body.pair.every(x => languageCodes.includes(x)) || ![...body.pair,'auto'].includes(body.source)) throw fail('Choose two different supported languages.');
      const hasText = typeof body.text === 'string' && Boolean(body.text.trim()) && body.text.length <= 4000;
      const hasAudio = typeof body.audio === 'string' && body.audio.length > 0 && body.audio.length <= 3_000_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(body.audio) && ['audio/webm','audio/webm;codecs=opus','audio/mp4','audio/ogg','audio/ogg;codecs=opus'].includes(body.mime);
      if ((body.audio !== undefined ? !hasAudio || body.text !== undefined : !hasText)) throw fail('Enter a phrase or record a short message.');
      await store.rpc('reserve_business_turn', { workspace: workspace.id, turn_limit: Number(e.AVELLO_BUSINESS_DAILY_TURNS) || 1000 });
      const provider = providerFactory({ key: e.OPENAI_API_KEY, models: { stt: e.SPEECH_RECOGNITION_MODEL || 'gpt-4o-mini-transcribe', translation: e.TRANSLATION_MODEL || 'gpt-4.1-mini', tts: e.TEXT_TO_SPEECH_MODEL || 'gpt-4o-mini-tts' } });
      const result = await interpret({ ...body, id: crypto.randomUUID(), mode: scenarios[workspace.use_case]?.label || 'Business' }, { context: [], version: 0 }, { recognition: provider, translation: provider, speech: provider }, AbortSignal.timeout(55000));
      return send(200, result);
    } catch (error) {
      if (!error.status) {
        const diagnosticMessage = String(error.message || '')
          .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted connection string]')
          .replace(/\bsk-[A-Za-z0-9_-]+\b/g, '[redacted key]')
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
          .slice(0, 300);
        console.error('Speakira business API internal failure', {
          action,
          method: req.method,
          name: typeof error.name === 'string' ? error.name.slice(0, 80) : 'Error',
          code: typeof error.code === 'string' ? error.code.slice(0, 80) : null,
          causeCode: typeof error.cause?.code === 'string' ? error.cause.code.slice(0, 80) : null,
          sourceErrorName: typeof error.sourceError?.name === 'string' ? error.sourceError.name.slice(0, 80) : null,
          sourceErrorCode: typeof error.sourceError?.code === 'string' ? error.sourceError.code.slice(0, 80) : null,
          sourceCauseCode: typeof error.sourceError?.cause?.code === 'string' ? error.sourceError.cause.code.slice(0, 80) : null,
          message: diagnosticMessage,
        });
      }
      return send(error.status || 503, { error: error.status ? error.message : 'The service is temporarily unavailable. Please try again.' });
    }
  };
}
export default createBusinessHandler();
