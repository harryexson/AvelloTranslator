import {invoke} from '@tauri-apps/api/core';
export type Account={account:{id:string;name:string;kind:string};canInterpret:boolean;speechEnabled:boolean;usage:{remainingSeconds:number}|null};
export type Turn={id:string;original:string;translation:string;source:string;target:string;audio:string|null;audioError:string|null};
export const native=()=>Boolean((window as unknown as {__TAURI_INTERNALS__?:unknown}).__TAURI_INTERNALS__);
export async function gateway<T=unknown>(action:string,body:Record<string,unknown>={}):Promise<T>{
 if(!native())throw Error('Open the Tauri application to connect securely. Browser UI preview has no credentials or backend access.');
 return invoke<T>('gateway',{action,body});
}
export const nativeAction=(command:string,args:Record<string,unknown>={})=>native()?invoke(command,args):Promise.reject(Error('This control requires the desktop application.'));
