import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { productBindings } from '../billing/catalog.mjs';
let local={};try{local=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'));}catch{}
let mobile={};try{mobile=parseEnv(readFileSync(new URL('../apps/mobile/.env',import.meta.url),'utf8'));}catch{}
const env={...local,...mobile,...process.env};
for(const name of [
  'DATABASE_URL','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_API_VERSION','AVELLO_BUSINESS_ORIGIN',
  'REVENUECAT_SECRET_API_KEY','REVENUECAT_WEBHOOK_AUTHORIZATION','OPENAI_API_KEY',
  'EXPO_PUBLIC_BUSINESS_URL','EXPO_PUBLIC_REVENUECAT_APPLE_KEY','EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY','EXPO_PUBLIC_REVENUECAT_CONSUMER_OFFERING',
])console.log(`${name}: ${env[name]?.trim()?'set':'missing'}`);
console.log(`AVELLO_BILLING_ENV: ${env.AVELLO_BILLING_ENV||'sandbox'}`);
console.log(`AVELLO_BILLING_ENABLED: ${env.AVELLO_BILLING_ENABLED==='1'?'enabled':'disabled'}`);
try {
  const bindings=productBindings(env);
  const sandbox=bindings.filter(b=>b.environment==='sandbox'&&b.approved===true);
  console.log(`Approved sandbox product bindings: ${sandbox.length} (${sandbox.filter(b=>b.channel==='stripe').length} Stripe, ${sandbox.filter(b=>b.channel==='apple').length} Apple, ${sandbox.filter(b=>b.channel==='google').length} Google)`);
} catch {
  console.log('Approved sandbox product bindings: invalid configuration (product IDs withheld)');
}
console.log('Keys and product IDs are never printed. Confirm the Neon migration and provider webhook delivery separately.');
