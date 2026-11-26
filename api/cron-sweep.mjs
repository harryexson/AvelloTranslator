// Scheduled settlement of abandoned (lease-lapsed) sessions. Intended for a Vercel Cron hitting this path.
// Authenticated by AVELLO_CRON_SECRET (Vercel sends it as `Authorization: Bearer <secret>`), never by a user token.
import { timingSafeEqual } from 'node:crypto';
import { createPostgrestStore } from '../entitlements/loader.mjs';
import { sweepExpiredSessions } from '../entitlements/sessions.mjs';

const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function createCronSweepHandler({ environment: e = process.env, fetcher = fetch, storeFactory } = {}) {
  const makeStore = storeFactory || (() => createPostgrestStore({ url: e.SUPABASE_URL, serviceKey: e.SUPABASE_SERVICE_ROLE_KEY, fetcher }));
  return async (req, res) => {
    const send = (status, value) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(value)); };
    try {
      if (e.AVELLO_SESSIONS_ENABLED !== '1') return send(503, { ok: false, error: 'Sessions are not enabled.' });
      if (!e.AVELLO_CRON_SECRET || !safeEqual(req.headers.authorization || '', `Bearer ${e.AVELLO_CRON_SECRET}`)) return send(401, { ok: false, error: 'Unauthorized.' });
      const url = new URL(req.url, 'http://localhost');
      const maxRows = Math.min(Math.max(parseInt(url.searchParams.get('maxRows') || '500', 10) || 500, 1), 10000);
      const settled = await sweepExpiredSessions(makeStore(), { maxRows });
      return send(200, { ok: true, settled });
    } catch (error) { send(503, { ok: false, error: 'Sweep failed.' }); }
  };
}
export default createCronSweepHandler();
