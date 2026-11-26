#!/usr/bin/env node
// Manual / external-scheduler entry point for settling abandoned sessions. Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
// from the environment. Prints the number of sessions settled. No-op-safe to run repeatedly.
import { createPostgrestStore } from '../entitlements/loader.mjs';
import { sweepExpiredSessions } from '../entitlements/sessions.mjs';

const maxRows = Math.min(Math.max(parseInt(process.argv[2] || '500', 10) || 500, 1), 10000);
try {
  const store = createPostgrestStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY });
  const settled = await sweepExpiredSessions(store, { maxRows });
  console.log(JSON.stringify({ ok: true, settled }));
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exitCode = 1;
}
