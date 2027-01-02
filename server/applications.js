// People who ask for a shop (/apply), and what a platform admin does with that.
// This is personal data of people without an account. Only platform admins read
// it, and whoever sent it, with the secret they got when they did. The role that
// inShop() works with has no rights on the table.
import { newLink, note, text } from './accounts.js';
import { query, transaction } from './db.js';
import { openShopWith, orTaken } from './platform.js';
import { httpError } from './pricing.js';
import { hashOf, newSecret } from './secrets.js';
import { addressOf, countTry } from './tries.js';
import { applicationErrors, LONGEST, pageUrlOf, phoneOf } from '../shared/application.js';

const MOST_WAITING = 300; // more than anybody reads: that is a program sending them
const PASSWORD_DAYS = 30; // how long after the approval the applicant can choose a password
const LINK_HOURS = 1;

// ---------- for who asks ----------
// Whether somebody with this email address or phone number asked before is for the
// admin to see, and not said here: it would tell strangers who did.
export async function apply(req, res) {
  const form = req.body ?? {};
  // A field that people do not see. Programs fill in everything.
  if (text(form.fax, 10)) throw httpError(400, 'ส่งใบสมัครไม่สำเร็จ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง');
  const [problem] = Object.values(applicationErrors(form));
  if (problem) throw httpError(400, problem);
  // Many phones can share one address of a mobile network.
  await countTry({ [`apply:${addressOf(req)}`]: 10 }, (minutes) => `ส่งใบสมัครถี่เกินไป รออีก ${minutes} นาทีแล้วลองใหม่`);
  const { rows: [{ waiting }] } = await query(`SELECT COUNT(*)::int AS waiting FROM shop_applications WHERE status = 'pending'`);
  if (waiting >= MOST_WAITING) throw httpError(429, 'ตอนนี้มีใบสมัครรอตรวจจำนวนมาก กรุณาลองใหม่ในวันถัดไป');

  const a = Object.fromEntries(Object.entries(LONGEST).map(([field, longest]) => [field, text(form[field], longest)]));
  const token = newSecret();
  await query(
    `INSERT INTO shop_applications (token_hash, shop_name, kind, province, name, phone, email, line_id, table_count, page_url, message, consent_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())`,
    [hashOf(token), a.shop_name, a.kind, a.province, a.name, phoneOf(a.phone), a.email.toLowerCase(), a.line_id, a.table_count, pageUrlOf(a.page_url), a.message]);
  res.status(201);
  return { token };
}

// The applicant may choose a password here, without waiting for a link, when the
// account was made for this application and nobody has chosen one yet. An account
// that was there before is not theirs just because they typed its email address.
const MAY_CHOOSE = `a.status = 'approved' AND a.new_account AND a.decided_at > now() - INTERVAL '${PASSWORD_DAYS} days'
  AND u.password_hash IS NULL AND NOT u.is_platform_admin
  AND EXISTS (SELECT 1 FROM shop_members m WHERE m.shop_id = a.opened_shop_id AND m.user_id = a.user_id AND m.role = 'owner')
  AND NOT EXISTS (SELECT 1 FROM shop_members m WHERE m.user_id = a.user_id AND m.shop_id <> a.opened_shop_id)`;

const GONE = 'ไม่พบใบสมัครนี้ อาจถูกลบไปแล้ว';
export async function myApplication(req) {
  const { rows: [mine] } = await query(
    `SELECT a.status, a.shop_name, a.reason, a.created_at, a.decided_at, shops.slug,
       COALESCE(${MAY_CHOOSE}, FALSE) AS choose_password, a.status = 'approved' AND u.password_hash IS NULL AS no_password
     FROM shop_applications a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN shops ON shops.id = a.opened_shop_id
     WHERE a.token_hash = $1`, [hashOf(req.body?.token)]);
  if (!mine) throw httpError(404, GONE);
  return mine;
}

export const myPasswordLink = (req) => transaction(async (db) => {
  const { rows: [a] } = await db.query(
    `SELECT a.opened_shop_id, a.user_id FROM shop_applications a JOIN users u ON u.id = a.user_id
     WHERE a.token_hash = $1 AND ${MAY_CHOOSE} FOR UPDATE`, [hashOf(req.body?.token)]);
  if (!a) throw httpError(409, 'ตั้งรหัสผ่านจากหน้านี้ไม่ได้แล้ว ถ้ายังเข้าระบบไม่ได้ ให้ขอลิงก์ใหม่จากผู้ดูแลระบบ');
  return { link: await newLink(db, a.opened_shop_id, a.user_id, LINK_HOURS) };
});

