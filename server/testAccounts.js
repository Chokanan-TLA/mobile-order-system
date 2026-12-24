// People, devices and sessions for the tests, made straight in the database. How
// they come to be in real life is what accounts.test.js is about.
import { query } from './db.js';
import { hashOf, newSecret, slowHash } from './secrets.js';

// Hashing is slow on purpose, so every password is hashed only once.
const hashes = {};
const hashed = (secret) => (secret ? (hashes[secret] ??= slowHash(secret)) : null);

const one = async (text, params) => (await query(text, params)).rows[0];

// Returns { id, cookie, headers }: a person of the shop who is signed in.
export async function person({ shopId = 1, role = 'owner', name = role, email = null, password, pin, deviceId = null } = {}) {
  const { id } = await one('INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id', [name, email, await hashed(password)]);
  await query('INSERT INTO shop_members (shop_id, user_id, role, pin_hash) VALUES ($1, $2, $3, $4)', [shopId, id, role, await hashed(pin)]);
  const cookie = await session({ shopId, userId: id, deviceId });
  return { id, name, cookie, headers: { 'content-type': 'application/json', cookie } };
}

export async function session({ shopId = 1, userId = null, deviceId = null, hours = 1 }) {
  const secret = newSecret();
  await query(`INSERT INTO sessions (id, shop_id, user_id, device_id, expires_at) VALUES ($1, $2, $3, $4, now() + $5 * INTERVAL '1 hour')`,
    [hashOf(secret), shopId, userId, deviceId, hours]);
  return `mo_session=${secret}`;
}

export async function device({ shopId = 1, name = 'แท็บเล็ต' } = {}) {
  const secret = newSecret();
  const { id } = await one('INSERT INTO devices (shop_id, name, token_hash) VALUES ($1, $2, $3) RETURNING id', [shopId, name, hashOf(secret)]);
  return { id, cookie: `mo_device=${secret}` };
}
