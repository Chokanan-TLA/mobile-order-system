// The settings of a shop: its name, logo and how customers can pay with PromptPay.
// Every function takes `db`, the database as one shop sees it (inShop in db.js).
import { httpError } from './pricing.js';
import { promptpayPayload, promptpayIdError, parseThaiQr, withAmount, sanitizeId } from '../shared/promptpay.js';

const PAYMENT_DEFAULTS = { enabled: false, mode: 'image', promptpay_id: '', account_name: '', qr_payload: '', has_image: false };

const versionOf = (row) => new Date(row.updated_at).getTime();
// The addresses say which shop, because an <img> cannot send who is asking.
const pictureUrl = (db, name, version) => `/api/shops/${db.shopId}/${name}?v=${version}`;

export async function loadSettings(db) {
  // The logo itself stays in the database: only whether there is one, and since when.
  const { rows } = await db.query(
    `SELECT key, updated_at, CASE WHEN key <> 'shop_logo' THEN value END AS value
     FROM settings WHERE shop_id = $1 AND key IN ('shop', 'shop_logo', 'payment')`,
    [db.shopId],
  );
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  const payment = { ...PAYMENT_DEFAULTS, ...by.payment?.value };
  return {
    shop_name: by.shop?.value?.name ?? '',
    logo_url: by.shop_logo ? pictureUrl(db, 'logo', versionOf(by.shop_logo)) : null,
    payment: { ...payment, image_url: payment.has_image ? pictureUrl(db, 'qr-image', versionOf(by.payment)) : null },
  };
}

// A picture that is kept in the settings: 'shop_logo' or 'payment_qr_image'.
export async function settingPicture(db, key) {
  const { rows } = await db.query('SELECT value FROM settings WHERE shop_id = $1 AND key = $2', [db.shopId, key]);
  const [, mime, base64] = /^data:(image\/[a-z+.-]+);base64,(.+)$/.exec(rows[0]?.value?.data_url ?? '') ?? [];
  if (!mime) throw httpError(404, 'ไม่พบรูปนี้');
  return { mime, data: Buffer.from(base64, 'base64') };
}

// How the customer can pay this bill, or null when PromptPay is not set up.
function paymentFor(total, p) {
  if (!p.enabled || !(total > 0)) return null;
  const base = { amount: total, account_name: p.account_name };
  if (p.mode === 'id' && p.promptpay_id) return { ...base, type: 'qr', payload: promptpayPayload(p.promptpay_id, total) };
  if (p.mode === 'image' && p.qr_payload) return { ...base, type: 'qr', payload: withAmount(p.qr_payload, total) };
  if (p.mode === 'image' && p.has_image) return { ...base, type: 'image', image_url: p.image_url };
  return null;
}

export async function billWithPayment(db, { order_ids, ...bill }) {
  const { shop_name, payment } = await loadSettings(db);
  return { ...bill, shop_name, payment: paymentFor(bill.total, payment) };
}

// A picture in the settings: a data: URL to replace it, null to remove it, or
// left out to keep the current one.
function checkPicture(picture, maxLength) {
  if (picture === undefined || picture === null) return;
  if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(picture)) throw httpError(400, 'ไฟล์รูปไม่ถูกต้อง');
  if (picture.length > maxLength) throw httpError(400, 'รูปใหญ่เกินไป');
}

const saveSetting = (db, key, value) =>
  db.query(
    `INSERT INTO settings (shop_id, key, value, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (shop_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [db.shopId, key, JSON.stringify(value)],
  );

async function savePicture(db, key, picture) {
  if (picture === null) await db.query('DELETE FROM settings WHERE shop_id = $1 AND key = $2', [db.shopId, key]);
  else if (picture !== undefined) await saveSetting(db, key, { data_url: picture });
}

export async function saveSettings(db, body = {}) {
  const p = body.payment ?? {};
  const current = await loadSettings(db);
  const payment = {
    enabled: !!p.enabled,
    mode: p.mode === 'id' ? 'id' : 'image',
    promptpay_id: sanitizeId(p.promptpay_id),
    account_name: String(p.account_name ?? '').trim().slice(0, 80),
    qr_payload: String(p.qr_payload ?? '').trim(),
    has_image: p.qr_image === undefined ? current.payment.has_image : p.qr_image !== null,
  };
  checkPicture(p.qr_image, 2_000_000);
  checkPicture(body.logo, 700_000);
  if (payment.promptpay_id && promptpayIdError(payment.promptpay_id)) throw httpError(400, promptpayIdError(payment.promptpay_id));
  if (payment.qr_payload && !parseThaiQr(payment.qr_payload)) throw httpError(400, 'ข้อมูลใน QR นี้ไม่ใช่ QR พร้อมเพย์ / Thai QR Payment');

  if (payment.enabled && payment.mode === 'id' && !payment.promptpay_id) throw httpError(400, 'กรุณาใส่เบอร์หรือเลขพร้อมเพย์');
  if (payment.enabled && payment.mode === 'image' && !payment.qr_payload && !payment.has_image) {
    throw httpError(400, 'กรุณาอัปโหลดรูป QR พร้อมเพย์ของร้าน');
  }

  await savePicture(db, 'payment_qr_image', p.qr_image);
  await savePicture(db, 'shop_logo', body.logo);
  await saveSetting(db, 'shop', { name: String(body.shop_name ?? '').trim().slice(0, 80) });
  await saveSetting(db, 'payment', payment);
  return loadSettings(db);
}
