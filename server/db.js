// Database layer: Postgres (Neon or any Postgres) when DATABASE_URL is set,
// otherwise an embedded PGlite database for local development.
import { migrate, linkOldBills, seed } from './schema.js';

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
    // Neon closes idle connections when it goes to sleep. Without a listener
    // that error would crash the process; the pool opens a new one by itself.
    pool.on('error', (err) => console.error('Idle database connection closed:', err.message));
    return {
      query: (text, params) => pool.query(text, params),
      async tx(fn) {
        const conn = await pool.connect();
        let broken;
        try {
          await conn.query('BEGIN');
          const result = await fn(conn);
          await conn.query('COMMIT');
          return result;
        } catch (err) {
          await conn.query('ROLLBACK').catch((e) => { broken = e; });
          throw err;
        } finally {
          conn.release(broken);
        }
      },
    };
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
  return { query: (text, params) => db.query(text, params), tx: (fn) => db.transaction(fn) };
}

async function init() {
  const client = await createClient();
  await migrate(client);
  await linkOldBills(client);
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

// Runs fn(db) in one transaction: everything it does with `db` is saved, or
// nothing is. Use only `db` inside, never the global query() above.
export async function tx(fn) {
  const db = await getDb();
  return db.tx(fn);
}
