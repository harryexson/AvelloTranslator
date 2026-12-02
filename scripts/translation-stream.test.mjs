import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {openTranslationStream,TRANSLATION_URL} from '../packages/translation/openai-stream.mjs';
import {estimateTranslationCost} from '../packages/translation/costs.mjs';
function fixture(overrides={}){
 const socket=new EventEmitter();socket.sent=[];socket.bufferedAmount=0;socket.send=s=>socket.sent.push(JSON.parse(s));socket.close=()=>{socket.closed=true;};
 const events=[];let time=100;
 const stream=openTranslationStream({key:'test-secret',userId:'test-user',target:'es',approved:true,maxInputSeconds:2,maxSessionSeconds:20,
 socketFactory:(url,options)=>{assert.equal(url,TRANSLATION_URL);assert.ok(!options.headers['OpenAI-Safety-Identifier'].includes('test-user'));return socket;},onEvent:e=>events.push(e),now:()=>time,...overrides});
 const event=e=>socket.emit('message',Buffer.from(JSON.stringify(e)));
 const ready=()=>{socket.emit('open');event({type:'session.updated'});};
 return {socket,events,stream,event,ready,tick:()=>{time+=50;}};
}
test('approval and output compatibility are checked before a provider connection',()=>{
 for(const overrides of [{approved:false},{target:'ny'},{maxInputSeconds:0},{maxSessionSeconds:Infinity}])assert.throws(()=>fixture(overrides));
});
test('translation protocol streams audio and captions, then drains final output',()=>{
 const f=fixture();f.ready();assert.equal(f.socket.sent[0].session.audio.output.language,'es');
 f.stream.append(Buffer.alloc(4800));assert.equal(f.socket.sent[1].type,'session.input_audio_buffer.append');
 f.tick();f.event({type:'session.output_audio.delta',delta:'AAA='});f.event({type:'session.output_transcript.delta',delta:'Hola'});
 f.stream.finish();assert.equal(f.socket.sent.at(-1).type,'session.close');assert.ok(!f.socket.closed);
 f.event({type:'session.output_transcript.delta',delta:' mundo'});f.event({type:'session.closed'});
 assert.equal(f.events.filter(e=>e.type==='caption').length,2);assert.equal(f.stream.metrics().firstAudioMs,50);
 assert.equal(f.stream.metrics().inputSeconds,0.1);assert.ok(f.socket.closed);
 assert.ok(!f.socket.sent.some(e=>e.type==='response.create'));
});
test('interruption suppresses late audio and quota exhaustion closes transport',()=>{
 const f=fixture();f.ready();f.stream.interrupt();f.event({type:'session.output_audio.delta',delta:'AAA='});assert.equal(f.events.filter(e=>e.type==='audio').length,0);
 const q=fixture();q.ready();q.stream.append(Buffer.alloc(48000));q.stream.append(Buffer.alloc(48000));assert.throws(()=>q.stream.append(Buffer.alloc(2)));assert.ok(q.socket.closed);
});
test('disconnect and malformed events terminate without replay or raw errors',()=>{
 const f=fixture();f.ready();f.socket.emit('message',Buffer.from('secret invalid'));assert.equal(f.events.at(-1).reason,'invalid_provider_event');assert.ok(!JSON.stringify(f.events).includes('secret'));
});
test('one and two continuous streams have explicit, separate cost estimates',()=>{
 assert.equal(estimateTranslationCost({provider:'openai-realtime-translate',inputSeconds:60}).usd,0.034);
 assert.equal(estimateTranslationCost({provider:'openai-realtime-translate',inputSeconds:60,streams:2}).usd,0.068);
 assert.equal(estimateTranslationCost({provider:'google-live-translate-preview',inputSeconds:60,outputSeconds:60}).usd,0.03675);
 assert.throws(()=>estimateTranslationCost({provider:'azure',inputSeconds:60}));
});
