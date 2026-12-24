// The people of a shop, their devices, and signing in. The tables of this file are
// closed to the role that inShop() works with, so no other part of the program
// can read a password hash or make an account by mistake. Every query says
// itself which shop it is about.
import { cookieOf, DEVICE, dropCookie, SESSION, setCookie } from './cookies.js';
import { inShop, query, transaction } from './db.js';
import { httpError } from './pricing.js';
import { FIRST_SHOP } from './schema.js';
import { hashOf, matches, newPin, newSecret, sameSecret, slowHash } from './secrets.js';
import { loadSettings } from './settings.js';
import { askedShop, hoursOf, isSharedPin, refuse, WITH_PASSWORD, whoIs } from './staff.js';
import { addressOf, countTry, forgetTries } from './tries.js';
import { emailError, passwordError } from '../shared/password.js';

const LINK_HOURS = 24;
const WITH_PIN = ['cashier', 'kitchen'];

export const text = (value, longest) => String(value ?? '').trim().slice(0, longest);

export function nameOf(body) {
  const name = text(body?.name, 60);
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อ');
  return name;
}
export function emailOf(body) {
  const email = text(body?.email, 200).toLowerCase();
  if (emailError(email)) throw httpError(400, emailError(email));
  return email;
}
function newPassword(password) {
  const problem = passwordError(password);
  if (problem) throw httpError(400, problem);
  return slowHash(password);
}

export const note = (db, shopId, userId, action, detail = {}) =>
  db.query('INSERT INTO audit_logs (shop_id, user_id, action, detail) VALUES ($1, $2, $3, $4)', [shopId, userId, action, JSON.stringify(detail)]);

// ---------- signed in ----------
// Always a new secret, and the one this browser had before stops working.
async function signIn(req, res, { shopId, userId = null, deviceId = null }) {
  const secret = newSecret();
  await query('DELETE FROM sessions WHERE id = $1 OR expires_at < now()', [hashOf(cookieOf(req, SESSION))]);
  await query(
    `INSERT INTO sessions (id, shop_id, user_id, device_id, expires_at) VALUES ($1, $2, $3, $4, now() + $5 * INTERVAL '1 hour')`,
    [hashOf(secret), shopId, userId, deviceId, hoursOf(deviceId)],
  );
  setCookie(res, SESSION, secret);
}

export async function signOut(req, res) {
  await query('DELETE FROM sessions WHERE id = $1', [hashOf(cookieOf(req, SESSION))]);
  dropCookie(res, SESSION);
}

async function deviceOf(req) {
  const secret = cookieOf(req, DEVICE);
  if (!secret) return null;
  return (await query('SELECT id, shop_id, name FROM devices WHERE token_hash = $1', [hashOf(secret)])).rows[0] ?? null;
}

const hasOwner = async (db, shopId) =>
  (await db.query(`SELECT 1 FROM shop_members WHERE shop_id = $1 AND role = 'owner' LIMIT 1`, [shopId])).rows.length > 0;
export const setupCode = () => (process.env.OWNER_SETUP_CODE ?? '').trim();
export const codeIsSet = () => setupCode().length >= 12;
const canSetUp = async () => codeIsSet() && !(await hasOwner({ query }, FIRST_SHOP));

// What a staff page needs to know, also before anybody signed in: who it is, what
// they may do in the shop the page is about, and the ways to sign in.
export async function sessionInfo(req) {
  const slug = askedShop(req);
  const [who, device, asked] = await Promise.all([whoIs(req), deviceOf(req), shopOf(slug)]);
  const atFirst = !slug || asked?.id === FIRST_SHOP;
  const here = device && (!slug || device.shop_id === asked?.id) ? device : null;
  return {
    user: who && {
      id: who.userId, name: who.name, email: who.email, role: who.role, can: who.can,
      read_only: who.readOnly, viewing: who.viewing, platform: who.platform,
    },
    // null when there is no such shop, or this person has no business there.
    shop: who && (who.role || who.viewing) ? { slug: who.slug, name: await shopName(who.shopId), suspended: who.suspended } : null,
    home: who && who.homeSlug,
    shops: who?.userId ? await shopsOf(who.userId) : [],
    unknown_shop: Boolean(slug && !asked),
    // Only a device of the shop shows who works there.
    device: here && {
      name: here.name,
      shop_name: await shopName(here.shop_id),
      people: (await query(
        `SELECT u.id, u.name, m.role FROM shop_members m JOIN users u ON u.id = m.user_id
         WHERE m.shop_id = $1 AND m.role = ANY($2::text[]) ORDER BY u.name, u.id`, [here.shop_id, WITH_PIN])).rows,
    },
    shared_pin: atFirst && (await query('SELECT shared_pin_closed_at IS NULL AS open FROM shops WHERE id = $1', [FIRST_SHOP])).rows[0].open,
    setup: atFirst && await canSetUp(),
    // Whether they can make themselves the platform admin (claim in platform.js).
    claim: Boolean(who?.userId) && codeIsSet() && await mayClaim({ query }, who.userId),
  };
}
export const mayClaim = async (db, userId) => (await db.query(
  `SELECT 1 FROM shop_members WHERE shop_id = $1 AND user_id = $2 AND role = 'owner' AND NOT EXISTS (SELECT 1 FROM users WHERE is_platform_admin)`,
  [FIRST_SHOP, userId])).rows.length > 0;
