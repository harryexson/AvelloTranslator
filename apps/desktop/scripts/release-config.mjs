import {writeFileSync} from 'node:fs';
const channel=process.argv[2];
if(!['development','beta','production'].includes(channel))throw Error('Choose development, beta, or production.');
const signed=channel!=='development';
const key=process.env.AVELLO_UPDATER_PUBLIC_KEY;
const endpoint=process.env.AVELLO_UPDATER_ENDPOINT;
if(signed){
  if(!key||!endpoint)throw Error('Set AVELLO_UPDATER_PUBLIC_KEY and AVELLO_UPDATER_ENDPOINT for signed channels.');
  const url=new URL(endpoint);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!url.pathname.split('/').includes(channel))throw Error('Use an HTTPS updater manifest URL containing the exact channel path segment.');
  if(!process.env.TAURI_SIGNING_PRIVATE_KEY)throw Error('Supply TAURI_SIGNING_PRIVATE_KEY through your protected build environment.');
}
const config={identifier:`com.avello.desktop${channel==='production'?'':'.'+channel}`,productName:channel==='production'?'Speakira':`Speakira ${channel}`,bundle:{createUpdaterArtifacts:signed},...(signed?{plugins:{updater:{pubkey:key,endpoints:[endpoint]}}}:{})};
writeFileSync(new URL('../src-tauri/release.generated.json',import.meta.url),JSON.stringify(config,null,2)+'\n');
console.log(`Prepared ${channel} configuration. No build, signing, upload, or publication was performed.`);
