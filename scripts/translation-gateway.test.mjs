import test from 'node:test';
import assert from 'node:assert/strict';
import {createStreamingGateway} from '../packages/translation/gateway.mjs';
import {openGoogleTranslationStream} from '../packages/translation/google-stream.mjs';
import {EventEmitter} from 'node:events';

test('gateway checks authorization before budget and provider, settles exactly once',async()=>{
 const order=[];
 const gateway=createStreamingGateway({environment:{AVELLO_STREAMING_ENABLED:'1',OPENAI_API_KEY:'fixture'},
 authorize:async()=>{order.push('authorize');return {provider:'openai-realtime-translate',userId:'u',workspaceId:'w',source:'en',target:'es',module:'face-to-face',certified:true};},
 reserve:async()=>{order.push('reserve');return {id:'r',approved:true,maxInputSeconds:1,maxSessionSeconds:1};},
 settle:async data=>{order.push('settle');assert.equal(data.workspaceId,'w');assert.equal(data.inputSeconds,0.2);},
 open:options=>{order.push('open');return {close(){options.onEvent({type:'closed',usage:{inputSeconds:0.2}});options.onEvent({type:'closed',usage:{inputSeconds:0.2}});}};}});
 const stream=await gateway.connect({},()=>{});stream.close();await stream.completion;assert.deepEqual(order,['authorize','reserve','open','settle']);
});
test('disabled and production remote modules never reserve or connect',async()=>{
 for(const enabled of ['0','1']){
 const gateway=createStreamingGateway({environment:{AVELLO_STREAMING_ENABLED:enabled,VERCEL_ENV:'production'},authorize:async()=>({provider:'openai-realtime-translate',userId:'u',workspaceId:'w',source:'en',target:'es',module:'live-video',certified:true}),reserve:()=>assert.fail(),settle:()=>assert.fail(),open:()=>assert.fail()});
 await assert.rejects(gateway.connect({},()=>{}));
 }
});
test('Google translation setup and PCM format match dedicated preview protocol',()=>{
 const socket=new EventEmitter();const sent=[];const events=[];socket.send=v=>sent.push(JSON.parse(v));socket.close=()=>{};
 const options={key:'test',target:'es',approved:true,internalTester:true,certifiedTargets:['es'],maxInputSeconds:1,maxSessionSeconds:2,socketFactory:()=>socket,onEvent:e=>events.push(e)};
 assert.throws(()=>openGoogleTranslationStream({...options,internalTester:false}));
 const stream=openGoogleTranslationStream(options);socket.emit('open');socket.emit('message',Buffer.from('{"setupComplete":{}}'));stream.append(Buffer.alloc(3200));
 assert.equal(sent[0].setup.model,'models/gemini-3.5-live-translate-preview');assert.equal(sent[1].realtimeInput.audio.mimeType,'audio/pcm;rate=16000');
 stream.close();assert.equal(stream.metrics().inputSeconds,0.1);
});
