// Secrets of people and their devices: what is given out, and what is kept of it.
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// The secret in a cookie or a link. Nobody can guess one, so a plain hash is
// enough to keep: who reads the database cannot sign in with what is there.
export const newSecret = () => randomBytes(32).toString('base64url');
export const hashOf = (secret) => createHash('sha256').update(String(secret ?? '')).digest('hex');
export const sameSecret = (a, b) => timingSafeEqual(Buffer.from(hashOf(a)), Buffer.from(hashOf(b)));

export const newPin = () => String(randomInt(1_000_000)).padStart(6, '0');

// Passwords and PINs can be guessed, so checking one is made slow and takes 32 MB:
// about a tenth of a second for the server, years for somebody with a stolen list.
// The numbers are kept with each hash, so they can go up later.
const COST = { N: 2 ** 15, r: 8, p: 3 };
const derive = (secret, salt, { N, r, p }) =>
  promisify(scrypt)(String(secret).normalize('NFKC'), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });

export async function slowHash(secret) {
  const salt = randomBytes(16);
  const hash = await derive(secret, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

// Without a hash it takes just as long and says no: how long the answer takes
// must not tell whether somebody has an account.
let nobody;
export async function matches(secret, stored) {
  const [, N, r, p, salt, hash] = (stored || (nobody ??= await slowHash(newSecret()))).split('$');
  const given = await derive(secret, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(given, Buffer.from(hash, 'base64')) && Boolean(stored);
}
