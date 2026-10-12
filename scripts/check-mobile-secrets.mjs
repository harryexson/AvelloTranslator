import {readFileSync,readdirSync,statSync} from 'node:fs';
import {parseEnv} from 'node:util';
import assert from 'node:assert/strict';
const key=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8')).OPENAI_API_KEY;
let count=0;
function scan(dir){for(const name of readdirSync(dir)){const path=dir+'/'+name;if(statSync(path).isDirectory())scan(path);else{const bytes=readFileSync(path);assert.ok(!key||!bytes.includes(Buffer.from(key)),'A secret was found in a mobile artifact.');count++;}}}
scan(new URL('../apps/mobile/dist',import.meta.url).pathname.replace(/^\/(\w:)/,'$1'));
console.log(`PASS: ${count} mobile bundle files checked; saved API key absent.`);
