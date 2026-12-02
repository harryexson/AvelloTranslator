import {createHash} from 'node:crypto';
import WebSocket from 'ws';
import {parseProviderEvent,stopTransport,notifyConsumer} from './stream-safety.mjs';

export const MODEL='gpt-realtime-translate';
export const TRANSLATION_URL=`wss://api.openai.com/v1/realtime/translations?model=${MODEL}`;
// Documented output capability is not certification of a language pair.
export const outputLanguages=Object.freeze(['es','pt','fr','ja','ru','zh','de','ko','hi','id','vi','it','en']);

/** Server-side transport adapter. Caller supplies an authenticated, reserved session.
 * No automatic retries: reconnect must authorize and reserve again, without replay.
 */
export function openTranslationStream({key,userId,target,approved=false,maxInputSeconds,maxSessionSeconds,
  socketFactory=(url,options)=>new WebSocket(url,{...options,maxPayload:2_000_000,handshakeTimeout:10000}),onEvent=()=>{},now=()=>performance.now()}) {
  if(!approved)throw Error('Streaming provider spending is not approved.');
  if(!key||!userId||!outputLanguages.includes(target))throw Error('Invalid translation configuration.');
  if(!Number.isFinite(maxInputSeconds)||maxInputSeconds<=0||maxInputSeconds>3600||
    !Number.isFinite(maxSessionSeconds)||maxSessionSeconds<=0||maxSessionSeconds>3600)throw Error('A bounded usage reservation is required.');
  if(typeof socketFactory!=='function')throw Error('Server WebSocket transport is required.');
  let phase='connecting',bytes=0,firstInput=null,firstAudio=null,firstCaption=null,drainTimer;
  const socket=socketFactory(TRANSLATION_URL,{headers:{Authorization:`Bearer ${key}`,
    'OpenAI-Safety-Identifier':createHash('sha256').update(userId).digest('hex')}});
  const emit=event=>notifyConsumer(onEvent,event,()=>abort('consumer_error'));
  const metrics=()=>({inputSeconds:bytes/48000,firstAudioMs:firstAudio,firstCaptionMs:firstCaption});
  const cleanup=()=>{clearTimeout(deadline);clearTimeout(drainTimer);clearTimeout(setupTimer);};
  function abort(reason='interrupted'){
    if(phase==='closed')return;
    phase='closed';cleanup();stopTransport(socket);emit({type:'closed',reason,usage:metrics()});
  }
  const deadline=setTimeout(()=>abort('session_limit'),maxSessionSeconds*1000);
  deadline.unref?.();
  const setupTimer=setTimeout(()=>abort('setup_timeout'),Math.min(10000,maxSessionSeconds*1000));
  setupTimer.unref?.();
  function send(event){
    try{socket.send(JSON.stringify(event),error=>{if(error)abort('transport_error');});}
    catch{abort('transport_error');return false;}
    return phase!=='closed';
  }
  socket.on('open',()=>{
    if(phase!=='connecting')return;
    phase='configuring';
    send({type:'session.update',session:{audio:{output:{language:target}}}});
  });
  socket.on('message',raw=>{
    if(phase==='closed')return;
    let event;
    try{event=parseProviderEvent(raw);}
    catch{return abort('invalid_provider_event');}
    if(event.type==='session.updated'&&phase==='configuring'){clearTimeout(setupTimer);phase='ready';emit({type:'ready'});}
    else if(event.type==='session.output_audio.delta'&&typeof event.delta==='string'){
      if(firstInput!==null&&firstAudio===null)firstAudio=now()-firstInput;
      emit({type:'audio',audio:event.delta,format:'pcm16',sampleRate:24000});
    }else if(event.type==='session.output_transcript.delta'&&typeof event.delta==='string'){
      if(firstInput!==null&&firstCaption===null)firstCaption=now()-firstInput;
      emit({type:'caption',text:event.delta,language:target});
    }else if(event.type==='session.input_transcript.delta'&&typeof event.delta==='string'){
      emit({type:'source-caption',text:event.delta});
    }else if(event.type==='session.closed')abort('completed');
    else if(event.type==='error')abort('provider_error');
  });
  socket.on('error',()=>abort('transport_error'));
  socket.on('close',()=>abort('disconnected'));
  return {
    append(pcm){
      if(phase!=='ready')throw Error('Translation stream is not ready.');
      if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>48000)throw Error('Supply at most one second of mono 24 kHz PCM16.');
      if(bytes+pcm.length>maxInputSeconds*48000){abort('quota_limit');throw Error('Reserved audio allowance exhausted.');}
      if(socket.bufferedAmount>480000){abort('backpressure');throw Error('Translation connection is too slow.');}
      if(firstInput===null)firstInput=now();
      // Count attempted delivery conservatively: an async send error cannot prove
      // that the provider did not receive the frame.
      bytes+=pcm.length;
      if(!send({type:'session.input_audio_buffer.append',audio:pcm.toString('base64')}))throw Error('Translation transport failed.');
    },
    finish(){
      if(phase==='closed'||phase==='draining')return;
      if(phase!=='ready')return abort('not_ready');
      phase='draining';if(!send({type:'session.close'}))return;
      drainTimer=setTimeout(()=>abort('drain_timeout'),15000);drainTimer.unref?.();
    },
    interrupt:()=>abort('interrupted'),
    close:()=>abort('canceled'),
    metrics,
  };
}
