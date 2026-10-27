import {createHmac,timingSafeEqual} from 'node:crypto';
import {getPlan,productBindings} from './catalog.mjs';
export const billingError=(message,status=400)=>Object.assign(Error(message),{status});
export function equalSecret(actual,expected){if(typeof actual!=='string'||typeof expected!=='string'||!expected)return false;const a=Buffer.from(actual),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);}
export function verifyStripeSignature(raw,header,secret,now=Date.now()){
  if(!secret||typeof header!=='string')throw billingError('Webhook signature required.',401);
  const parts=header.split(',').map(x=>x.split('=')),timestamp=parts.find(([k])=>k==='t')?.[1];
  if(!/^\d+$/.test(timestamp||'')||Math.abs(now/1000-Number(timestamp))>300)throw billingError('Webhook signature expired.',401);
  const expected=createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex');
  if(!parts.filter(([k])=>k==='v1').some(([,s])=>equalSecret(s,expected)))throw billingError('Invalid webhook signature.',401);
  try{return JSON.parse(raw);}catch{throw billingError('Invalid webhook payload.');}
}
export function verifiedRevenueCat(customer,environment,now=Date.now()){
  const rows=[];for(const [product,s]of Object.entries(customer?.subscriber?.subscriptions||{})){
    const channel=({app_store:'apple',play_store:'google'})[s.store];if(!channel)continue;
    const binding=productBindings(environment).find(b=>b.product===product&&b.channel===channel&&b.environment===(s.is_sandbox?'sandbox':'production')&&b.approved===true);
    if(!binding||environment.AVELLO_BILLING_ENABLED!=='1'||(environment.VERCEL_ENV==='production'&&s.is_sandbox))continue;
    const expires=Date.parse(s.expires_date),grace=Date.parse(s.grace_period_expires_date);
    if(s.refunded_at||!Number.isFinite(expires)||Math.max(expires,Number.isFinite(grace)?grace:0)<=now)continue;
    const entitlement=Object.values(customer.subscriber.entitlements||{}).find(e=>e.product_identifier===product&&Date.parse(e.expires_date)>now);
    if(!entitlement)continue;
    rows.push({plan:binding.plan,channel,product,status:expires<=now?'grace':'active',periodEnd:new Date(Math.max(expires,Number.isFinite(grace)?grace:0)).toISOString(),periodStart:s.purchase_date,cancelAtEnd:Boolean(s.unsubscribe_detected_at),environment:binding.environment});
  }return rows.sort((a,b)=>(getPlan(b.plan)?.minutes||0)-(getPlan(a.plan)?.minutes||0));
}
export function isEntitled(subscription,now=Date.now(),maxVerificationAgeMs=24*3600*1000){return Boolean(subscription&&!subscription.billing_hold&&['active','trialing','grace'].includes(subscription.status)&&Date.parse(subscription.period_end)>now&&Date.parse(subscription.verified_at)>now-maxVerificationAgeMs);}
export function requireRole(member,capability){const grants={owner:['billing','staff','usage','interpret'],admin:['staff','usage','interpret'],staff:['interpret'],viewer:['usage']};if(!member||member.revoked_at||!grants[member.role]?.includes(capability))throw billingError('You do not have permission for this action.',403);}