const shopOf = async (slug) => (slug ? (await query('SELECT id FROM shops WHERE slug = $1', [slug])).rows[0] : null);
const shopName = async (shopId) => (await inShop(shopId, loadSettings)).shop_name;

// The shops that somebody can go to with one password.
const shopsOf = async (userId) => (await query(
  `SELECT shops.slug, COALESCE(name.value->>'name', '') AS name FROM shop_members m JOIN shops ON shops.id = m.shop_id
     LEFT JOIN settings name ON name.shop_id = shops.id AND name.key = 'shop'
   WHERE m.user_id = $1 AND m.role = ANY($2::text[]) ORDER BY shops.id`, [userId, WITH_PASSWORD])).rows;

// ---------- signing in ----------
const WRONG_PASSWORD = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';

export async function signInWithPassword(req, res) {
  const email = text(req.body?.email, 200).toLowerCase();
  const from = addressOf(req);
  // Many people can share one address (the shop's wifi), so that limit is high.
  await countTry({ [`from:${from}`]: 100 });
  const right = await countTry({ [`email:${email}:${from}`]: 5, [`email:${email}`]: 50 });
  const { rows: [user] } = await query(
    `SELECT u.id, u.password_hash, m.shop_id FROM users u JOIN shop_members m ON m.user_id = u.id JOIN shops ON shops.id = m.shop_id
     WHERE lower(u.email) = $1 AND m.role = ANY($2::text[]) ORDER BY shops.slug = $3 DESC NULLS LAST, m.shop_id LIMIT 1`, [email, WITH_PASSWORD, askedShop(req)]);
  if (!(await matches(text(req.body?.password, 1000), user?.password_hash))) throw httpError(401, WRONG_PASSWORD);
  await right();
  // On a device of the shop it ends with the working day, like for the others.
  const device = await deviceOf(req);
  await signIn(req, res, { shopId: user.shop_id, userId: user.id, deviceId: device?.shop_id === user.shop_id ? device.id : null });
}

export async function signInWithPin(req, res) {
  const device = await deviceOf(req);
  if (!device) throw httpError(403, 'เครื่องนี้ยังไม่ได้ผูกกับร้าน ให้เจ้าของร้านหรือผู้จัดการผูกเครื่องก่อน');
  const userId = Number(req.body?.user_id);
  const { rows: [member] } = await query(
    'SELECT user_id, pin_hash FROM shop_members WHERE shop_id = $1 AND user_id = $2 AND role = ANY($3::text[])',
    [device.shop_id, Number.isSafeInteger(userId) && Math.abs(userId) < 2 ** 31 ? userId : 0, WITH_PIN]);
  if (!member) throw httpError(401, 'ไม่พบชื่อนี้แล้ว กรุณาเลือกชื่อใหม่');
  const right = await countTry({ [pinTries(device.shop_id, member.user_id)]: 5 });
  if (!(await matches(text(req.body?.pin, 20), member.pin_hash))) throw httpError(401, 'PIN ไม่ถูกต้อง');
  await right();
  await query('UPDATE devices SET last_used_at = now() WHERE id = $1', [device.id]);
  await signIn(req, res, { shopId: device.shop_id, userId: member.user_id, deviceId: device.id });
}
const pinTries = (shopId, userId) => `pin:${shopId}:${userId}`;

// The PIN that everybody shares, until the owner closes it.
export async function signInWithSharedPin(req, res) {
  if (!(await isSharedPin(text(req.body?.pin, 100)))) throw httpError(401, 'PIN ไม่ถูกต้อง');
  await signIn(req, res, { shopId: FIRST_SHOP });
}

