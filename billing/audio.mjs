import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import {wavSeconds} from './metering.mjs';
import {billingError as fail} from './verification.mjs';
const formats={'audio/mp4':'mov','audio/m4a':'mov','audio/webm':'matroska','audio/webm;codecs=opus':'matroska','audio/ogg':'ogg','audio/ogg;codecs=opus':'ogg','audio/mpeg':'mp3'};
export function pcmWave(pcm){const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(pcm.length+36,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);return Buffer.concat([header,pcm]);}
/** Decode actual samples rather than trusting client duration or container timestamps. */
export async function normalizeAudio(audio,mime,{signal}={}){
 if(!Buffer.isBuffer(audio)||!audio.length||audio.length>2250000)throw fail('Use a recording shorter than 20 seconds.',413);
 if(mime==='audio/wav')return{audio,mime,seconds:wavSeconds(audio)};
 const format=formats[mime];if(!format)throw fail('Unsupported recording format.');
 if(!ffmpegPath)throw fail('Audio conversion is not available on this server.',503);
 const directory=await mkdtemp(join(tmpdir(),'avello-audio-'));
 try{
  const input=join(directory,'recording');await writeFile(input,audio,{mode:0o600});
  const pcm=await new Promise((resolve,reject)=>{
   const args=['-nostdin','-hide_banner','-loglevel','error','-max_alloc','16777216','-threads','1','-protocol_whitelist','file,pipe','-f',format,...(format==='mov'?['-enable_drefs','0']:[]),'-i',input,'-map','0:a:0','-vn','-sn','-dn','-t','20.1','-ac','1','-ar','16000','-f','s16le','pipe:1'];
   const child=spawn(ffmpegPath,args,{windowsHide:true,stdio:['ignore','pipe','ignore'],signal});let size=0,settled=false,issue=null;const chunks=[];
   const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
   const stop=error=>{if(!issue)issue=error;child.kill('SIGKILL');};
   const timer=setTimeout(()=>stop(fail('Recording conversion timed out. Try a shorter message.',422)),15000);
   child.stdout.on('data',chunk=>{size+=chunk.length;if(size>640000)stop(fail('Speak for at most 20 seconds per turn.'));else chunks.push(chunk);});
   child.on('error',()=>{const error=fail(signal?.aborted?'Request canceled.':'Audio conversion is unavailable.',signal?.aborted?499:503);if(child.pid)stop(error);else finish(error);});
   child.on('close',code=>{if(issue)finish(issue);else if(code!==0)finish(fail('Could not read this recording. Please record it again.',422));else if(size<3200)finish(fail('That recording was too short.',422));else finish(null,Buffer.concat(chunks));});
  });
  const wav=pcmWave(pcm);return{audio:wav,mime:'audio/wav',seconds:wavSeconds(wav)};
 }finally{await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:50});}
}
