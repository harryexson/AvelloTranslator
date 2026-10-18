import { OpenAIProvider, interpret } from '../apps/api/providers.mjs';
import { activeBusinessEntitlement, languageCodes, scenarios } from '../business/catalog.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const env = process.env;
const cookieNames = ['avello_biz_access', 'avello_biz_refresh'];
export function createBusinessHandler({ fetcher = fetch, environment = env, providerFactory = config => new OpenAIProvider(config) } = {}) {
  const e = environment;
  const authReady = () => Boolean(e.SUPABASE_URL && e.SUPABASE_PUBLISHABLE_KEY);
  async function supabase(path, { token, body, method = 'GET', admin = false } = {}) {
    if (!authReady()) throw fail('Business accounts are being connected. Please try again shortly.', 503);
    if (admin && !e.SUPABASE_SERVICE_ROLE_KEY) throw fail('Business usage tracking is not connected yet.', 503);
    const key = admin ? e.SUPABASE_SERVICE_ROLE_KEY : e.SUPABASE_PUBLISHABLE_KEY;
    const response = await fetcher(e.SUPABASE_URL.replace(/\/$/, '') + path, {
      method, headers: { apikey: key, Authorization: `Bearer ${admin ? key : token || key}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) {
      if (response.status >= 500 || path.startsWith('/rest/')) throw fail('The business workspace could not be loaded. Please try again.', 503);
      throw fail(result?.msg || result?.error_description || 'Please check your sign-in details and try again.', response.status === 429 ? 429 : 401);
    }
    return result;
  }
  async function entitlement(userId) {
    if (!e.REVENUECAT_SECRET_API_KEY) return { active: false, configured: false };
    const response = await fetcher(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${e.REVENUECAT_SECRET_API_KEY}` }, signal: AbortSignal.timeout(15000),
    });
    if (response.status === 404) return { active: false, configured: true };
    if (!response.ok) throw fail('Your subscription could not be checked. Please retry.', 503);
    return { ...activeBusinessEntitlement(await response.json(), e.REVENUECAT_BUSINESS_ENTITLEMENT || 'avello_business', Date.now(), e.AVELLO_BUSINESS_ALLOW_SANDBOX === '1' && e.VERCEL_ENV !== 'production'), configured: true };
  }
  return async function handler(req, res) {
    const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, 'http://localhost');
    const action = url.searchParams.get('action') || 'state';
    const secure = !['127.0.0.1','localhost'].includes((req.headers.host || '').split(':')[0]);
    const origin = `${secure ? 'https' : 'http'}://${req.headers.host}`;
    const setSession = (session) => res.setHeader('Set-Cookie', [session.access_token, session.refresh_token].map((v, i) => `${cookieNames[i]}=${encodeURIComponent(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${i ? 2592000 : session.expires_in || 3600}${secure ? '; Secure' : ''}`));
    const clearSession = () => res.setHeader('Set-Cookie', cookieNames.map(n => `${n}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`));
    try {
      if (!['GET','POST'].includes(req.method)) throw fail('Method not allowed.', 405);
      if (req.method === 'GET' && !['config','state','identity'].includes(action)) throw fail('Use POST for this action.', 405);
      if (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== e.AVELLO_BUSINESS_ORIGIN) throw fail('Request origin is not allowed.', 403);
      if (req.method === 'POST' && !String(req.headers['content-type']).startsWith('application/json')) throw fail('Send a JSON request.', 415);
      if (action === 'config') return send(200, { configured: authReady(), billingConfigured: Boolean(e.REVENUECAT_SECRET_API_KEY), speechConfigured: Boolean(e.OPENAI_API_KEY && e.SUPABASE_SERVICE_ROLE_KEY), storeLinks: { apple: e.AVELLO_APP_STORE_URL || null, google: e.AVELLO_GOOGLE_PLAY_URL || null }, languageCodes, scenarios });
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
        const redirect = `${e.AVELLO_BUSINESS_ORIGIN || origin}/business.html?action=reset`;
        await supabase(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`, { method: 'POST', body: { email: body.email.trim().toLowerCase() } });
        return send(200, { message: 'If an account exists for that email, you’ll receive a password reset link shortly.' });
      }
      if (['sign-in','sign-up'].includes(action)) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || '') || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256) throw fail('Enter a valid email and a password with at least 8 characters.');
        if (action === 'sign-up' && (typeof body.company !== 'string' || body.company.trim().length < 2 || body.company.length > 100)) throw fail('Enter your organization name (2–100 characters).');
        const session = await supabase(action === 'sign-up' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body: { email: body.email.trim().toLowerCase(), password: body.password, ...(action === 'sign-up' ? { data: { company_name: body.company.trim(), use_case: Object.hasOwn(scenarios, body.useCase) ? body.useCase : 'hospitality' } } : {}) } });
        if (session.access_token) {
          if (body.native !== true) setSession(session);
          return send(200, { signedIn: true, ...(body.native === true ? { session } : {}) });
        }
        return send(200, { confirmationRequired: true, message: 'Check your email to confirm your account, then return here to sign in.' });
      }
      if (action === 'refresh') {
        const webRefresh = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith('avello_biz_refresh='));
        const refreshToken = body.refreshToken || (webRefresh ? decodeURIComponent(webRefresh.slice('avello_biz_refresh='.length)) : '');
        if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 4096) throw fail('Sign in again.', 401);
        const session = await supabase('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } });
        if (!body.refreshToken) { setSession(session); return send(200, { signedIn: true }); }
        return send(200, { session });
      }
      const cookies = Object.fromEntries((req.headers.cookie || '').split(';').filter(x => x.includes('=')).map(x => { const i = x.indexOf('='); return [x.slice(0,i).trim(), decodeURIComponent(x.slice(i+1))]; }));
      let token = (req.headers.authorization || '').replace(/^Bearer /, '') || cookies[cookieNames[0]];
      const native = Boolean(req.headers.authorization);
      let user;
      try { if (!token) throw fail('Please sign in.', 401); user = await supabase('/auth/v1/user', { token }); }
      catch (error) {
        if (native || !cookies[cookieNames[1]] || error.status !== 401) throw error;
        const session = await supabase('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: cookies[cookieNames[1]] } });
        setSession(session); token = session.access_token; user = await supabase('/auth/v1/user', { token });
      }
      if (!user?.id || !user.email_confirmed_at) throw fail('Confirm your email before continuing.', 403);
      if (action === 'sign-out') { clearSession(); await supabase('/auth/v1/logout?scope=local', { token, method: 'POST' }); return send(200, { signedOut: true }); }
      if (action === 'update-password') {
        if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256) throw fail('Use a password with at least 8 characters.');
        await supabase('/auth/v1/user', { token, method: 'PUT', body: { password: body.password } });
        clearSession(); return send(200, { message: 'Password updated. Sign in with your new password.' });
      }
      if (action === 'identity') return send(200, { user: { id: user.id, email: user.email } });
      let rows = await supabase(`/rest/v1/business_workspaces?owner_id=eq.${encodeURIComponent(user.id)}&select=id,name,use_case`, { token });
      let workspace = rows[0] || null;
      if (action === 'create-workspace') {
        if (!workspace) {
          const name = body.company?.trim();
          if (!name || name.length < 2 || name.length > 100) throw fail('Enter your organization name (2–100 characters).');
          rows = await supabase('/rest/v1/business_workspaces', { token, method: 'POST', body: { owner_id: user.id, name, use_case: Object.hasOwn(scenarios, body.useCase) ? body.useCase : 'hospitality' } }); workspace = rows[0];
        }
        return send(200, { workspace });
      }
      const subscription = await entitlement(user.id);
      if (action === 'state') return send(200, { user: { id: user.id, email: user.email }, workspace, subscription });
      if (action === 'interpret' && e.VERCEL_ENV === 'production') throw fail('Use the metered billing service for production interpretation.', 503);
      if (action !== 'interpret') throw fail('Unknown action.', 404);
      if (!workspace) throw fail('Create your company workspace first.', 403);
      if (!subscription.active) throw fail('An active Avello Business subscription is required. Subscribe in the mobile app using this same account, then refresh your subscription here.', 402);
      if (!e.OPENAI_API_KEY || !e.SUPABASE_SERVICE_ROLE_KEY) throw fail('The business speech service is not connected yet.', 503);
      if (!Array.isArray(body.pair) || body.pair.length !== 2 || body.pair[0] === body.pair[1] || !body.pair.every(x => languageCodes.includes(x)) || ![...body.pair,'auto'].includes(body.source)) throw fail('Choose two different supported languages.');
      const hasText = typeof body.text === 'string' && Boolean(body.text.trim()) && body.text.length <= 4000;
      const hasAudio = typeof body.audio === 'string' && body.audio.length > 0 && body.audio.length <= 3_000_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(body.audio) && ['audio/webm','audio/webm;codecs=opus','audio/mp4','audio/ogg','audio/ogg;codecs=opus'].includes(body.mime);
      if ((body.audio !== undefined ? !hasAudio || body.text !== undefined : !hasText)) throw fail('Enter a phrase or record a short message.');
      await supabase('/rest/v1/rpc/reserve_business_turn', { admin: true, method: 'POST', body: { workspace: workspace.id, turn_limit: Number(e.AVELLO_BUSINESS_DAILY_TURNS) || 1000 } });
      const provider = providerFactory({ key: e.OPENAI_API_KEY, models: { stt: e.SPEECH_RECOGNITION_MODEL || 'gpt-4o-mini-transcribe', translation: e.TRANSLATION_MODEL || 'gpt-4.1-mini', tts: e.TEXT_TO_SPEECH_MODEL || 'gpt-4o-mini-tts' } });
      const result = await interpret({ ...body, id: crypto.randomUUID(), mode: scenarios[workspace.use_case]?.label || 'Business' }, { context: [], version: 0 }, { recognition: provider, translation: provider, speech: provider }, AbortSignal.timeout(55000));
      return send(200, result);
    } catch (error) { return send(error.status || 503, { error: error.status ? error.message : 'The service is temporarily unavailable. Please try again.' }); }
  };
}
export default createBusinessHandler();
