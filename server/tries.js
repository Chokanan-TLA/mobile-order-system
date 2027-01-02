// How often somebody may get a password, PIN or code wrong before having to wait.
import { query } from './db.js';
import { httpError } from './pricing.js';
import { hashOf } from './secrets.js';

const WAIT_MINUTES = 15;

// Counts a try before it is checked, so that many at the same moment count as
// well. After `most` tries the wait starts, also for the right answer. `limits`
// is { what is tried: most }. Call the returned function when it was right.
const TOO_MANY = (minutes) => `ใส่ผิดหลายครั้งเกินไป รออีก ${minutes} นาทีแล้วลองใหม่`;
export async function countTry(limits, tooMany = TOO_MANY) {
  const names = Object.keys(limits);
  for (const name of names) {
    const { rows: [t] } = await query(
      `INSERT INTO sign_in_tries AS t (name, tries, until) VALUES ($1, 1, now() + $3 * INTERVAL '1 minute')
       ON CONFLICT (name) DO UPDATE SET
         tries = CASE WHEN t.until < now() THEN 1 ELSE t.tries + 1 END,
         until = CASE WHEN t.until < now() OR t.tries < $2 THEN EXCLUDED.until ELSE t.until END
       RETURNING tries, CEIL(EXTRACT(EPOCH FROM until - now()) / 60)::int AS minutes`,
      [hashOf(name), limits[name], WAIT_MINUTES],
    );
    if (t.tries > limits[name]) throw httpError(429, tooMany(Math.max(1, t.minutes)));
  }
  return () => forgetTries(...names);
}

// The names hold email and network addresses, so only their hashes are kept.
export const forgetTries = (...names) =>
  query('DELETE FROM sign_in_tries WHERE name = ANY($1::text[]) OR until < now()', [names.map(hashOf)]);

// Where a request comes from. Vercel writes this header itself, so whoever
// sends the request cannot choose it there.
export const addressOf = (req) => (process.env.VERCEL && req.get('x-real-ip')) || req.socket.remoteAddress || 'unknown';
