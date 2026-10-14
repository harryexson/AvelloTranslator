import {networkInterfaces} from 'node:os';
import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const addresses=Object.values(networkInterfaces()).flat().filter(a=>a&&a.family==='IPv4'&&!a.internal&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address));
const address=process.env.AVELLO_LAN_IP||addresses[0]?.address;
if(!address){console.error('No private-network address found. Connect to Wi-Fi first.');process.exit(1);}
const url=`http://${address}:8788`;
writeFileSync(new URL('../apps/mobile/.env.local',import.meta.url),`# Local Expo Go testing only. Public backend address, no secrets.\nEXPO_PUBLIC_API_BASE_URL=${url}\n`);
console.log(`Phone test backend: ${url}. Phone and computer must share a trusted Wi-Fi network.`);
const child=spawn(process.execPath,['--use-system-ca',fileURLToPath(new URL('../apps/api/server.mjs',import.meta.url))],{stdio:'inherit',env:{...process.env,API_HOST:address,PORT:'8788',AVELLO_EXPO_GO_TEST:'1'}});
process.on('SIGINT',()=>child.kill());child.on('exit',code=>process.exit(code??0));
