// This entry point explicitly enables loopback-only, origin-checked preview sessions.
process.env.AVELLO_LOCAL_PREVIEW='1';
process.env.API_HOST='127.0.0.1';
process.env.PORT='8787';
process.env.AVELLO_WEB_ORIGIN='http://127.0.0.1:8081';
await import('../apps/api/server.mjs');
