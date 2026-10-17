import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { execFileSync, spawnSync } from 'node:child_process';

const environment = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const secrets = Object.entries(environment).filter(([name,value]) => value && value.length >= 8 && !name.startsWith('EXPO_PUBLIC_') && /KEY|SECRET|TOKEN|PASSWORD|ACCESS_CODE|AUTHORIZATION/.test(name)).map(([,value])=>value);
const files = execFileSync('git', ['diff', '--cached', '--name-only', '-z'])
  .toString('utf8').split('\0').filter(Boolean);
for (const file of files) {
  const result = spawnSync('git', ['show', `:${file}`], { maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Could not inspect a staged file.');
  if (secrets.some((secret) => result.stdout.includes(Buffer.from(secret)))) {
    console.error('A configured secret is staged. Commit stopped.');
    process.exit(1);
  }
}
console.log(`PASS: ${files.length} staged files checked; configured server secrets are not staged.`);
