// The platform: all shops together, for platform admins only (allowPlatform in
// staff.js). They open shops, suspend them, and can look at one without changing
// anything. All of that is written down in audit_logs, as 'platform.…'.
import { addPerson, codeIsSet, emailOf, lockShop, mayClaim, nameOf, newLink, note, setupCode, text } from './accounts.js';
import { cookieOf, SESSION } from './cookies.js';
import { query, transaction } from './db.js';
import { httpError } from './pricing.js';
import { addSampleMenu } from './sampleMenu.js';
import { FIRST_SHOP } from './schema.js';
import { hashOf, sameSecret } from './secrets.js';
import { whoIs } from './staff.js';
import { addressOf, countTry } from './tries.js';
import { slugError } from '../shared/slug.js';

const INVITE_HOURS = 7 * 24;
const VIEW_HOURS = 1; // then it has to be opened, and written down, again

// ---------- the first platform admin ----------
// Whoever can set OWNER_SETUP_CODE where the server runs also decides about the
// platform. It works once, and for an owner of the first shop (mayClaim).
const NOT_FOR_YOU = 'ระบบนี้มีแอดมินกลางแล้ว หรือบัญชีนี้ไม่ใช่เจ้าของร้านแรก';
export async function claim(req) {
  const who = await whoIs(req);
  if (!who) throw httpError(401, 'กรุณาเข้าสู่ระบบ');
  if (!who.userId || !(await mayClaim({ query }, who.userId))) throw httpError(403, NOT_FOR_YOU);
  if (!codeIsSet()) throw httpError(409, 'ยังไม่ได้ตั้งค่า OWNER_SETUP_CODE ที่เซิร์ฟเวอร์');
  const right = await countTry({ [`setup:${addressOf(req)}`]: 5 });
  if (!sameSecret(text(req.body?.code, 500), setupCode())) throw httpError(403, 'รหัสตั้งต้นไม่ถูกต้อง');
  await right();
  await transaction(async (db) => {
    await lockShop(db, FIRST_SHOP); // one at a time
    if (!(await mayClaim(db, who.userId))) throw httpError(403, NOT_FOR_YOU);
    await db.query('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [who.userId]);
    await db.query('DELETE FROM password_links WHERE user_id = $1', [who.userId]);
    await note(db, FIRST_SHOP, who.userId, 'platform.claimed');
  });
}

// ---------- the shops ----------
export async function overview(req) {
  const [{ rows: shops }, { rows: owners }, { rows: log }, { rows: [{ waiting }] }] = await Promise.all([
    query(`SELECT shops.id, shops.slug, shops.status, shops.created_at, shops.last_order_no AS orders, shops.last_bill_no AS bills,
             COALESCE(name.value->>'name', '') AS name, COALESCE(me.role IN ('owner', 'manager'), FALSE) AS mine
           FROM shops LEFT JOIN settings name ON name.shop_id = shops.id AND name.key = 'shop'
             LEFT JOIN shop_members me ON me.shop_id = shops.id AND me.user_id = $1
           ORDER BY shops.id`, [req.staff.userId]),
    query(`SELECT m.shop_id, u.id, u.name, u.email, u.password_hash IS NULL AS invited, u.is_platform_admin AS platform
           FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.role = 'owner' ORDER BY m.created_at, u.id`),
    query(`SELECT l.id, l.action, l.detail, l.created_at, u.name AS by, shops.slug FROM audit_logs l
             LEFT JOIN users u ON u.id = l.user_id LEFT JOIN shops ON shops.id = l.shop_id
           WHERE l.action LIKE 'platform.%' ORDER BY l.id DESC LIMIT 50`),
    query(`SELECT COUNT(*)::int AS waiting FROM shop_applications WHERE status = 'pending'`),
  ]);
  return {
    shops: shops.map((s) => ({ ...s, owners: owners.filter((o) => o.shop_id === s.id).map(({ shop_id, ...o }) => o) })),
    log,
    waiting, // applications without an answer (applications.js)
  };
}

// Runs change(db, shop) while nobody else changes this shop.
const changeShop = (req, change) => transaction(async (db) => {
  const id = Number(req.params.id);
  const { rows: [shop] } = await db.query('SELECT id, slug, status FROM shops WHERE id = $1 FOR UPDATE',
    [Number.isSafeInteger(id) && Math.abs(id) < 2 ** 31 ? id : 0]);
  if (!shop) throw httpError(404, 'ไม่พบร้านนี้');
  return change(db, shop);
});

function slugOf(body) {
  const slug = text(body?.slug, 100).toLowerCase();
  if (slugError(slug)) throw httpError(400, slugError(slug));
  return slug;
}
const TAKEN = '23505'; // what Postgres says when a name is in use
export const orTaken = (err) => { throw err.code === TAKEN && /slug/.test(err.constraint ?? err.message) ? httpError(409, 'ชื่อในที่อยู่เว็บนี้มีร้านอื่นใช้แล้ว') : err; };

// The owner of the new shop. Somebody who has a shop already keeps the password
// and gets this one as well; anybody else gets a link to choose one.
async function addOwner(db, shopId, { name, email }) {
  const { rows: [user] } = await db.query(
    `SELECT id, name, password_hash IS NOT NULL AS has_password FROM users
     WHERE lower(email) = $1 AND EXISTS (SELECT 1 FROM shop_members WHERE user_id = users.id) FOR UPDATE`, [email]);
  if (!user) {
    const id = await addPerson(db, { shopId, name, email, role: 'owner' });
    return { id, name, isNew: true, link: await newLink(db, shopId, id, INVITE_HOURS) };
  }
  await db.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'owner')`, [shopId, user.id]);
  await db.query('DELETE FROM password_links WHERE user_id = $1', [user.id]); // the other shop may still have one
  return { id: user.id, name: user.name, isNew: false, link: user.has_password ? null : await newLink(db, shopId, user.id, INVITE_HOURS) };
}

// Opens the shop that the form describes, inside the transaction of `db`.
export async function openShopWith(db, req) {
  const shopName = text(req.body?.shop_name, 80);
  if (!shopName) throw httpError(400, 'กรุณาใส่ชื่อร้าน');
  const slug = slugOf(req.body);
  const name = nameOf(req.body);
  const email = emailOf(req.body);
  const { rows: [shop] } = await db.query('INSERT INTO shops (slug, shared_pin_closed_at) VALUES ($1, now()) RETURNING id', [slug]);
  await db.query(`INSERT INTO settings (shop_id, key, value) VALUES ($1, 'shop', $2)`, [shop.id, JSON.stringify({ name: shopName })]);
  if (req.body?.sample_menu === true) await addSampleMenu(db, shop.id);
  const owner = await addOwner(db, shop.id, { name, email });
  await note(db, shop.id, req.staff.userId, 'platform.shop_opened', { slug, name: shopName, owner_id: owner.id });
  return { id: shop.id, slug, name: owner.name, link: owner.link, owner };
}
export const openShop = (req) => transaction(async (db) => {
  const { owner, ...opened } = await openShopWith(db, req);
  return opened;
}).catch(orTaken);

export async function renameShop(req) {
  const slug = slugOf(req.body);
  await changeShop(req, async (db, shop) => {
    if (slug === shop.slug) return;
    await db.query('UPDATE shops SET slug = $2 WHERE id = $1', [shop.id, slug]);
    await note(db, shop.id, req.staff.userId, 'platform.shop_renamed', { from: shop.slug, to: slug });
  }).catch(orTaken);
}

export async function setStatus(req) {
  const status = String(req.body?.status ?? '');
  if (!['active', 'suspended'].includes(status)) throw httpError(400, 'สถานะไม่ถูกต้อง');
  await changeShop(req, async (db, shop) => {
    if (status === shop.status) return;
    await db.query('UPDATE shops SET status = $2 WHERE id = $1', [shop.id, status]);
    await note(db, shop.id, req.staff.userId, status === 'active' ? 'platform.shop_activated' : 'platform.shop_suspended');
  });
}

// For an owner whose link is too old, or who forgot the password.
export const linkForOwner = (req) => changeShop(req, async (db, shop) => {
  const { rows: [owner] } = await db.query(
    `SELECT u.id, u.name, u.is_platform_admin FROM shop_members m JOIN users u ON u.id = m.user_id
     WHERE m.shop_id = $1 AND m.role = 'owner' AND u.id = $2`, [shop.id, Number(req.body?.user_id) || 0]);
  if (!owner) throw httpError(404, 'ไม่พบเจ้าของร้านคนนี้');
  if (owner.is_platform_admin) throw httpError(409, 'บัญชีแอดมินกลางเปลี่ยนรหัสผ่านได้ที่ หลังร้าน > พนักงาน');
  await note(db, shop.id, req.staff.userId, 'platform.owner_link_made', { user_id: owner.id });
  return { id: owner.id, name: owner.name, link: await newLink(db, shop.id, owner.id, INVITE_HOURS) };
});

// Opens the back office of a shop for looking (LOOKING in staff.js). Without this
// a platform admin sees nothing there, so no look goes unwritten.
export const viewShop = (req) => changeShop(req, async (db, shop) => {
  await db.query(`UPDATE sessions SET viewing_shop_id = $2, viewing_until = now() + $3 * INTERVAL '1 hour' WHERE id = $1`,
    [hashOf(cookieOf(req, SESSION)), shop.id, VIEW_HOURS]);
  await note(db, shop.id, req.staff.userId, 'platform.shop_viewed');
  return { slug: shop.slug };
});
