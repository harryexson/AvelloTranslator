// Scheduled settlement of abandoned (lease-lapsed) sessions. Intended for a Vercel Cron hitting this path.
// Auth is by a shared secret in the Authorization header, never a user token. Vercel AUTOMATICALLY sends
// `Authorization: Bearer <CRON_SECRET>` on cron invocations when an env var named exactly `CRON_SECRET` is set,
// so that is the primary name; `AVELLO_CRON_SECRET` is accepted as a fallback for non-Vercel schedulers/CLI.
import { timingSafeEqual } from 'node:crypto';
import { createPostgrestStore } from '../entitlements/loader.mjs';
import { sweepExpiredSessions } from '../entitlements/sessions.mjs';

const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const authorized = (e, header) => [e.CRON_SECRET, e.AVELLO_CRON_SECRET].some((s) => s && safeEqual(header || '', `Bearer ${s}`));

export function createCronSweepHandler({ environment: e = process.env, fetcher = fetch, storeFactory } = {}) {
  const makeStore = storeFactory || (() => createPostgrestStore({ url: e.SUPABASE_URL, serviceKey: e.SUPABASE_SERVICE_ROLE_KEY, fetcher }));
  return async (req, res) => {
    const send = (status, value) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(value)); };
    try {
      if (e.AVELLO_SESSIONS_ENABLED !== '1') return send(503, { ok: false, error: 'Sessions are not enabled.' });
      if (!(e.CRON_SECRET || e.AVELLO_CRON_SECRET) || !authorized(e, req.headers.authorization)) return send(401, { ok: false, error: 'Unauthorized.' });
      const url = new URL(req.url, 'http://localhost');
      const maxRows = Math.min(Math.max(parseInt(url.searchParams.get('maxRows') || '500', 10) || 500, 1), 10000);
      const settled = await sweepExpiredSessions(makeStore(), { maxRows });
      return send(200, { ok: true, settled });
    } catch (error) { send(503, { ok: false, error: 'Sweep failed.' }); }
  };
}
export default createCronSweepHandler();
