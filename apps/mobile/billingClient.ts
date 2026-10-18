import {randomUUID} from 'expo-crypto';
import {vault,ApiError} from './services';
export type BillingAccess={account:{id:string;name:string;kind:'consumer'|'business'};role:string;canInterpret:boolean;speechEnabled:boolean;usage:null|{remainingSeconds:number;warning:number;resetsAt:string}};
type Session={access_token:string;refresh_token:string};
const base=()=> (process.env.EXPO_PUBLIC_BUSINESS_URL||'').replace(/\/$/,'');
let refreshing:Promise<Session>|null=null;
async function renew(session:Session):Promise<Session>{
 if(!refreshing)refreshing=(async()=>{const r=await fetch(`${base()}/api/business?action=refresh`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken:session.refresh_token}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw new ApiError('Sign in again to your Avello account.',401);const result=await r.json();await vault.set('billing-session',JSON.stringify(result.session));return result.session;})().finally(()=>{refreshing=null;});return refreshing;
}
export async function billingRequest(action:string,body?:unknown,signal?:AbortSignal,retry=true):Promise<any>{
 const raw=await vault.get('billing-session');if(!raw)throw new ApiError('Sign in to a personal or business account first.',401);if(!base().startsWith('https://'))throw Error('The secure account service is not configured.');let session:Session;try{session=JSON.parse(raw);}catch{throw new ApiError('Sign in again.',401);}
 const timeout=AbortSignal.timeout(90000);const r=await fetch(`${base()}/api/billing?action=${action}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal?AbortSignal.any([signal,timeout]):timeout});
 if(r.status===401&&retry){await renew(session);return billingRequest(action,body,signal,false);}const result=await r.json();if(!r.ok)throw new ApiError(result.error||'Account service unavailable.',r.status);return result;
}
export async function getSelectedAccess():Promise<BillingAccess|null>{
 if(!await vault.get('billing-session'))return null;const {accounts}=await billingRequest('accounts');const id=await vault.get('billing-selected-account');return accounts.find((a:BillingAccess)=>a.account.id===id)||null;
}
export async function selectAccess(account:BillingAccess){if(!account.canInterpret)throw Error('This account cannot start interpretation. Check your role and subscription.');await vault.set('billing-selected-account',account.account.id);}
export async function submitAccountTurn(account:BillingAccess,payload:Record<string,unknown>,signal?:AbortSignal){return billingRequest('interpret',{...payload,account:account.account.id,requestId:randomUUID()},signal);}
