import { Client } from '@neondatabase/serverless';
import { readdir, readFile } from 'node:fs/promises';

const migrationUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!migrationUrl) {
  console.error('Set DATABASE_URL_UNPOOLED (preferred) or DATABASE_URL before running this migration.');
  process.exit(1);
}

const client = new Client({ connectionString: migrationUrl });
try {
  await client.connect();
  const directory = new URL('../neon/migrations/', import.meta.url);
  const migrations = (await readdir(directory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  for (const name of migrations) {
    await client.query('BEGIN');
    await client.query(await readFile(new URL(name, directory), 'utf8'));
    await client.query('COMMIT');
    console.log(`Applied ${name}.`);
  }
  console.log('Speakira Neon schema is ready.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`Neon migration failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