// ---------- the first owner ----------
// Whoever can set OWNER_SETUP_CODE where the server runs owns the shop. It works
// once: as soon as there is an owner, that one adds the others.
export async function setUpOwner(req, res) {
  if (!(await canSetUp())) throw httpError(409, 'ร้านนี้มีเจ้าของแล้ว หรือยังไม่ได้ตั้งรหัสตั้งต้นที่เซิร์ฟเวอร์');
  const right = await countTry({ [`setup:${addressOf(req)}`]: 5 });
  if (!sameSecret(text(req.body?.code, 500), setupCode())) throw httpError(403, 'รหัสตั้งต้นไม่ถูกต้อง');
  await right();
  const name = nameOf(req.body);
  const email = emailOf(req.body);
  const hash = await newPassword(req.body?.password);
  const userId = await transaction(async (db) => {
    await lockShop(db, FIRST_SHOP);
    if (await hasOwner(db, FIRST_SHOP)) throw httpError(409, 'ร้านนี้มีเจ้าของแล้ว');
    const user = await addPerson(db, { shopId: FIRST_SHOP, name, email, role: 'owner' });
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user, hash]);
    await note(db, FIRST_SHOP, user, 'shop.owner_set_up');
    return user;
  });
  await signIn(req, res, { shopId: FIRST_SHOP, userId });
}

// ---------- links to choose a password ----------
export async function newLink(db, shopId, userId, hours = LINK_HOURS) {
  const token = newSecret();
  await db.query('DELETE FROM password_links WHERE expires_at < now() OR (shop_id = $1 AND user_id = $2)', [shopId, userId]);
  await db.query(`INSERT INTO password_links (id, shop_id, user_id, expires_at) VALUES ($1, $2, $3, now() + $4 * INTERVAL '1 hour')`,
    [hashOf(token), shopId, userId, hours]);
  return token;
}

const DEAD_LINK = 'ลิงก์นี้หมดอายุหรือถูกใช้ไปแล้ว ขอลิงก์ใหม่จากคนที่ส่งลิงก์นี้ให้';

export async function linkInfo(req) {
  const { rows: [person] } = await query(
    `SELECT u.name, u.email FROM password_links l JOIN users u ON u.id = l.user_id WHERE l.id = $1 AND l.expires_at > now()`,
    [hashOf(req.body?.token)]);
  if (!person) throw httpError(404, DEAD_LINK);
  return person;
}

export async function usePasswordLink(req, res) {
  await linkInfo(req); // before the slow part
  const hash = await newPassword(req.body?.password);
  const link = await transaction(async (db) => {
    // Deleting it is what makes it work only once.
    const { rows: [l] } = await db.query('DELETE FROM password_links WHERE id = $1 AND expires_at > now() RETURNING shop_id, user_id', [hashOf(req.body?.token)]);
    if (!l) throw httpError(404, DEAD_LINK);
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [l.user_id, hash]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [l.user_id]);
    await db.query('DELETE FROM password_links WHERE user_id = $1', [l.user_id]); // from another shop
    await note(db, l.shop_id, l.user_id, 'password.set_with_link');
    return l;
  });
  await signIn(req, res, { shopId: link.shop_id, userId: link.user_id });
}

export async function changePassword(req) {
  const { userId, shopId } = req.staff;
  const { rows: [user] } = await query('SELECT password_hash FROM users WHERE id = $1 AND password_hash IS NOT NULL', [userId]);
  if (!user) refuse();
  const right = await countTry({ [`password:${userId}`]: 5 });
  if (!(await matches(text(req.body?.current, 1000), user.password_hash))) throw httpError(400, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  await right();
  const hash = await newPassword(req.body?.password);
  await transaction(async (db) => {
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, hash]);
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [userId, hashOf(cookieOf(req, SESSION))]);
    await db.query('DELETE FROM password_links WHERE user_id = $1', [userId]);
    await note(db, shopId, userId, 'password.changed');
  });
}

// ---------- the people of a shop ----------
export const lockShop = (db, shopId) => db.query('SELECT 1 FROM shops WHERE id = $1 FOR UPDATE', [shopId]);

