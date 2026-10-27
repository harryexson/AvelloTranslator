import { Client } from '@neondatabase/serverless';
import { randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL_UNPOOLED (preferred) or DATABASE_URL in .env first.');

const client = new Client({ connectionString: databaseUrl });
const identities = [
  { email: 'harryexson+avello-personal@gmail.com', type: 'personal' },
  { email: 'harryexson+avello-business@gmail.com', type: 'business' },
];
const generated = [];

try {
  await client.connect();
  await client.query('BEGIN');
  for (const identity of identities) {
    const existing = await client.query('SELECT id FROM public.avello_users WHERE email=$1', [identity.email]);
    if (existing.rows.length) throw new Error(`Refusing to change an existing account (${identity.email}).`);
    const id = randomUUID();
    const password = `Av-${randomBytes(18).toString('base64url')}!9`;
    const salt = randomBytes(16).toString('hex');
    const hash = Buffer.from(await scrypt(password, salt, 64)).toString('hex');
    await client.query('INSERT INTO public.avello_users(id,email,password_hash,email_verified_at) VALUES($1,$2,$3,now())', [id, identity.email, `scrypt$${salt}$${hash}`]);
    for (const kind of ['consumer', 'business']) {
      const title = kind === 'business' ? `Avello ${identity.type} QA` : `Avello ${identity.type} Personal`;
      const accountName = kind === 'business' ? title : 'Avello Personal';
      await client.query('SELECT public.billing_create_account($1,$2,$3,$4,$5,$6)', [id, kind, accountName, 'US', kind === 'business' ? 'hospitality' : null, identity.email]);
    }
    generated.push({ ...identity, password, id });
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end().catch(() => {});
}

console.log('Created two test identities with Personal and Business accounts. Configure these IDs in the server-only Vercel Production and Preview environment variables:');
console.log(`AVELLO_DEVELOPER_ACCESS_ENABLED=1`);
console.log(`AVELLO_DEVELOPER_USER_IDS=${generated.map(item => item.id).join(',')}`);
for (const item of generated) console.log(JSON.stringify({ email: item.email, temporaryPassword: item.password, userId: item.id }));
