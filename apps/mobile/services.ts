import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
const memory = new Map<string,string>();
const nativeOptions={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
// Versioned chunks keep individual OS keychain entries small. Write metadata last.
export const vault = {
 async get(key:string):Promise<string|null>{
  if(Platform.OS==='web')return memory.get(key)||null;
  const raw=await SecureStore.getItemAsync(key);if(!raw)return null;
  if(!raw.startsWith('chunks:'))return raw;
  const [,version,count]=raw.split(':');const parts=await Promise.all(Array.from({length:Number(count)},(_,i)=>SecureStore.getItemAsync(`${key}.${version}.${i}`)));
  if(parts.some(p=>p===null))return null;return parts.join('');
 },
 async set(key:string,value:string){
  if(Platform.OS==='web'){memory.set(key,value);return;}
  const old=await SecureStore.getItemAsync(key);const version=Date.now().toString(36);const chunks=value.match(/[\s\S]{1,450}/g)||[''];
  const written:string[]=[];
  try{for(let i=0;i<chunks.length;i++){const part=`${key}.${version}.${i}`;await SecureStore.setItemAsync(part,chunks[i],nativeOptions);written.push(part);}await SecureStore.setItemAsync(key,`chunks:${version}:${chunks.length}`,nativeOptions);}
  catch(error){await Promise.all(written.map(k=>SecureStore.deleteItemAsync(k)));throw error;}
  if(old?.startsWith('chunks:')){const [,v,n]=old.split(':');await Promise.all(Array.from({length:Number(n)},(_,i)=>SecureStore.deleteItemAsync(`${key}.${v}.${i}`)));}
 },
 async remove(key:string){
  if(Platform.OS==='web'){memory.delete(key);return;}
  const old=await SecureStore.getItemAsync(key);await SecureStore.deleteItemAsync(key);
  if(old?.startsWith('chunks:')){const [,v,n]=old.split(':');await Promise.all(Array.from({length:Number(n)},(_,i)=>SecureStore.deleteItemAsync(`${key}.${v}.${i}`)));}
 }
};
export class ApiError extends Error{constructor(message:string,public status:number){super(message);}}
export function apiErrorMessage(value:unknown,fallback:string):string{
 if(typeof value==='string'&&value.trim()&&value.trim()!=='[object Object]')return value.trim();
 if(value&&typeof value==='object'){
  const row=value as Record<string,unknown>;
  for(const key of ['message','error_description','detail','error']){
   const nested=row[key];
   if(typeof nested==='string'&&nested.trim()&&nested.trim()!=='[object Object]')return nested.trim();
   if(nested&&typeof nested==='object'&&nested!==value){const message=apiErrorMessage(nested,'');if(message)return message;}
  }
 }
 return fallback;
}
export async function request(base:string,path:string,body?:unknown,token?:string,signal?:AbortSignal,method='POST'){
 let url:URL;try{url=new URL(base);}catch{throw Error('Enter the Speakira backend address in Settings.');}
 if(url.username||url.password||!['https:','http:'].includes(url.protocol))throw Error('Enter a valid backend address.');
 if(url.protocol!=='https:'&&!__DEV__)throw Error('A secure HTTPS backend address is required.');
 const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),120000);const cancel=()=>abort.abort();signal?.addEventListener('abort',cancel);if(signal?.aborted)abort.abort();
 try{
  const response=await fetch(base.replace(/\/$/,'')+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:abort.signal});
  let data;try{data=await response.json();}catch{throw Error('The backend returned an unreadable response. Check its address.');}
  if(!response.ok)throw new ApiError(apiErrorMessage(data?.error,'Connection failed. Please retry.'),response.status);return data;
 }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);}
}
