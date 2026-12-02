import {normalizeAudio} from '../billing/audio.mjs';
import {stripeEnvironmentReady} from '../billing/stripe-environment.mjs';
import {OpenAIProvider,interpret} from '../apps/api/providers.mjs';
import {languageCodes,scenarios} from '../business/catalog.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {plans,passes,addons,getPlan,monthWindow,quotaSummary,approvedProduct,productBindings,businessStripeCheckoutReady,BUSINESS_TRIAL_DAYS} from '../billing/catalog.mjs';
import {billingError as fail,equalSecret,verifyStripeSignature,verifiedRevenueCat,isEntitled,requireRole} from '../billing/verification.mjs';
import { createNeonIdentity, createNeonStore } from './neon.mjs';
import {accessStateFor} from '../billing/access-presentation.mjs';
import {assertTranslationPolicy} from '../packages/modules/policy.mjs';
import {createControlPlane} from '../packages/control-plane/policy.mjs';
import {resolveEntitlements} from '../billing/entitlements.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
export function createBillingHandler({environment:e=process.env,fetcher=fetch,now=()=>Date.now(),providerFactory=config=>new OpenAIProvider(config),store=createNeonStore({environment:e,fetcher}),authorizeModule=createControlPlane(store).authorize}={}){
  const auth=createNeonIdentity(store,{now});
  const active=s=>e.AVELLO_BILLING_ENABLED==='1'&&s?.environment===(e.AVELLO_BILLING_ENV||'sandbox')&&(e.VERCEL_ENV!=='production'||s.environment==='production')&&isEntitled(s,now(),s?.channel==='stripe'?Infinity:24*3600*1000);
  const activeForAccount=(account,s)=>Boolean(account&&['business','consumer'].includes(account.kind)&&active(s)&&getPlan(s.plan)?.audience===(account.kind==='business'?'business':'consumer'));
  async function db(path,{method='GET',body}={}){try{return await store.db(path,{method,body});}catch(error){if(error.message?.includes('Interpretation allowance reached'))throw fail('Your monthly interpretation allowance is used up. Review your plan before starting another turn.',402);if(error.message?.includes('Request rate exceeded'))throw fail('Too many requests. Please pause before trying again.',429);if(error.status)throw error;throw fail('Billing data unavailable. Please retry; no access has been granted.',503);}}
  const rpc=async(name,body)=>{try{return await store.rpc(name,body);}catch(error){if(error.message?.includes('Interpretation allowance reached'))throw fail('Your monthly interpretation allowance is used up. Review your plan before starting another turn.',402);if(error.message?.includes('Request rate exceeded'))throw fail('Too many requests. Please pause before trying again.',429);if(error.status)throw error;throw fail('Billing data unavailable. Please retry; no access has been granted.',503);}};
  async function stripe(path,{method='GET',body,idempotencyKey}={}){
    if(!stripeEnvironmentReady(e))throw fail('Stripe credentials do not match the billing environment. No payment request was sent.',503);
    if(!e.STRIPE_SECRET_KEY||!e.STRIPE_API_VERSION)throw fail('Business checkout is not configured.',503);
    const r=await fetcher('https://api.stripe.com/v1/'+path,{method,headers:{Authorization:`Bearer ${e.STRIPE_SECRET_KEY}`,'Stripe-Version':e.STRIPE_API_VERSION,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{}),...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})},...(body?{body:new URLSearchParams(body).toString()}:{}),signal:AbortSignal.timeout(15000)});
    const data=await r.json();if(!r.ok)throw fail('The billing provider is unavailable. Please retry.',503);return data;
  }
  async function member(account,user,capability){if(!uuid(account))throw fail('Select an account.');const m=(await db(`billing_members?account_id=eq.${account}&user_id=eq.${user.id}&revoked_at=is.null`))[0];requireRole(m,capability);return m;}
  async function subscription(account){return(await db(`billing_subscriptions?account_id=eq.${account}`))[0]||null;}
  async function accountState(account,user,{dashboard=true}={}){
    const m=await member(account,user,'usage').catch(async err=>{if(err.status!==403)throw err;return member(account,user,'interpret');});
    const a=(await db(`billing_accounts?id=eq.${account}`))[0];if(!a)throw fail('Account not found.',404);const s=await subscription(account),isActive=activeForAccount(a,s),planId=isActive?s.plan:a.kind==='business'?'':'free';const plan=getPlan(planId);const window=monthWindow(now());const usage=(await db(`billing_usage?account_id=eq.${account}&period_start=eq.${encodeURIComponent(window.start)}`))[0];const consumed=(usage?.used_seconds||0)+(usage?.reserved_seconds||0);const canInterpret=['owner','admin','staff'].includes(m.role)&&Boolean(plan);const speechEnabled=e.AVELLO_METERED_SPEECH_ENABLED==='1'&&Boolean(e.OPENAI_API_KEY);
    const result={account:a,role:m.role,canInterpret,speechEnabled,subscription:s?{plan:s.plan,status:s.status,channel:s.channel,periodEnd:s.period_end,cancelAtEnd:s.cancel_at_end,billingHold:Boolean(s.billing_hold),verifiedAt:s.verified_at,active:isActive}:null,plan:plan||null,usage:plan?{...quotaSummary(consumed,plan),resetsAt:window.end}:null,access:accessStateFor({account:a,role:m.role,subscription:s,isActive,canInterpret,speechEnabled,now:now()})};
    if(dashboard&&a.kind==='business'&&(m.role==='owner'||m.role==='admin')){
      const [members,invites,locations,devices,activity]=await Promise.all([
        store.query('SELECT m.user_id,u.email,m.role,m.revoked_at FROM public.billing_members m LEFT JOIN public.avello_users u ON u.id=m.user_id WHERE m.account_id=$1 ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 WHEN \'staff\' THEN 2 ELSE 3 END,u.email',[account]),
        store.query('SELECT id,email,role,expires_at,accepted_at FROM public.billing_invitations WHERE account_id=$1 AND accepted_at IS NULL AND expires_at>now() ORDER BY expires_at',[account]),
        store.query('SELECT id,name FROM public.billing_locations WHERE account_id=$1 ORDER BY name',[account]),
        store.query('SELECT d.id,d.device_key,d.name,d.device_type,d.is_shared,d.registered_by,d.last_seen_by,d.created_at,d.last_seen_at,d.revoked_at,ru.email AS registered_email,lu.email AS last_seen_email FROM public.billing_devices d LEFT JOIN public.avello_users ru ON ru.id=d.registered_by LEFT JOIN public.avello_users lu ON lu.id=d.last_seen_by WHERE d.account_id=$1 AND d.revoked_at IS NULL ORDER BY d.last_seen_at DESC',[account]),
        store.query("SELECT count(*) FILTER (WHERE status='completed')::int AS completed,count(*) FILTER (WHERE status='failed')::int AS failed FROM public.billing_usage_ledger WHERE account_id=$1 AND period_start=$2",[account,window.start]),
      ]);
      const activeMembers=members.filter(item=>!item.revoked_at),pendingInvites=invites.length,activeDevices=devices.filter(item=>!item.revoked_at),onlineDevices=activeDevices.filter(item=>Date.parse(item.last_seen_at)>=now()-180000);
      result.dashboard={team:{used:activeMembers.length,limit:plan?.seats||0,pendingInvitations:pendingInvites,remaining:Math.max(0,(plan?.seats||0)-activeMembers.length-pendingInvites)},members,invitations:invites,locations,locationLimit:plan?.locations||0,devices:{registered:activeDevices.length,online:onlineDevices.length,shared:activeDevices.filter(item=>item.is_shared).length,onlineShared:onlineDevices.filter(item=>item.is_shared).length,items:activeDevices.map(item=>({...item,online:Date.parse(item.last_seen_at)>=now()-180000}))},activity:activity[0]||{completed:0,failed:0}};
    }
    return result;
  }
  async function saveStripe(s,event){
    if(!uuid(s.metadata?.avello_account_id))throw fail('Unknown billing account.');
    const a=(await db(`billing_accounts?id=eq.${s.metadata.avello_account_id}`))[0];if(!a||a.kind!=='business')throw fail('Unknown business account.');
    const price=s.items?.data?.[0]?.price, item=s.items?.data?.[0];
    const binding=productBindings(e).find(b=>b.channel==='stripe'&&b.product===price?.id&&b.approved===true&&b.environment===(s.livemode?'production':'sandbox'));
    if(!binding||e.AVELLO_BILLING_ENABLED!=='1'||(e.VERCEL_ENV==='production'&&!s.livemode)||!getPlan(binding.plan)?.id.startsWith('business_')||s.items.data.length!==1||price.currency?.toUpperCase()!==binding.currency||price.unit_amount!==binding.amountMinor)throw fail('Unapproved billing product.',403);
    const start=s.current_period_start||item.current_period_start,end=s.current_period_end||item.current_period_end;
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw fail('Invalid subscription dates.');
    await rpc('billing_save_subscription',{account:a.id,provider:'stripe',event:event.id,snapshot:{plan:binding.plan,channel:'stripe',external_id:s.id,customer_id:typeof s.customer==='string'?s.customer:s.customer.id,product:binding.product,status:s.status,period_start:new Date(start*1000).toISOString(),period_end:new Date(end*1000).toISOString(),cancel_at_end:Boolean(s.cancel_at_period_end),environment:binding.environment,source_at:new Date(event.created*1000).toISOString()}});
  }
  return async(req,res)=>{
    const send=(status,value)=>{res.statusCode=status;res.end(JSON.stringify(value));};res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    try{
      const url=new URL(req.url,'http://localhost'),action=url.searchParams.get('action')||'catalog';
      if(!['GET','POST'].includes(req.method))throw fail('Method not allowed.',405);
      if(req.method==='GET'&&!['catalog','state','accounts','entitlements'].includes(action))throw fail('Use POST for this action.',405);
      if(action==='catalog'){const bindings=productBindings(e),storeProducts=bindings.filter(b=>b.approved===true&&getPlan(b.plan)?.audience==='consumer'&&['apple','google'].includes(b.channel)&&b.environment===(e.AVELLO_BILLING_ENV||'sandbox')).map(b=>({product:b.product,channel:b.channel,interval:b.interval}));return send(200,{plans,passes,addons,launchStatus:'proposed',businessCheckoutEnabled:businessStripeCheckoutReady(e),businessTrialDays:BUSINESS_TRIAL_DAYS,storeProducts,authConfigured:Boolean(e.DATABASE_URL),speechEnabled:e.AVELLO_METERED_SPEECH_ENABLED==='1'&&Boolean(e.OPENAI_API_KEY),purchasesEnabled:e.AVELLO_BILLING_ENABLED==='1'&&Boolean(e.REVENUECAT_SECRET_API_KEY)&&storeProducts.length>0,seatModel:'Named staff accounts, including owners, admins and viewers. Visitors and tablets are not seats.'});}
      let raw='';if(action==='stripe-webhook'&&req[Symbol.asyncIterator]){for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>65536)throw fail('Request too large.',413);}if(!raw)throw fail('Raw webhook body is unavailable.',503);}else if(req.body!==undefined)raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);else if(req.method==='POST'){for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>(action==='interpret'?3500000:65536))throw fail('Request too large.',413);}}if(Buffer.byteLength(raw)>(action==='interpret'?3500000:65536))throw fail('Request too large.',413);
      if(action==='stripe-webhook'){
        const event=verifyStripeSignature(raw,req.headers['stripe-signature'],e.STRIPE_WEBHOOK_SECRET,now());
        let sid;if(event.type?.startsWith('customer.subscription.'))sid=event.data?.object?.id;
        else if(event.type==='checkout.session.completed')sid=event.data?.object?.subscription;
        else if(event.type==='charge.refunded'){
          const charge=event.data?.object;
          const environment=e.AVELLO_BILLING_ENV||'sandbox';
          // Never revoke every organization owned by a customer. A refund must
          // resolve to its specific subscription; ambiguous events retry for review.
          if(typeof charge?.customer!=='string'||typeof charge?.invoice!=='string'||!charge.invoice.startsWith('in_')||charge.livemode!==(environment==='production'))throw fail('Refund requires subscription-specific billing review.',503);
          const invoice=await stripe(`invoices/${encodeURIComponent(charge.invoice)}`);
          const subscriptionId=invoice.parent?.subscription_details?.subscription||invoice.subscription;
          if(invoice.id!==charge.invoice||invoice.customer!==charge.customer||invoice.livemode!==charge.livemode||typeof subscriptionId!=='string'||!subscriptionId.startsWith('sub_'))throw fail('Refund subscription could not be verified.',503);
          await db(`billing_subscriptions?external_id=eq.${encodeURIComponent(subscriptionId)}&customer_id=eq.${encodeURIComponent(charge.customer)}&channel=eq.stripe&environment=eq.${environment}`,{method:'PATCH',body:{billing_hold:true,status:'revoked',verified_at:'1970-01-01T00:00:00Z'}});
          return send(200,{received:true,reviewRequired:true});
        }
        else return send(200,{received:true,ignored:true});
        if(typeof sid!=='string'||!sid.startsWith('sub_'))throw fail('Invalid subscription notification.');
        await saveStripe(await stripe(`subscriptions/${encodeURIComponent(sid)}`),event);return send(200,{received:true});
      }
      if(action==='revenuecat-webhook'){
        if(!equalSecret(req.headers.authorization,e.REVENUECAT_WEBHOOK_AUTHORIZATION))throw fail('Invalid webhook authorization.',401);
        // Notifications never grant access. Authenticated refresh re-queries RevenueCat.
        // Invalidate cache immediately, including transfers/revocations, until reverified.
        const event=JSON.parse(raw||'{}').event;const ids=[event?.app_user_id,...(event?.transferred_from||[]),...(event?.transferred_to||[])].filter(uuid);
        for(const id of new Set(ids)){const accounts=await db(`billing_accounts?owner_id=eq.${id}&kind=eq.consumer`);for(const a of accounts)await db(`billing_subscriptions?account_id=eq.${a.id}&channel=in.(apple,google)`,{method:'PATCH',body:{verified_at:'1970-01-01T00:00:00Z'}});}
        return send(200,{received:true,refreshRequired:true});
      }
      const host=req.headers.host||'',origin=`${host.startsWith('127.0.0.1')||host.startsWith('localhost')?'http':'https'}://${host}`;
      if(req.headers.origin&&req.headers.origin!==origin&&req.headers.origin!==e.AVELLO_BUSINESS_ORIGIN)throw fail('Origin not allowed.',403);
      if(req.method==='POST'&&!String(req.headers['content-type']).startsWith('application/json'))throw fail('Use JSON.',415);
      const body=raw?JSON.parse(raw):{};
      const cookies=Object.fromEntries((req.headers.cookie||'').split(';').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i).trim(),decodeURIComponent(x.slice(i+1))];}));
      const token=req.headers.authorization?.replace(/^Bearer /,'')||cookies.avello_biz_access;
      if(!token||!e.DATABASE_URL)throw fail('Sign in to continue.',401);
      const user=await auth.identify(token);if(!uuid(user.id))throw fail('Sign in again.',401);
      if(action==='create-account'){
        const kind=body.kind;if(!['consumer','business'].includes(kind)||typeof body.name!=='string'||body.name.trim().length<2||body.name.length>100||!/^[A-Z]{2}$/.test(body.country||'')||typeof body.industry!=='string'||body.industry.length>100)throw fail('Enter name, country (two-letter code), and industry.');
        const account=await rpc('billing_create_account',{actor:user.id,account_kind:kind,account_name:body.name.trim(),account_country:body.country,account_industry:body.industry,contact_email:user.email});return send(200,{account});
      }
      if(action==='accounts'){const memberships=await db(`billing_members?user_id=eq.${user.id}&revoked_at=is.null`);const accounts=[];for(const m of memberships)accounts.push(await accountState(m.account_id,user));return send(200,{accounts});}
      const account=body.account||url.searchParams.get('account');
      if(action==='entitlements'){
        const state=await accountState(account,user,{dashboard:false});
        const policies=await store.query('SELECT module_id,version,document FROM public.avello_module_policies');
        return send(200,resolveEntitlements(state,policies,user.id));
      }
      if(action==='set-personal-country'){
        if(!/^[A-Z]{2}$/.test(body.country||''))throw fail('Enter your two-letter country code.');
        const rows=await store.query("UPDATE public.billing_accounts SET country=$2 WHERE id=$1 AND owner_id=$3 AND kind='consumer' AND country IS NULL RETURNING id,country",[account,body.country,user.id]);
        if(!rows.length)throw fail('Country is already configured or this workspace is not yours.',409);
        return send(200,{account:rows[0]});
      }
      if(action==='state')return send(200,await accountState(account,user));
      if(action==='refresh-access'){
        const membership=await member(account,user,'usage').catch(async error=>{if(error.status!==403)throw error;return member(account,user,'interpret');});const a=(await db(`billing_accounts?id=eq.${account}`))[0];if(!a)throw fail('Account not found.',404);const current=await subscription(account);let refreshStatus=current?'local_status_only':'no_subscription';
        if(a.kind==='business'&&membership.role==='owner'){
          if(current?.channel==='stripe'&&current.external_id){const providerSubscription=await stripe(`subscriptions/${encodeURIComponent(current.external_id)}`);await saveStripe(providerSubscription,{id:`refresh_${randomUUID()}`,created:Math.floor(now()/1000)});refreshStatus='provider_verified';}
          else if(!current){const checkout=(await db(`billing_checkouts?account_id=eq.${account}`))[0];if(checkout?.session_id){const session=await stripe(`checkout/sessions/${encodeURIComponent(checkout.session_id)}`);const subscriptionId=typeof session.subscription==='string'?session.subscription:session.subscription?.id;if(session.status==='complete'&&typeof subscriptionId==='string'&&subscriptionId.startsWith('sub_')){const providerSubscription=await stripe(`subscriptions/${encodeURIComponent(subscriptionId)}`);await saveStripe(providerSubscription,{id:`refresh_${randomUUID()}`,created:Math.floor(now()/1000)});refreshStatus='provider_verified';}else refreshStatus=session.status==='expired'?'checkout_expired':'checkout_pending';}}
        }else if(a.kind==='consumer'&&membership.role==='owner'&&e.REVENUECAT_SECRET_API_KEY){
          const rr=await fetcher(`https://api.revenuecat.com/v1/subscribers/${user.id}`,{headers:{Authorization:`Bearer ${e.REVENUECAT_SECRET_API_KEY}`},signal:AbortSignal.timeout(15000)});if(!rr.ok)throw fail('Store verification unavailable. No access changes were made.',503);
          const verified=verifiedRevenueCat(await rr.json(),e,now()).find(item=>getPlan(item.plan)?.audience==='consumer');
          if(verified){await rpc('billing_save_subscription',{account,provider:'revenuecat',event:randomUUID(),snapshot:{plan:verified.plan,channel:verified.channel,external_id:`rc:${user.id}`,product:verified.product,status:verified.status,period_start:verified.periodStart,period_end:verified.periodEnd,cancel_at_end:verified.cancelAtEnd,environment:verified.environment,source_at:new Date(now()).toISOString()}});refreshStatus='provider_verified';}
          else{if(current&&['apple','google'].includes(current.channel))await db(`billing_subscriptions?account_id=eq.${account}&channel=in.(apple,google)`,{method:'PATCH',body:{status:'revoked',verified_at:new Date(now()).toISOString()}});refreshStatus='provider_reports_no_active_subscription';}
        }else if(current&&membership.role!=='owner')refreshStatus='owner_billing_action_required';
        const state=await accountState(account,user);return send(200,{...state,refresh:{status:refreshStatus,checkedAt:new Date(now()).toISOString()}});
      }
      if(action==='verify-store'){
        const m=await member(account,user,'billing');if(m.role!=='owner')throw fail('Owner required.',403);const a=(await db(`billing_accounts?id=eq.${account}`))[0];if(a.kind!=='consumer')throw fail('Store verification is for personal accounts.');
        if(!e.REVENUECAT_SECRET_API_KEY)throw fail('Store verification is not configured.',503);
        const rr=await fetcher(`https://api.revenuecat.com/v1/subscribers/${user.id}`,{headers:{Authorization:`Bearer ${e.REVENUECAT_SECRET_API_KEY}`},signal:AbortSignal.timeout(15000)});if(!rr.ok)throw fail('Store verification unavailable. No paid access granted.',503);
        const verified=verifiedRevenueCat(await rr.json(),e,now()).find(s=>getPlan(s.plan)?.audience==='consumer');
        if(!verified){await db(`billing_subscriptions?account_id=eq.${account}&channel=in.(apple,google)`,{method:'PATCH',body:{status:'revoked',verified_at:new Date(now()).toISOString()}});return send(200,await accountState(account,user));}
        await rpc('billing_save_subscription',{account,provider:'revenuecat',event:randomUUID(),snapshot:{plan:verified.plan,channel:verified.channel,external_id:`rc:${user.id}`,product:verified.product,status:verified.status,period_start:verified.periodStart,period_end:verified.periodEnd,cancel_at_end:verified.cancelAtEnd,environment:verified.environment,source_at:new Date(now()).toISOString()}});return send(200,await accountState(account,user));
      }
      if(action==='checkout'){
        await member(account,user,'billing');const a=(await db(`billing_accounts?id=eq.${account}`))[0];if(a.kind!=='business'||!getPlan(body.plan)?.id.startsWith('business_'))throw fail('Choose a business plan.');if(!uuid(body.requestId))throw fail('A checkout request ID is required.');
        if(!businessStripeCheckoutReady(e))throw fail('Stripe business checkout is not fully configured for all three plans.',503);
        const product=approvedProduct(e,{plan:body.plan,channel:'stripe',environment:e.AVELLO_BILLING_ENV||'sandbox',country:a.country,currency:body.currency||'USD',interval:'monthly'});
        const existing=await subscription(account);
        if(activeForAccount(a,existing))throw fail('Manage your existing subscription instead of purchasing again.',409);
        if(existing&&existing.channel==='stripe'&&!['canceled','expired','revoked','incomplete_expired'].includes(existing.status))throw fail('Your Stripe subscription needs attention. Open Manage subscription before starting another plan.',409);
        const claimed=await rpc('billing_claim_checkout',{account,request:body.requestId});if(!claimed)throw fail('A checkout is already in progress. Resume the original request or retry after expiry.',409);
        const base=e.AVELLO_BUSINESS_ORIGIN;if(!base?.startsWith('https://'))throw fail('Configure the public business origin.',503);
        const trialEligible=!existing;
        const checkoutBody={mode:'subscription','line_items[0][price]':product.product,'line_items[0][quantity]':'1',payment_method_collection:'always',client_reference_id:account,...(existing?.channel==='stripe'&&existing.customer_id?{customer:existing.customer_id}:{customer_email:user.email}),'subscription_data[metadata][avello_account_id]':account,...(trialEligible?{'subscription_data[trial_period_days]':String(BUSINESS_TRIAL_DAYS),'subscription_data[trial_settings][end_behavior][missing_payment_method]':'cancel'}:{}),success_url:`${base}/billing.html?checkout=returned`,cancel_url:`${base}/billing.html?checkout=canceled`};
        const session=await stripe('checkout/sessions',{method:'POST',idempotencyKey:`avello:${account}:${body.requestId}`,body:checkoutBody});
        if(!session.url?.startsWith('https://checkout.stripe.com/'))throw fail('Invalid checkout response.',503);await db(`billing_checkouts?account_id=eq.${account}`,{method:'PATCH',body:{session_id:session.id}});return send(200,{url:session.url});
      }
      if(action==='portal'||action==='invoices'){
        await member(account,user,'billing');const s=await subscription(account);if(s?.channel!=='stripe'||!s.customer_id)throw fail('Use your Apple or Google subscription settings for store purchases.');
        if(action==='invoices'){const data=await stripe(`invoices?customer=${encodeURIComponent(s.customer_id)}&limit=12`);return send(200,{invoices:data.data.map(i=>({id:i.id,status:i.status,currency:i.currency,amountPaid:i.amount_paid,created:i.created,url:i.hosted_invoice_url}))});}
        const p=await stripe('billing_portal/sessions',{method:'POST',body:{customer:s.customer_id,return_url:`${e.AVELLO_BUSINESS_ORIGIN}/billing.html`}});if(!p.url?.startsWith('https://billing.stripe.com/'))throw fail('Invalid portal response.',503);return send(200,{url:p.url});
      }
      if(action==='interpret'){
        assertTranslationPolicy(body.pair,e);
        const m=await member(account,user,'interpret');const a=(await db(`billing_accounts?id=eq.${account}`))[0];const subscriptionRow=await subscription(account);const plan=getPlan(activeForAccount(a,subscriptionRow)?subscriptionRow.plan:a.kind==='business'?'':'free');
        if(!plan)throw fail('A verified subscription is required.',402);if(!e.OPENAI_API_KEY||e.AVELLO_METERED_SPEECH_ENABLED!=='1')throw fail('Metered speech is not enabled yet.',503);
        if(!uuid(body.requestId)||!Array.isArray(body.pair)||body.pair.length!==2||body.pair[0]===body.pair[1]||!body.pair.every(c=>languageCodes.includes(c))||![...body.pair,'auto'].includes(body.source))throw fail('Choose two supported languages.');
        // Policy is checked for every turn before decoding audio, reserving usage, or invoking a provider.
        // Identity, country and plan come from server records, never client assertions.
        await authorizeModule('face-to-face',{userId:user.id,country:a.country,plan:plan.id,entitled:true,directions:body.source==='auto'?[body.pair,[...body.pair].reverse()]:[[body.source,body.pair.find(code=>code!==body.source)]],capabilities:['microphone','captions']});
        const hasText=typeof body.text==='string'&&body.text.trim().length>0&&[...body.text.trim()].length<=300;
        const hasAudio=typeof body.audio==='string'&&body.audio.length>0&&body.audio.length<=3000000&&/^[A-Za-z0-9+/]*={0,2}$/.test(body.audio);
        if(body.audio!==undefined?(!hasAudio||body.text!==undefined):!hasText)throw fail('Record a short message or type up to 300 characters.');
        const normalized=hasAudio?await normalizeAudio(Buffer.from(body.audio,'base64'),body.mime):null;
        const seconds=normalized?.seconds||Math.max(1,Math.ceil([...body.text.trim()].length/15)),window=monthWindow(now());
        const reserved=await rpc('billing_reserve_usage',{account,request:body.requestId,window_start:window.start,seconds,quota:plan.minutes*60});if(!reserved)throw fail('This turn has already been submitted. It will not be charged again.',409);
        try{
          const provider=providerFactory({key:e.OPENAI_API_KEY,models:{stt:e.SPEECH_RECOGNITION_MODEL||'gpt-4o-mini-transcribe',translation:e.TRANSLATION_MODEL||'gpt-4.1-mini',tts:e.TEXT_TO_SPEECH_MODEL||'gpt-4o-mini-tts'}});
          const result=await interpret({...body,...(normalized?{audio:normalized.audio.toString('base64'),mime:'audio/wav'}:{}),id:body.requestId,mode:a.kind==='business'?(scenarios[a.industry]?.label||'Business'):['Everyday','Travel','Restaurant','Hotel','Business','Customer service','Church & ministry','School & family','Workplace','Emergency'].includes(body.mode)?body.mode:'Everyday'},{context:[],version:0},{recognition:provider,translation:provider,speech:provider},AbortSignal.timeout(55000));
          await rpc('billing_settle_usage',{account,request:body.requestId,consumed:seconds,provider_duration:result.usage.recognitionSeconds,succeeded:true});return send(200,{...result,billing:await accountState(account,user,{dashboard:false})});
        }catch(error){await rpc('billing_settle_usage',{account,request:body.requestId,consumed:0,provider_duration:null,succeeded:false});throw error;}
      }
      if(action==='locations'||action==='add-location'){
        await member(account,user,'staff');if(action==='locations')return send(200,{locations:await db(`billing_locations?account_id=eq.${account}`)});const business=(await db(`billing_accounts?id=eq.${account}`))[0],current=await subscription(account);if(!activeForAccount(business,current))throw fail('Active business plan required.',402);if(typeof body.name!=='string'||body.name.trim().length<2||body.name.length>100)throw fail('Enter a location name.');return send(200,{location:await rpc('billing_add_location',{account,actor:user.id,location_name:body.name.trim(),location_limit:getPlan(current.plan).locations})});
      }
      if(action==='members'){await member(account,user,'staff');return send(200,{members:await store.query('SELECT m.user_id,u.email,m.role,m.revoked_at FROM public.billing_members m LEFT JOIN public.avello_users u ON u.id=m.user_id WHERE m.account_id=$1 ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 WHEN \'staff\' THEN 2 ELSE 3 END,u.email',[account])});}
      if(action==='update-member-role'){
        const actor=await member(account,user,'billing');if(actor.role!=='owner')throw fail('Only the organization owner can change staff roles.',403);
        if(!uuid(body.userId)||!['admin','staff','viewer'].includes(body.role))throw fail('Choose an eligible staff member and role.');
        const target=(await db(`billing_members?account_id=eq.${account}&user_id=eq.${body.userId}&revoked_at=is.null`))[0];if(!target||target.role==='owner')throw fail('The owner role cannot be changed here.',403);
        const updated=await db(`billing_members?account_id=eq.${account}&user_id=eq.${body.userId}&revoked_at=is.null`,{method:'PATCH',body:{role:body.role}});return send(200,{member:updated?.[0]||{user_id:body.userId,role:body.role}});
      }
      if(action==='invite'){
        await member(account,user,'staff');const business=(await db(`billing_accounts?id=eq.${account}`))[0],s=await subscription(account);if(!activeForAccount(business,s))throw fail('An active business plan is required.',402);if(!['admin','staff','viewer'].includes(body.role)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email||''))throw fail('Enter an email and staff role.');
        const inviteToken=randomUUID()+randomUUID();await rpc('billing_invite',{account,actor:user.id,invite_email:body.email.toLowerCase(),invite_role:body.role,hashed_token:hash(inviteToken),seat_limit:getPlan(s.plan).seats});return send(200,{inviteUrl:`${e.AVELLO_BUSINESS_ORIGIN}/billing.html#invite=${inviteToken}`,expiresInDays:7});
      }
      if(action==='accept-invite'){
        if(typeof body.inviteToken!=='string'||body.inviteToken.length!==72)throw fail('Invalid invitation.');const hashed=hash(body.inviteToken);const invitation=(await db(`billing_invitations?token_hash=eq.${hashed}`))[0];if(!invitation)throw fail('Invitation unavailable.',404);const business=(await db(`billing_accounts?id=eq.${invitation.account_id}`))[0],s=await subscription(invitation.account_id);if(!activeForAccount(business,s))throw fail('Organization subscription needs attention.',402);return send(200,{account:await rpc('billing_accept_invite',{actor:user.id,actor_email:user.email,hashed_token:hashed,seat_limit:getPlan(s.plan).seats})});
      }
      if(action==='revoke-member'){
        const actor=await member(account,user,'staff');if(!uuid(body.userId))throw fail('Invalid staff account.');const target=(await db(`billing_members?account_id=eq.${account}&user_id=eq.${body.userId}`))[0];if(!target||target.role==='owner'||actor.role==='admin'&&target.role==='admin')throw fail('This staff account cannot be removed by your role.',403);await db(`billing_members?account_id=eq.${account}&user_id=eq.${body.userId}`,{method:'PATCH',body:{revoked_at:new Date(now()).toISOString()}});return send(200,{revoked:true});
      }
      if(action==='update-account'){
        const actor=await member(account,user,'billing');if(actor.role!=='owner')throw fail('Only the organization owner can edit account details.',403);
        const name=typeof body.name==='string'?body.name.trim():'';const billingEmail=typeof body.billingEmail==='string'?body.billingEmail.trim().toLowerCase():'';
        if(name.length<2||name.length>100||!/^\S+@\S+\.\S+$/.test(billingEmail))throw fail('Enter an organization name and valid billing email.');
        const updated=await db(`billing_accounts?id=eq.${account}&kind=eq.business`,{method:'PATCH',body:{name,billing_email:billingEmail}});if(!updated?.length)throw fail('Business account not found.',404);return send(200,{account:updated[0]});
      }
      if(['devices','register-device','device-heartbeat','update-device','revoke-device'].includes(action)){
        if(action==='devices'){await member(account,user,'staff');return send(200,{devices:await store.query('SELECT id,device_key,name,device_type,is_shared,registered_by,last_seen_by,created_at,last_seen_at,revoked_at FROM public.billing_devices WHERE account_id=$1 AND revoked_at IS NULL ORDER BY last_seen_at DESC',[account])});}
        const actor=await member(account,user,action==='register-device'||action==='device-heartbeat'?'interpret':'staff');
        if(action==='register-device'||action==='device-heartbeat'){
          const business=(await db(`billing_accounts?id=eq.${account}`))[0],current=await subscription(account);if(!activeForAccount(business,current))throw fail('An active business trial or subscription is required to connect a device.',402);
          if(!uuid(body.deviceKey))throw fail('This device needs a valid installation ID.');
          if(action==='register-device'){
            const name=typeof body.name==='string'?body.name.trim():'';const type=body.deviceType;const shared=body.isShared;
            if(name.length<2||name.length>80||!['phone','tablet','computer'].includes(type)||typeof shared!=='boolean')throw fail('Enter a device name and type.');
            const registered=await store.query('INSERT INTO public.billing_devices(account_id,device_key,name,device_type,is_shared,registered_by,last_seen_by,last_seen_at,revoked_at) VALUES($1,$2,$3,$4,$5,$6,$6,now(),null) ON CONFLICT(account_id,device_key) DO UPDATE SET name=excluded.name,device_type=excluded.device_type,is_shared=excluded.is_shared,last_seen_by=excluded.last_seen_by,last_seen_at=now(),revoked_at=null RETURNING id,device_key,name,device_type,is_shared,last_seen_at',[account,body.deviceKey,name,type,shared,user.id]);
            return send(200,{device:registered[0]});
          }
          const updated=await store.query('UPDATE public.billing_devices SET last_seen_by=$3,last_seen_at=now() WHERE account_id=$1 AND device_key=$2 AND revoked_at IS NULL RETURNING id,last_seen_at',[account,body.deviceKey,user.id]);if(!updated.length)throw fail('Register this device again from the organization account.',404);return send(200,{device:updated[0]});
        }
        if(!uuid(body.deviceId))throw fail('Select a device.');
        if(action==='revoke-device'){const rows=await db(`billing_devices?id=eq.${body.deviceId}&account_id=eq.${account}&revoked_at=is.null`,{method:'PATCH',body:{revoked_at:new Date(now()).toISOString()}});if(!rows?.length)throw fail('Device not found.',404);return send(200,{revoked:true});}
        const updates={};if(typeof body.name==='string'){const name=body.name.trim();if(name.length<2||name.length>80)throw fail('Device name must be 2 to 80 characters.');updates.name=name;}if(typeof body.isShared==='boolean')updates.is_shared=body.isShared;if(!Object.keys(updates).length)throw fail('There are no device changes to save.');const rows=await db(`billing_devices?id=eq.${body.deviceId}&account_id=eq.${account}&revoked_at=is.null`,{method:'PATCH',body:updates});if(!rows?.length)throw fail('Device not found.',404);return send(200,{device:rows[0]});
      }
      throw fail('Unknown billing action.',404);
    }catch(error){send(error.status||503,{error:error.status?error.message:'Billing is temporarily unavailable. Please retry.'});}
  };
}
export const config={api:{bodyParser:false}};
export default createBillingHandler();
