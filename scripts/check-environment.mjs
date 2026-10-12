import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

// Never print environment values, provider error bodies, headers, or raw errors.
const file = new URL('../.env', import.meta.url);
let saved = {};
try {
  saved = parseEnv(await readFile(file, 'utf8'));
} catch {
  console.error('Could not read the project .env file. Create it from .env.example.');
  process.exit(1);
}
const savedKey = (saved.OPENAI_API_KEY || '').trim();
const processKey = (process.env.OPENAI_API_KEY || '').trim();
const placeholder = (value) => !value || /^(your[-_ ]?(openai[-_ ]?)?(api[-_ ]?)?key[-_ ]?here|replace[-_ ]?me)$/i.test(value);
const key = !placeholder(savedKey) ? savedKey : processKey;
console.log(`OpenAI key saved in project .env: ${!placeholder(savedKey) ? 'YES' : 'NO'}`);
console.log(`OpenAI key available to this check: ${!placeholder(key) ? 'YES' : 'NO'}`);
if (placeholder(key)) {
  console.error('Enter the key after OPENAI_API_KEY= in .env and save the file. Do not paste the key into chat.');
  process.exit(1);
}
if (process.argv.includes('--verify')) {
  // Reject known foreign-provider credentials before any network request.
  if (key.startsWith('sk-ant-') || !/^sk-(proj-|svcacct-)?[A-Za-z0-9_-]{20,}$/.test(key)) {
    console.error('Provider format check failed. Save an OpenAI API key; no credential was transmitted.');
    process.exit(1);
  }
  console.log('OpenAI credential format check: PASSED (Anthropic keys rejected before network access).');
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      console.error(`OpenAI credential verification failed (HTTP ${response.status}). No credential or response body was printed.`);
      process.exitCode = 1;
    } else {
      console.log('OpenAI authentication: VERIFIED. Model-specific access, quota and audio calls still need testing.');
    }
  } catch {
    console.error('Could not reach OpenAI within 15 seconds. Check the network and retry.');
    process.exitCode = 1;
  }
}
