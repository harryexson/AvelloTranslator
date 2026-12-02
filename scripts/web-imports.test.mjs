import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, access} from 'node:fs/promises';
import {resolve, dirname, relative} from 'node:path';

test('built billing and business pages include every relative JavaScript dependency', async () => {
  const root=resolve('dist');
  const visited=new Set();
  async function check(file) {
    if(visited.has(file))return;
    visited.add(file);
    assert.ok(!relative(root,file).startsWith('..'),'Dependency stays within public build');
    await access(file);
    const source=await readFile(file,'utf8');
    for(const match of source.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
      await check(resolve(dirname(file),match[1]));
    }
  }
  await check(resolve(root,'billing.js'));
  await check(resolve(root,'business.js'));
});
