import {billingError as fail} from './verification.mjs';
/** Customer seconds = successful uploaded PCM audio duration, rounded up once per
 * turn. Silence inside the recording counts. Replays and failed requests do not.
 * Both directions share one account ledger. Provider usage is a separate field.
 * Containers without a trusted duration parser remain blocked in the paid path. */
export function wavSeconds(audio){
  if(!Buffer.isBuffer(audio)||audio.length<44||audio.toString('ascii',0,4)!=='RIFF'||audio.toString('ascii',8,12)!=='WAVE'||audio.readUInt32LE(4)+8!==audio.length)throw fail('Paid metering currently requires a valid PCM WAV recording.');
  let format,rate,channels,bits,block,data=0,offset=12;
  while(offset+8<=audio.length){const id=audio.toString('ascii',offset,offset+4),size=audio.readUInt32LE(offset+4),start=offset+8;if(start+size>audio.length)throw fail('Invalid WAV data.');if(id==='fmt '){if(size<16||format!==undefined)throw fail('Invalid WAV format.');format=audio.readUInt16LE(start);channels=audio.readUInt16LE(start+2);rate=audio.readUInt32LE(start+4);block=audio.readUInt16LE(start+12);bits=audio.readUInt16LE(start+14);if(audio.readUInt32LE(start+8)!==rate*block)throw fail('Invalid WAV byte rate.');}if(id==='data')data+=size;offset=start+size+(size%2);}
  if(format!==1||![1,2].includes(channels)||![8000,16000,22050,24000,44100,48000].includes(rate)||![16,24,32].includes(bits)||block!==channels*bits/8||!data||data%block)throw fail('Unsupported PCM WAV recording.');
  const seconds=data/(rate*block);if(seconds>20||seconds<.1)throw fail('Record between 0.1 and 20 seconds per turn.');return Math.ceil(seconds);
}
