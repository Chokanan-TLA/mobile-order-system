// Database layer: Postgres (Neon or any Postgres) when DATABASE_URL is set,
// otherwise an embedded PGlite database for local development.
import { SCHEMA_SQL, seed } from './schema.js';

let clientPromise;

async function createClient() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
      max: 5,
    });
    return { query: (text, params) => pool.query(text, params) };
  }
  if (process.env.VERCEL) {
    throw new Error('DATABASE_URL is not set. Connect a Postgres database (e.g. Neon) to this Vercel project.');
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dataDir = process.env.PGLITE_DIR ?? './.data/pglite';
  if (dataDir !== 'memory') {
    const { mkdirSync } = await import('node:fs');
    const { dirname } = await import('node:path');
    mkdirSync(dirname(dataDir), { recursive: true });
  }
  const db = dataDir === 'memory' ? new PGlite() : new PGlite(dataDir);
  await db.waitReady;
  return { query: (text, params) => db.query(text, params) };
}

async function init() {
  const client = await createClient();
  for (const stmt of SCHEMA_SQL) await client.query(stmt);
  await seed(client);
  return client;
}

export function getDb() {
  clientPromise ??= init().catch((err) => {
    clientPromise = undefined;
    throw err;
  });
  return clientPromise;
}

export async function query(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}
