export type Preferences={dark:boolean;volume:number;fontSize:number};
const defaults:Preferences={dark:false,volume:1,fontSize:28};
export function loadPreferences():Preferences{
 try{const p=JSON.parse(localStorage.getItem('avello.desktop.preferences')||'{}');return {dark:p.dark===true,volume:typeof p.volume==='number'?Math.min(1,Math.max(0,p.volume)):1,fontSize:typeof p.fontSize==='number'?Math.min(44,Math.max(20,p.fontSize)):28};}catch{return defaults;}
}
export function savePreferences(p:Preferences){try{localStorage.setItem('avello.desktop.preferences',JSON.stringify(p));}catch{/* Settings remain usable in memory when storage is unavailable. */}}
