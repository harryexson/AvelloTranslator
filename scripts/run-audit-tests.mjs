import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

// Discover every root regression suite; newly added suites cannot silently miss CI.
const build=spawnSync(process.execPath,['scripts/build-web.mjs'],{stdio:'inherit'});
if(build.status!==0)process.exit(build.status||1);
const tests=readdirSync('scripts').filter(name=>name.endsWith('.test.mjs')).sort().map(name=>'scripts/'+name);
const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...tests],{stdio:'inherit'});
process.exit(result.status??1);
