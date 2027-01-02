// Database layer: Postgres (Neon or any Postgres) when DATABASE_URL is set,
// otherwise an embedded PGlite database for local development.
import { forgetOldApplications, linkOldBills, migrate, SHOP_ROLE } from './schema.js';

let clientPromise;

async function createClient() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (process.env.VERCEL_ENV === 'preview') {
    console.log('Database server:', new URL(url).hostname.split('.')[0]);
    throw new Error('Stopped before connecting: only the name of the server was wanted.');
  }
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
      async tx(fn, start = '') {
        const conn = await pool.connect();
        let broken;
        try {
          await conn.query(`BEGIN; ${start}`); // in one message to the database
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
  return {
    query: (text, params) => db.query(text, params),
    tx: (fn, start = '') => db.transaction(async (conn) => {
      if (start) await conn.exec(start);
      return fn(conn);
    }),
  };
}

async function init() {
  const client = await createClient();
  await migrate(client);
  await linkOldBills(client);
  await forgetOldApplications(client);
  return client;
}

export function getDb() {
  clientPromise ??= init().catch((err) => {
    clientPromise = undefined;
    throw err;
  });
  return clientPromise;
}

// Sees every shop. Only for what is not about one shop, or to find out which
// shop something belongs to. Everything else goes through inShop().
export async function query(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}

// Runs fn(db) in one transaction that sees every shop. Only for accounts.js and platform.js.
export const transaction = async (fn) => (await getDb()).tx(fn);

// Runs fn(db) for one shop, in one transaction: everything it does with `db` is
// saved, or nothing is. Use only `db` inside, never the global query() above.
//
// Every query says itself which shop it is about (db.shopId). In case one
// forgets, the database shows this transaction only the rows of this shop: see
// 008-row-security in schema.js. SET LOCAL ends with the transaction, so the
// next one on the same connection starts without a shop.
export async function inShop(shopId, fn) {
  if (!Number.isSafeInteger(shopId) || shopId < 1) throw new Error(`Not a shop: ${shopId}`);
  const db = await getDb();
  return db.tx(
    (conn) => fn({ shopId, query: (text, params) => conn.query(text, params) }),
    `SET LOCAL ROLE ${SHOP_ROLE}; SET LOCAL app.shop_id = '${shopId}'`,
  );
}