// Takes the application back, and everything in it.
export async function withdraw(req) {
  const { rows } = await query(`DELETE FROM shop_applications WHERE token_hash = $1 AND status <> 'approved' RETURNING id`, [hashOf(req.body?.token)]);
  if (!rows.length) throw httpError(409, 'ยกเลิกใบสมัครนี้ไม่ได้ เพราะอนุมัติหรือลบไปแล้ว');
}

// ---------- for the platform admin ----------
// twins: how many others came from the same email address or phone number.
// has_account: approving gives the shop to the account that is there already.
export async function listApplications() {
  const { rows } = await query(
    `SELECT a.id, a.status, a.shop_name, a.kind, a.province, a.name, a.phone, a.email, a.line_id, a.table_count, a.page_url, a.message,
       a.reason, a.created_at, a.decided_at, by.name AS decided_by, shops.slug,
       (SELECT COUNT(*)::int FROM shop_applications o WHERE o.id <> a.id AND (o.email = a.email OR o.phone = a.phone)) AS twins,
       EXISTS (SELECT 1 FROM users u JOIN shop_members m ON m.user_id = u.id WHERE lower(u.email) = a.email) AS has_account
     FROM shop_applications a LEFT JOIN users by ON by.id = a.decided_by LEFT JOIN shops ON shops.id = a.opened_shop_id
     ORDER BY a.status <> 'pending', CASE WHEN a.status = 'pending' THEN a.created_at END, a.decided_at DESC, a.id LIMIT 500`);
  return rows;
}

// Runs change(db, application) while nobody else decides about it. It must be in
// one of these states. What is written down has no personal data: that stays
// for good, and an application does not.
const decide = (req, states, action, change) => transaction(async (db) => {
  const id = Number(req.params.id);
  const { rows: [a] } = await db.query('SELECT id, status FROM shop_applications WHERE id = $1 FOR UPDATE',
    [Number.isSafeInteger(id) && Math.abs(id) < 2 ** 31 ? id : 0]);
  if (!a) throw httpError(404, GONE);
  if (!states.includes(a.status)) throw httpError(409, 'ใบสมัครนี้มีคนตัดสินไปแล้ว โหลดหน้าใหม่เพื่อดูผลล่าสุด');
  const { shopId = null, ...answer } = (await change(db, a)) ?? {};
  await note(db, shopId, req.staff.userId, action, { application_id: a.id });
  return { ok: true, ...answer };
});

// The admin sees the form of a new shop, filled in, and can correct it.
export const approve = (req) => decide(req, ['pending'], 'platform.application_approved', async (db, a) => {
  const { owner, ...opened } = await openShopWith(db, req);
  await db.query(
    `UPDATE shop_applications SET status = 'approved', reason = '', decided_at = now(), decided_by = $2, opened_shop_id = $3, user_id = $4, new_account = $5 WHERE id = $1`,
    [a.id, req.staff.userId, opened.id, owner.id, owner.isNew]);
  return { ...opened, shopId: opened.id };
}).catch(orTaken);

export const reject = (req) => decide(req, ['pending'], 'platform.application_rejected', async (db, a) => {
  await db.query(`UPDATE shop_applications SET status = 'rejected', reason = $2, decided_at = now(), decided_by = $3 WHERE id = $1`,
    [a.id, text(req.body?.reason, 300), req.staff.userId]);
});

export const reopen = (req) => decide(req, ['rejected'], 'platform.application_reopened', async (db, a) => {
  await db.query(`UPDATE shop_applications SET status = 'pending', reason = '', decided_at = NULL, decided_by = NULL WHERE id = $1`, [a.id]);
});

// Everything in it, for good. A shop that was opened with it stays.
export const remove = (req) => decide(req, ['approved', 'rejected'], 'platform.application_deleted', async (db, a) => {
  await db.query('DELETE FROM shop_applications WHERE id = $1', [a.id]);
});