// Changes to people happen one at a time per shop. Somebody who was removed a
// moment ago must not get another change in, so this looks again.
const changePeople = (req, change) => transaction(async (db) => {
  const { shopId, userId } = req.staff;
  await lockShop(db, shopId);
  const { rows: [me] } = await db.query('SELECT role FROM shop_members WHERE shop_id = $1 AND user_id = $2', [shopId, userId]);
  if (me?.role !== req.staff.role) refuse();
  return change(db, shopId);
});

// Only owners decide about owners and managers.
function mayManage(req, role) {
  if (WITH_PASSWORD.includes(role) && !req.staff.can.includes('managers')) refuse();
}

async function memberById(db, req) {
  const { rows: [m] } = await db.query(
    `SELECT u.id, u.name, u.is_platform_admin, m.role, EXISTS (SELECT 1 FROM shop_members o WHERE o.user_id = u.id AND o.shop_id <> m.shop_id) AS elsewhere
     FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.shop_id = $1 AND m.user_id = $2`, [req.staff.shopId, Number(req.params.id)]);
  if (!m) throw httpError(404, 'ไม่พบคนนี้ในร้าน');
  mayManage(req, m.role);
  return m;
}

// Returns the id. Somebody who worked here before comes back as the same person,
// but the old password is gone.
export async function addPerson(db, { shopId, name, email = null, role, pinHash = null }) {
  let user;
  if (email) {
    ({ rows: [user] } = await db.query(
      `SELECT id, is_platform_admin, EXISTS (SELECT 1 FROM shop_members WHERE user_id = users.id) AS member FROM users WHERE lower(email) = $1 FOR UPDATE`, [email]));
    if (user?.member || user?.is_platform_admin) throw httpError(409, 'อีเมลนี้มีบัญชีอยู่แล้ว');
  }
  if (user) await db.query('UPDATE users SET name = $2, password_hash = NULL WHERE id = $1', [user.id, name]);
  else ({ rows: [user] } = await db.query('INSERT INTO users (name, email) VALUES ($1, $2) RETURNING id', [name, email]));
  await db.query('INSERT INTO shop_members (shop_id, user_id, role, pin_hash) VALUES ($1, $2, $3, $4)', [shopId, user.id, role, pinHash]);
  return user.id;
}

export async function listStaff(req) {
  const { shopId, userId } = req.staff;
  const { rows: people } = await query(
    `SELECT u.id, u.name, u.email, m.role, m.role = ANY($2::text[]) AND u.password_hash IS NULL AS invited
     FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.shop_id = $1
     ORDER BY array_position(ARRAY['owner', 'manager', 'cashier', 'kitchen'], m.role), u.name, u.id`, [shopId, WITH_PASSWORD]);
  const { rows: devices } = await query('SELECT id, name, created_at, last_used_at, token_hash FROM devices WHERE shop_id = $1 ORDER BY name, id', [shopId]);
  const { rows: [shop] } = await query('SELECT id = $2 AND shared_pin_closed_at IS NULL AS shared_pin FROM shops WHERE id = $1', [shopId, FIRST_SHOP]);
  const here = hashOf(cookieOf(req, DEVICE));
  return {
    people: people.map((p) => ({ ...p, me: p.id === userId })),
    devices: devices.map(({ token_hash, ...d }) => ({ ...d, here: token_hash === here })),
    shared_pin: shop.shared_pin,
  };
}

// The answer holds the new PIN or the link, and nothing shows them again.
export async function addStaff(req) {
  const role = String(req.body?.role ?? '');
  if (![...WITH_PASSWORD, ...WITH_PIN].includes(role)) throw httpError(400, 'กรุณาเลือกหน้าที่');
  mayManage(req, role);
  const name = nameOf(req.body);
  const withPin = WITH_PIN.includes(role);
  const email = withPin ? null : emailOf(req.body);
  const pin = withPin ? newPin() : null;
  const pinHash = pin && await slowHash(pin);
  return changePeople(req, async (db, shopId) => {
    const id = await addPerson(db, { shopId, name, email, role, pinHash });
    await note(db, shopId, req.staff.userId, 'staff.added', { user_id: id, name, role });
    return { id, name, role, ...(pin ? { pin } : { link: await newLink(db, shopId, id) }) };
  });
}

