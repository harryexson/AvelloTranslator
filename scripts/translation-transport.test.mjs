import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket,{WebSocketServer} from 'ws';
import {openTranslationStream} from '../packages/translation/openai-stream.mjs';

test('real loopback WebSocket exchanges translation frames and drains output',async()=>{
 const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
 let stream;const frames=[];const captions=[];
 try{
  server.on('connection',socket=>socket.on('message',raw=>{
   const event=JSON.parse(raw);frames.push(event.type);
   if(event.type==='session.update')socket.send(JSON.stringify({type:'session.updated'}));
   if(event.type==='session.input_audio_buffer.append')socket.send(JSON.stringify({type:'session.output_transcript.delta',delta:'fixture caption'}));
   if(event.type==='session.close')socket.send(JSON.stringify({type:'session.closed'}));
  }));
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Loopback exchange timed out')),3000);
   stream=openTranslationStream({key:'local-fixture-only',userId:'fixture',target:'es',approved:true,maxInputSeconds:1,maxSessionSeconds:3,
    socketFactory:()=>new WebSocket(`ws://127.0.0.1:${server.address().port}`),
    onEvent:event=>{
     if(event.type==='ready'){stream.append(Buffer.alloc(4800));stream.finish();}
     if(event.type==='caption')captions.push(event.text);
     if(event.type==='closed'){clearTimeout(timer);event.reason==='completed'?resolve():reject(Error(event.reason));}
    }});
  });
  assert.deepEqual(frames,['session.update','session.input_audio_buffer.append','session.close']);
  assert.deepEqual(captions,['fixture caption']);
 }finally{stream?.close();for(const socket of server.clients)socket.terminate();await new Promise(resolve=>server.close(resolve));}
});
