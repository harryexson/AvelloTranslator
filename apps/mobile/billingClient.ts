import {randomUUID} from 'expo-crypto';
import {apiErrorMessage,vault,ApiError} from './services';
import {Dimensions,Platform} from 'react-native';
export type BillingAccess={account:{id:string;name:string;kind:'consumer'|'business'};role:string;canInterpret:boolean;speechEnabled:boolean;access?:{state:string;reason:string|null};subscription?:{active:boolean;status:string;channel:string;periodEnd:string;billingHold?:boolean}|null;usage:null|{remainingSeconds:number;warning:number;resetsAt:string}};
type Session={access_token:string;refresh_token:string};
const base=()=> (process.env.EXPO_PUBLIC_BUSINESS_URL||'').replace(/\/$/,'');
let refreshing:Promise<Session>|null=null;
let presenceTimer:ReturnType<typeof setInterval>|null=null;
async function renew(session:Session):Promise<Session>{
 if(!refreshing)refreshing=(async()=>{const r=await fetch(`${base()}/api/business?action=refresh`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken:session.refresh_token}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw new ApiError('Sign in again to your Speakira account.',401);const result=await r.json();await vault.set('billing-session',JSON.stringify(result.session));return result.session;})().finally(()=>{refreshing=null;});return refreshing;
}
export async function billingRequest(action:string,body?:unknown,signal?:AbortSignal,retry=true):Promise<any>{
 const raw=await vault.get('billing-session');if(!raw)throw new ApiError('Sign in to a personal or business account first.',401);if(!base().startsWith('https://'))throw Error('The secure account service is not configured.');let session:Session;try{session=JSON.parse(raw);}catch{throw new ApiError('Sign in again.',401);}
 const timeout=AbortSignal.timeout(90000);const r=await fetch(`${base()}/api/billing?action=${action}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal?AbortSignal.any([signal,timeout]):timeout});
 if(r.status===401&&retry){await renew(session);return billingRequest(action,body,signal,false);}const result=await r.json();if(!r.ok)throw new ApiError(apiErrorMessage(result?.error,'Account service unavailable.'),r.status);return result;
}
export async function getSelectedAccess():Promise<BillingAccess|null>{
 if(!await vault.get('billing-session'))return null;const {accounts}=await billingRequest('accounts');const id=await vault.get('billing-selected-account');const selected=accounts.find((a:BillingAccess)=>a.account.id===id)||null;if(!selected&&id)await vault.remove('billing-selected-account');if(selected?.account.kind==='business')void syncBusinessDevice(selected);else if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}return selected;
}
export async function syncBusinessDevice(account:BillingAccess){if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}if(account.account.kind!=='business'||!account.subscription?.active)return;let key=await vault.get('billing-device-id');if(!key){key=randomUUID();await vault.set('billing-device-id',key);}const deviceType=Dimensions.get('window').width>=700?'tablet':'phone';const name=`Speakira app · ${Platform.OS} ${deviceType}`;try{await billingRequest('register-device',{account:account.account.id,deviceKey:key,name,deviceType,isShared:false});presenceTimer=setInterval(()=>void billingRequest('device-heartbeat',{account:account.account.id,deviceKey:key}).catch(()=>{}),60000);}catch{/* Device metrics are best-effort and never block a conversation. */}}
export async function selectAccess(account:BillingAccess){if(!account.canInterpret)throw Error('This account cannot start interpretation. Check your role and subscription.');await vault.set('billing-selected-account',account.account.id);if(account.account.kind==='business')void syncBusinessDevice(account);else if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}}
export async function submitAccountTurn(account:BillingAccess,payload:Record<string,unknown>,signal?:AbortSignal){return billingRequest('interpret',{...payload,account:account.account.id,requestId:randomUUID()},signal);}
