import {useEffect,useState} from 'react';import {listen} from '@tauri-apps/api/event';
import {getCurrentWindow} from '@tauri-apps/api/window';
export function Captions(){const[text,setText]=useState({original:'Captions appear during your conversation.',translation:''});
 useEffect(()=>{const pending=listen<typeof text>('avello-caption',e=>setText(e.payload));return()=>{void pending.then(stop=>stop());};},[]);
 useEffect(()=>{const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')void getCurrentWindow().setFullscreen(false);};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[]);
 return <main className="floating-captions"><button onClick={()=>void getCurrentWindow().close()}>Close captions</button><strong dir="auto">{text.translation||'Speakira captions'}</strong><p dir="auto">{text.original}</p><small>Move this window between displays. Escape exits presentation mode.</small></main>;}
