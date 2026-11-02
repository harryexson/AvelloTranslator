import {useEffect,useState} from 'react';
export function useDevices(){const[devices,setDevices]=useState<MediaDeviceInfo[]>([]);
 useEffect(()=>{let active=true;const update=()=>navigator.mediaDevices?.enumerateDevices().then(d=>{if(active)setDevices(d);}).catch(()=>{});void update();navigator.mediaDevices?.addEventListener('devicechange',update);return()=>{active=false;navigator.mediaDevices?.removeEventListener('devicechange',update);};},[]);return devices;}
