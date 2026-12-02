import {stripeEnvironmentReady} from './stripe-environment.mjs';
/** @typedef {'free'|'plus'|'pro'|'max'|'business_starter'|'business_growth'|'business_scale'|'enterprise'} PlanId */
/** @typedef {{id:PlanId,name:string,audience:'consumer'|'business',currency:'USD',prices:{monthly:number|null,annual:number|null},minutes:number|null,seats:number|null,locations:number|null,status:'proposed',effectiveAt:null,features:string[]}} Plan */
const make = (id, name, audience, monthly, annual, minutes, seats, locations, features) => ({ id, name, audience, currency:'USD', prices:{monthly,annual}, minutes,seats,locations,status:'proposed',effectiveAt:null,features });
/** @type {ReadonlyArray<Plan>} */
export const plans = Object.freeze([
  make('free','Free','consumer',0,0,10,1,1,['Two-way interpretation','Conversation repair']),
  make('plus','Plus','consumer',599,4999,60,1,1,['Two-way interpretation','Conversation repair']),
  make('pro','Pro','consumer',1299,9999,180,1,1,['Two-way interpretation','Conversation repair','Local transcript export']),
  make('max','Max','consumer',2499,19999,360,1,1,['Two-way interpretation','Conversation repair','Local transcript export']),
  make('business_starter','Business Starter','business',4900,null,500,3,1,['Shared-device conversations','Usage dashboard']),
  make('business_growth','Business Growth','business',9900,null,1200,10,1,['Shared-device conversations','Usage dashboard','Multiple staff accounts']),
  make('business_scale','Business Scale','business',24900,null,3000,30,3,['Shared-device conversations','Usage dashboard','Multiple staff accounts']),
  make('enterprise','Enterprise','business',null,null,null,null,null,['Contact sales for a tailored contract']),
].map(p => Object.freeze({...p,prices:Object.freeze(p.prices),features:Object.freeze(p.features)})));
export const BUSINESS_TRIAL_DAYS = 14;
const businessPlanIds = ['business_starter','business_growth','business_scale'];
export const passes = Object.freeze([{id:'travel_7',days:7,amountMinor:499,currency:'USD',minutes:null,regions:[],enabled:false,renewing:false},{id:'travel_30',days:30,amountMinor:999,currency:'USD',minutes:null,regions:[],enabled:false,renewing:false}]);
export const addons = Object.freeze([{id:'minutes_500',amountMinor:3900},{id:'minutes_1500',amountMinor:9900},{id:'seats_5',amountMinor:1500},{id:'location',amountMinor:2900}].map(a=>({...a,currency:'USD',enabled:false})));
export const warningThresholds = [75,90,100];
export const roles = Object.freeze({owner:['billing','staff','usage','interpret'],admin:['staff','usage','interpret'],staff:['interpret'],viewer:['usage']});
export const getPlan = id => plans.find(p=>p.id===id);
export function formatPrice(minor, currency='USD', locale='en-US') { if(minor===null)return 'Contact sales'; if(!Number.isSafeInteger(minor)||minor<0)throw Error('Invalid amount');return new Intl.NumberFormat(locale,{style:'currency',currency}).format(minor/100); }
export function monthWindow(at=Date.now(), anchorDay=1) { if(!Number.isInteger(anchorDay)||anchorDay<1||anchorDay>28)throw Error('Anchor day must be 1–28');const d=new Date(at);if(!Number.isFinite(d.getTime()))throw Error('Invalid date');let y=d.getUTCFullYear(),m=d.getUTCMonth();if(d.getUTCDate()<anchorDay)m--;return{start:new Date(Date.UTC(y,m,anchorDay)).toISOString(),end:new Date(Date.UTC(y,m+1,anchorDay)).toISOString()}; }
export function quotaSummary(usedSeconds, plan) { const limitSeconds=(plan.minutes||0)*60;return{usedSeconds,limitSeconds,remainingSeconds:Math.max(0,limitSeconds-usedSeconds),warning:warningThresholds.filter(t=>usedSeconds>=limitSeconds*t/100).at(-1)||0}; }
/** Server-only product configuration. Never use a client-supplied price or product. */
export function productBindings(environment) {
  let bindings;try{bindings=JSON.parse(environment.AVELLO_BILLING_PRODUCTS||'[]');}catch{throw Error('Invalid billing product configuration');}
  if(!Array.isArray(bindings))throw Error('Invalid product bindings');
  for(const b of bindings){const p=getPlan(b.plan);if(!p||p.id==='free'||p.id==='enterprise'||!['apple','google','stripe'].includes(b.channel)||!['sandbox','production'].includes(b.environment)||!['monthly','annual'].includes(b.interval)||!Number.isSafeInteger(b.amountMinor)||b.amountMinor<1||!/^[A-Z]{3}$/.test(b.currency)||!/^[A-Z]{2}$/.test(b.country)||typeof b.product!=='string'||!b.product||p.prices[b.interval]===null||b.amountMinor!==p.prices[b.interval]||b.currency!==p.currency)throw Error('Invalid product binding');}
  return bindings;
}
export function businessStripeCheckoutReady(environment) {
  if(!stripeEnvironmentReady(environment))return false;
  if(environment.AVELLO_BILLING_ENABLED!=='1'||!environment.STRIPE_SECRET_KEY||!environment.STRIPE_API_VERSION||!environment.STRIPE_WEBHOOK_SECRET||!environment.AVELLO_BUSINESS_ORIGIN?.startsWith('https://'))return false;
  const mode=environment.VERCEL_ENV==='production'?'production':(environment.AVELLO_BILLING_ENV||'sandbox');
  let bindings;try{bindings=productBindings(environment);}catch{return false;}
  return businessPlanIds.every(plan=>bindings.some(b=>b.plan===plan&&b.channel==='stripe'&&b.environment===mode&&b.interval==='monthly'&&b.country==='US'&&b.currency==='USD'&&b.approved===true));
}
export function approvedProduct(environment, query) { const b=productBindings(environment).find(b=>Object.entries(query).every(([k,v])=>b[k]===v));if(!b||b.approved!==true||environment.AVELLO_BILLING_ENABLED!=='1'||(environment.VERCEL_ENV==='production'&&b.environment!=='production'))throw Object.assign(Error('Billing is not approved or configured for this offer.'),{status:503});return b; }