// A new PIN, or a new link for somebody who forgot the password.
export async function renewSecret(req) {
  const pin = newPin();
  const pinHash = await slowHash(pin);
  const answer = await changePeople(req, async (db, shopId) => {
    const { id, name, role, elsewhere, is_platform_admin: platform } = await memberById(db, req);
    if (WITH_PASSWORD.includes(role)) {
      // One password opens everything this person has, so one shop cannot reset it.
      if (elsewhere || platform) throw httpError(409, 'บัญชีนี้ใช้กับร้านอื่นด้วย จึงออกลิงก์ตั้งรหัสผ่านจากร้านนี้ไม่ได้');
      await note(db, shopId, req.staff.userId, 'staff.link_made', { user_id: id });
      return { id, name, role, link: await newLink(db, shopId, id) };
    }
    await db.query('UPDATE shop_members SET pin_hash = $3 WHERE shop_id = $1 AND user_id = $2', [shopId, id, pinHash]);
    await db.query('DELETE FROM sessions WHERE shop_id = $1 AND user_id = $2', [shopId, id]);
    await note(db, shopId, req.staff.userId, 'staff.pin_renewed', { user_id: id });
    return { id, name, role, pin };
  });
  if (answer.pin) await forgetTries(pinTries(req.staff.shopId, answer.id));
  return answer;
}

// Nobody can remove themselves, so a shop always keeps an owner.
export const removeStaff = (req) => changePeople(req, async (db, shopId) => {
  const { id, name, role, is_platform_admin: platform } = await memberById(db, req);
  if (id === req.staff.userId) throw httpError(409, 'ลบบัญชีของตัวเองไม่ได้ ให้เจ้าของร้านคนอื่นลบให้');
  // Without a shop they could not sign in any more, and nobody else opens shops.
  if (platform) throw httpError(409, 'คนนี้เป็นแอดมินกลาง ลบออกจากร้านไม่ได้');
  // Their sessions and links go with it.
  await db.query('DELETE FROM shop_members WHERE shop_id = $1 AND user_id = $2', [shopId, id]);
  await note(db, shopId, req.staff.userId, 'staff.removed', { user_id: id, name, role });
});

// ---------- devices ----------
// Makes the browser that asks a device of the shop, where people sign in with a PIN.
export async function bindDevice(req, res) {
  const name = text(req.body?.name, 60);
  if (!name) throw httpError(400, 'กรุณาตั้งชื่อเครื่อง');
  const secret = newSecret();
  await changePeople(req, async (db, shopId) => {
    // Bound again: the old one would stay in the list for ever.
    const { rows: [old] } = await db.query('SELECT id FROM devices WHERE shop_id = $1 AND token_hash = $2', [shopId, hashOf(cookieOf(req, DEVICE))]);
    if (old) await freeDevice(db, req, old.id);
    const { rows: [device] } = await db.query('INSERT INTO devices (shop_id, name, token_hash, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
      [shopId, name, hashOf(secret), req.staff.userId]);
    // From now on whoever does this here is signed out at the end of the day too.
    await db.query(`UPDATE sessions SET shop_id = $4, device_id = $2, expires_at = now() + $3 * INTERVAL '1 hour' WHERE id = $1`,
      [hashOf(cookieOf(req, SESSION)), device.id, hoursOf(device.id), shopId]);
    await note(db, shopId, req.staff.userId, 'device.bound', { device_id: device.id, name });
  });
  setCookie(res, DEVICE, secret);
}

// Everybody who signed in on it is signed out, except who is asking.
async function freeDevice(db, req, deviceId) {
  const { shopId } = req.staff;
  await db.query('UPDATE sessions SET device_id = NULL WHERE shop_id = $1 AND device_id = $2 AND id = $3', [shopId, deviceId, hashOf(cookieOf(req, SESSION))]);
  return (await db.query('DELETE FROM devices WHERE shop_id = $1 AND id = $2 RETURNING id, name', [shopId, deviceId])).rows[0];
}

export const removeDevice = (req) => changePeople(req, async (db, shopId) => {
  const device = await freeDevice(db, req, Number(req.params.id));
  if (!device) throw httpError(404, 'ไม่พบเครื่องนี้');
  await note(db, shopId, req.staff.userId, 'device.removed', { device_id: device.id, name: device.name });
});

// ---------- the shared PIN ----------
export const closeSharedPin = (req) => changePeople(req, async (db, shopId) => {
  await db.query('UPDATE shops SET shared_pin_closed_at = COALESCE(shared_pin_closed_at, now()) WHERE id = $1', [shopId]);
  await db.query('DELETE FROM sessions WHERE shop_id = $1 AND user_id IS NULL', [shopId]);
  await note(db, shopId, req.staff.userId, 'shared_pin.closed');
});
