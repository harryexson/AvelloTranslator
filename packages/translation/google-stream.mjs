import WebSocket from 'ws';
import {parseProviderEvent,stopTransport,notifyConsumer} from './stream-safety.mjs';

/** Preview-only server adapter. Directional certification is supplied by the gateway. */
export function openGoogleTranslationStream({key,target,approved=false,internalTester=false,
  certifiedTargets=[],maxInputSeconds,maxSessionSeconds,onEvent=()=>{},
  socketFactory=(url)=>new WebSocket(url,{maxPayload:2_000_000,handshakeTimeout:10000})}) {
 if(!approved||!internalTester)throw Error('Google preview requires approved internal testing.');
 if(!key||!certifiedTargets.includes(target)||typeof target!=='string')throw Error('Target language is not certified.');
 if(!Number.isFinite(maxInputSeconds)||maxInputSeconds<=0||maxInputSeconds>3600||!Number.isFinite(maxSessionSeconds)||maxSessionSeconds<=0||maxSessionSeconds>3600)throw Error('Bounded usage reservation required.');
 // Never log this URL: the provider documents query-key authentication.
 const socket=socketFactory('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(key));
 let phase='connecting',bytes=0;
 const emit=event=>notifyConsumer(onEvent,event,()=>close('consumer_error'));
 const close=(reason='canceled')=>{if(phase==='closed')return;phase='closed';clearTimeout(timer);clearTimeout(setupTimer);stopTransport(socket);emit({type:'closed',reason,usage:{inputSeconds:bytes/32000}});};
 const timer=setTimeout(()=>close('session_limit'),maxSessionSeconds*1000);timer.unref?.();
 const setupTimer=setTimeout(()=>close('setup_timeout'),Math.min(10000,maxSessionSeconds*1000));setupTimer.unref?.();
 const send=event=>{try{socket.send(JSON.stringify(event),error=>{if(error)close('transport_error');});}catch{close('transport_error');return false;}return phase!=='closed';};
 socket.on('open',()=>{if(phase!=='connecting')return;phase='configuring';send({setup:{model:'models/gemini-3.5-live-translate-preview',inputAudioTranscription:{},outputAudioTranscription:{},generationConfig:{responseModalities:['AUDIO'],translationConfig:{targetLanguageCode:target,echoTargetLanguage:false}}}});});
 socket.on('message',raw=>{
  if(phase==='closed')return;
  let event;try{event=parseProviderEvent(raw);}catch{return close('invalid_provider_event');}
  if(event.error)return close('provider_error');
  if(event.setupComplete&&phase==='configuring'){clearTimeout(setupTimer);phase='ready';emit({type:'ready'});}
  if(phase!=='ready')return;
  const content=event.serverContent;
  if(typeof content?.inputTranscription?.text==='string')emit({type:'source-caption',text:content.inputTranscription.text});
  if(phase==='closed')return;
  if(typeof content?.outputTranscription?.text==='string')emit({type:'caption',language:target,text:content.outputTranscription.text});
  if(phase==='closed')return;
  const parts=content?.modelTurn?.parts;
  if(parts!==undefined&&!Array.isArray(parts))return close('invalid_provider_event');
  for(const part of parts||[]){if(phase==='closed')return;if(typeof part?.inlineData?.data==='string')emit({type:'audio',audio:part.inlineData.data,format:'pcm16',sampleRate:24000});}
  if(content?.interrupted)emit({type:'interrupted'});
  if(event.goAway)close('reconnect_required');
 });
 socket.on('error',()=>close('transport_error'));socket.on('close',()=>close('disconnected'));
 return {append(pcm){
  if(phase!=='ready')throw Error('Translation stream is not ready.');
  if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>32000)throw Error('Supply mono 16 kHz PCM16, at most one second.');
  if(bytes+pcm.length>maxInputSeconds*32000){close('quota_limit');throw Error('Reserved allowance exhausted.');}
  if(socket.bufferedAmount>320000){close('backpressure');throw Error('Connection too slow.');}
  bytes+=pcm.length;
  if(!send({realtimeInput:{audio:{data:pcm.toString('base64'),mimeType:'audio/pcm;rate=16000'}}}))throw Error('Translation transport failed.');
 },close:()=>close(),interrupt:()=>close('interrupted'),metrics:()=>({inputSeconds:bytes/32000})};
}
