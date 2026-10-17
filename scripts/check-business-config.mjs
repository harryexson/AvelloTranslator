import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
let local={};try{local=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'));}catch{}
const env={...local,...process.env};
for(const name of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_API_VERSION','REVENUECAT_WEBHOOK_AUTHORIZATION','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','REVENUECAT_SECRET_API_KEY','OPENAI_API_KEY','EXPO_PUBLIC_BUSINESS_URL','EXPO_PUBLIC_REVENUECAT_APPLE_KEY','EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY'])console.log(`${name}: ${env[name]?.trim()?'set':'missing'}`);
console.log('Keys are never printed. Schema application and store product configuration must also be verified.');
