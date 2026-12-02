import {createModulesHandler} from './api/modules.mjs';
import {createControlPlaneHandler} from './api/control-plane.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createBillingHandler } from './api/billing.mjs';
import { createBusinessHandler } from './api/business.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
let localEnvironment = {};
try { localEnvironment = parseEnv(await readFile(path.join(root, '.env'), 'utf8')); } catch {}
const billingHandler = createBillingHandler({ environment: { ...localEnvironment, ...process.env } });
const businessHandler = createBusinessHandler({ environment: { ...localEnvironment, ...process.env } });
const modulesHandler = createModulesHandler({environment:{...localEnvironment,...process.env}});
const controlPlaneHandler = createControlPlaneHandler({environment:{...localEnvironment,...process.env}});
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.md': 'text/plain', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/modules') return await modulesHandler(req,res);
    if (pathname === '/api/control-plane') return await controlPlaneHandler(req,res);
    if (pathname === '/api/billing') return await billingHandler(req, res);
    if (pathname === '/api/business') return await businessHandler(req, res);
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    const allowed = ['showcase.html', 'showcase.css', 'showcase.js', 'developer.html', 'developer.css', 'developer.js', 'assets/speakira-video-conversation.png', 'index.html', 'styles.css', 'app.js', 'design-tokens.json', 'DESIGN-SYSTEM.md', 'README.md', 'assets/speakira-front-desk.jpg', 'assets/speakira-shared-journey.jpg', 'assets/speakira-colleagues.jpg', 'assets/speakira-original-hero.jpg', 'assets/speakira-campus-shared-phone.jpg', 'assets/speakira-airport-help.jpg', 'assets/speakira-restaurant-order.jpg', 'business.html', 'business.css', 'business.js', 'business-landing.js', 'business/catalog.mjs', 'billing/catalog.mjs', 'billing/stripe-environment.mjs', 'billing/access-presentation.mjs', 'billing.html', 'billing.js', 'billing.css', 'personal.html', 'personal.js', 'personal.css'];
    if (!allowed.includes(name)) { res.writeHead(404); res.end('Not found'); return; }
    const file = await readFile(path.join(root, name));
    res.writeHead(200, { 'Content-Type': `${types[path.extname(name)] || 'text/plain'}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    res.end(file);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(Number(process.env.PORT) || 4173, '127.0.0.1', () => console.log(`Speakira preview: http://127.0.0.1:${Number(process.env.PORT) || 4173}`));
