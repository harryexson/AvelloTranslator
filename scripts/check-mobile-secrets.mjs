import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';
import assert from 'node:assert/strict';
const key=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8')).OPENAI_API_KEY;
let count=0;
function scan(dir){for(const name of readdirSync(dir)){const path=dir+'/'+name;if(statSync(path).isDirectory())scan(path);else{const bytes=readFileSync(path);assert.ok(!key||!bytes.includes(Buffer.from(key)),'A secret was found in a mobile artifact.');count++;}}}
const output=process.argv[2]||new URL('../apps/mobile/dist',import.meta.url).pathname.replace(/^\/(\w:)/,'$1');
if(!existsSync(output)){console.error('BLOCKED: mobile export directory does not exist. Export the app first, or pass its output directory.');process.exit(2);}
scan(output);
console.log(`PASS: ${count} mobile bundle files checked; saved API key absent.`);
