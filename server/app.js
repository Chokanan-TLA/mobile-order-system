import express from 'express';
import { query, tx } from './db.js';
import { newToken } from './token.js';
import { priceLine, httpError, ORDER_STATUSES } from './pricing.js';
import {
  checkout, clearTable, currentBill, kitchenOrders, newOrders, openCalls, orderById, salesReport, tableCalls, tablesOverview, visitOrders,
} from './billing.js';
import { billById, searchBills, voidBill } from './bills.js';
import { deleteUnusedImages, imageById, saveImage } from './images.js';
import { isWhole, itemErrors } from '../shared/menuItem.js';
import { parseMoney, sumMoney } from '../shared/money.js';
import { promptpayPayload, promptpayIdError, parseThaiQr, withAmount, sanitizeId } from '../shared/promptpay.js';

const app = express();
const db = { query };
// Only the settings (the shop's QR) and menu items can carry a picture.
const jsonSmall = express.json({ limit: '200kb' });
const jsonLarge = express.json({ limit: '3mb' });
const WITH_PICTURE = /^\/api\/admin\/(settings|items)\b/;
app.use((req, res, next) => (WITH_PICTURE.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));

const api = express.Router();

// ---------- staff auth (simple shared PIN for the MVP) ----------
function requireStaff(req, _res, next) {
  const pin = process.env.ADMIN_PIN || '1234';
  if (req.get('x-admin-pin') !== pin) throw httpError(401, 'PIN ไม่ถูกต้อง');
  next();
}

async function tableByToken(token, conn = db, lock = '') {
  const { rows } = await conn.query(`SELECT * FROM tables WHERE token = $1 ${lock}`, [token]);
  const t = rows[0];
  if (!t || !t.active) throw httpError(404, 'ไม่พบโต๊ะนี้ หรือโต๊ะปิดใช้งาน');
  return t;
}

const id = (req) => Number(req.params.id);

// The display order sent by the form, or null when it was left out or blank:
// the caller then keeps the current order instead of overwriting it with 0.
function sortOrder(body) {
  const v = body?.sort_order;
  if (v === undefined || v === null || String(v).trim() === '') return null;
  if (!isWhole(v)) throw httpError(400, 'ลำดับการแสดงต้องเป็นจำนวนเต็ม');
  return Number(v);
}

// ---------- shop settings & PromptPay ----------
const PAYMENT_DEFAULTS = { enabled: false, mode: 'image', promptpay_id: '', account_name: '', qr_payload: '', has_image: false };

const versionOf = (row) => new Date(row.updated_at).getTime();

async function loadSettings() {
  // The logo itself stays in the database: only whether there is one, and since when.
  const { rows } = await query(
    `SELECT key, updated_at, CASE WHEN key <> 'shop_logo' THEN value END AS value
     FROM settings WHERE key IN ('shop', 'shop_logo', 'payment')`,
  );
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  return {
    shop_name: by.shop?.value?.name ?? '',
    logo_url: by.shop_logo ? `/api/shop/logo?v=${versionOf(by.shop_logo)}` : null,
    payment: { ...PAYMENT_DEFAULTS, ...by.payment?.value },
    version: by.payment ? versionOf(by.payment) : 0,
  };
}

const saveSetting = (key, value) =>
  query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (shop_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );

const qrImageUrl = (s) => (s.payment.has_image ? `/api/payment/qr-image?v=${s.version}` : null);

// Sends a picture that is kept in the settings. Its address changes with the
// picture (?v=), so browsers may keep it for good.
const settingPicture = (key) => async (req, res) => {
  const { rows } = await query('SELECT value FROM settings WHERE key = $1', [key]);
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/.exec(rows[0]?.value?.data_url ?? '');
  if (!m) throw httpError(404, 'ไม่พบรูปนี้');
  res.set({ 'Cache-Control': req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.type(m[1]).send(Buffer.from(m[2], 'base64'));
};

// How the customer can pay this bill, or null when PromptPay is not set up.
function paymentFor(total, s) {
  const p = s.payment;
  if (!p.enabled || !(total > 0)) return null;
  const base = { amount: total, account_name: p.account_name };
  if (p.mode === 'id' && p.promptpay_id) return { ...base, type: 'qr', payload: promptpayPayload(p.promptpay_id, total) };
  if (p.mode === 'image' && p.qr_payload) return { ...base, type: 'qr', payload: withAmount(p.qr_payload, total) };
  if (p.mode === 'image' && p.has_image) return { ...base, type: 'image', image_url: qrImageUrl(s) };
  return null;
}

async function billWithPayment({ order_ids, ...bill }) {
  const s = await loadSettings();
  return { ...bill, shop_name: s.shop_name, payment: paymentFor(bill.total, s) };
}

// For what the pages ask for every few seconds. The browser keeps the last
// answer and only asks whether it is still right; Express then says 304 (not
// changed) and sends nothing.
const live = (_req, res, next) => {
  res.set('Cache-Control', 'private, no-cache');
  next();
};

// ---------- public (customer) ----------
api.get('/health', async (_req, res) => {
  await query('SELECT 1');
  res.json({ ok: true });
});

api.get('/menu', live, async (_req, res) => {
  const [categories, items, { shop_name: name, logo_url }] = await Promise.all([
    query('SELECT id, name, sort_order FROM categories ORDER BY sort_order, id'),
    query(`
      SELECT i.id, i.category_id, i.name, i.description, i.price, i.image_url, i.available, i.options, i.sort_order
      FROM menu_items i LEFT JOIN categories c ON c.id = i.category_id
      ORDER BY c.sort_order NULLS LAST, c.id, i.sort_order, i.id`),
    loadSettings(),
  ]);
  res.json({ shop: { name, logo_url }, categories: categories.rows, items: items.rows });
});

api.get('/shop/logo', settingPicture('shop_logo'));

// Pictures never change (a new picture gets a new address), so browsers and
// Vercel's cache may keep them for good.
api.get('/images/:id', async (req, res) => {
  const { mime, data } = await imageById(db, req.params.id);
  res.set({ 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.type(mime).send(data);
});

async function customerBill(table) {
  const { table_id, opened_at, unserved, unserved_total, ...bill } = await currentBill(db, table);
  return billWithPayment(bill);
}

// Everything about a table that its customers see change, in one request: what
// they ordered since the table was last paid or cleared, their calls, and
// while they look at it (?bill=1) the bill.
api.get('/tables/:token/live', live, async (req, res) => {
  const t = await tableByToken(req.params.token);
  const [orders, requests, bill] = await Promise.all([
    visitOrders(db, t.id), tableCalls(db, t.id), req.query.bill ? customerBill(t) : null,
  ]);
  res.json({ table: { id: t.id, name: t.name }, orders, requests, bill });
});

// The same in parts, for pages that were opened before /live existed.
api.get('/tables/:token', async (req, res) => {
  const t = await tableByToken(req.params.token);
  res.json({ id: t.id, name: t.name });
});
api.get('/tables/:token/orders', async (req, res) => {
  const t = await tableByToken(req.params.token);
  res.json(await visitOrders(db, t.id));
});
api.get('/tables/:token/bill', async (req, res) => {
  res.json(await customerBill(await tableByToken(req.params.token)));
});

// The shop's uploaded PromptPay QR picture (shown on bills when it cannot be
// turned into a QR with the amount).
api.get('/payment/qr-image', settingPicture('payment_qr_image'));

api.post('/orders', async (req, res) => {
  const { tableToken, items, note } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'ตะกร้าว่าง');
  if (items.length > 50) throw httpError(400, 'รายการมากเกินไป');

  const order = await tx(async (conn) => {
    // Wait for a payment or a clear of this table that is being saved right
    // now, so the order lands on the right bill.
    const t = await tableByToken(String(tableToken ?? ''), conn, 'FOR SHARE');
    const ids = [...new Set(items.map((l) => Number(l.menuItemId)))];
    const { rows: menu } = await conn.query('SELECT * FROM menu_items WHERE id = ANY($1::int[])', [ids]);
    const byId = new Map(menu.map((m) => [m.id, m]));
    const lines = items.map((l) => {
      const m = byId.get(Number(l.menuItemId));
      if (!m) throw httpError(400, 'ไม่พบเมนูที่เลือก');
      return priceLine(m, l);
    });
    const total = sumMoney(lines.map((l) => l.line_total));

    const { rows: [{ id: orderId }] } = await conn.query(
      `INSERT INTO orders (table_id, note, total, created_at, updated_at)
       VALUES ($1,$2,$3,clock_timestamp(),clock_timestamp()) RETURNING id`,
      [t.id, String(note ?? '').slice(0, 300), total],
    );
    for (const l of lines) {
      await conn.query(
        `INSERT INTO order_items (order_id, menu_item_id, name, unit_price, qty, options, note, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [orderId, l.menu_item_id, l.name, l.unit_price, l.qty, JSON.stringify(l.options), l.note, l.line_total],
      );
    }
    return orderById(conn, orderId);
  });
  res.status(201).json(order);
});

// Call a waiter or ask for the bill. A second tap while one is still open
// returns the existing request instead of creating duplicates.
const REQUEST_TYPES = ['waiter', 'bill'];

api.get('/tables/:token/requests', async (req, res) => {
  const t = await tableByToken(req.params.token);
  res.json(await tableCalls(db, t.id));
});

api.post('/tables/:token/requests', async (req, res) => {
  const t = await tableByToken(req.params.token);
  const type = String(req.body?.type ?? '');
  if (!REQUEST_TYPES.includes(type)) throw httpError(400, 'ประเภทคำขอไม่ถูกต้อง');
  const open = await query(
    `SELECT id, type, status, created_at FROM service_requests WHERE table_id = $1 AND type = $2 AND status = 'open'`,
    [t.id, type],
  );
  if (open.rows[0]) return res.json(open.rows[0]);
  const { rows } = await query(
    'INSERT INTO service_requests (table_id, type) VALUES ($1,$2) RETURNING id, type, status, created_at',
    [t.id, type],
  );
  res.status(201).json(rows[0]);
});

// ---------- staff: kitchen ----------
api.get('/staff/requests', requireStaff, async (_req, res) => {
  res.json(await openCalls(db));
});

api.patch('/staff/requests/:id', requireStaff, async (req, res) => {
  const { rows } = await query(
    `UPDATE service_requests SET status = 'done', handled_at = now() WHERE id = $1 RETURNING id, type, status`,
    [id(req)],
  );
  if (!rows[0]) throw httpError(404, 'ไม่พบคำขอ');
  res.json(rows[0]);
});

// The back office has seen these new orders; the kitchen shows that too.
api.post('/staff/orders/ack', requireStaff, async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
  await query('UPDATE orders SET acked_at = now() WHERE id = ANY($1::int[]) AND acked_at IS NULL', [ids]);
  res.json({ ok: true });
});

api.post('/staff/login', requireStaff, (_req, res) => res.json({ ok: true }));

api.get('/kitchen/orders', requireStaff, async (_req, res) => {
  res.json(await kitchenOrders(db));
});

// Everything the kitchen screen shows, in one request.
api.get('/kitchen/live', requireStaff, live, async (_req, res) => {
  const [orders, requests] = await Promise.all([kitchenOrders(db), openCalls(db)]);
  res.json({ orders, requests });
});

api.patch('/orders/:id/status', requireStaff, async (req, res) => {
  const status = String(req.body?.status ?? '');
  if (!ORDER_STATUSES.includes(status)) throw httpError(400, 'สถานะไม่ถูกต้อง');
  // A cancelled order stays cancelled: a kitchen screen that has not refreshed
  // yet must not bring back an order whose table was cleared.
  const { rows } = await query(
    `UPDATE orders SET status = $1, updated_at = now() WHERE id = $2 AND status <> 'cancelled' RETURNING id`, [status, id(req)]);
  const order = await orderById(db, id(req));
  if (!rows.length) throw httpError(409, `ออเดอร์ #${order.order_no} ถูกยกเลิกไปแล้ว`);
  res.json(order);
});

// ---------- staff: admin ----------
const admin = express.Router();
admin.use(requireStaff);

// The state of the tables and what still needs somebody's attention. Every page
// of the back office asks for this every few seconds.
admin.get('/live', live, async (_req, res) => {
  const [tables, requests, orders] = await Promise.all([tablesOverview(db), openCalls(db), newOrders(db)]);
  res.json({ tables, requests, orders });
});

admin.get('/categories', async (_req, res) => {
  res.json((await query('SELECT * FROM categories ORDER BY sort_order, id')).rows);
});
// Two categories with one name cannot be told apart in the menu. The table is
// locked, so that two requests at the same moment cannot both add the name.
async function newCategoryName(conn, body, current) {
  const name = trimmed(body?.name ?? current?.name).replace(/\s+/g, ' ');
  if (!name) throw httpError(400, 'ใส่ชื่อหมวดหมู่');
  if (name === current?.name) return name;
  await conn.query('LOCK TABLE categories IN SHARE ROW EXCLUSIVE MODE');
  const { rows } = await conn.query('SELECT name FROM categories WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2', [name, current?.id ?? null]);
  if (rows[0]) throw httpError(409, `มีหมวดหมู่ "${rows[0].name}" อยู่แล้ว`);
  return name;
}
admin.post('/categories', async (req, res) => {
  const category = await tx(async (conn) => {
    const name = await newCategoryName(conn, req.body);
    const { rows } = await conn.query(
      `INSERT INTO categories (name, sort_order)
       VALUES ($1, COALESCE($2, (SELECT MAX(sort_order) + 1 FROM categories), 1)) RETURNING *`,
      [name, sortOrder(req.body)],
    );
    return rows[0];
  });
  res.status(201).json(category);
});
admin.put('/categories/:id', async (req, res) => {
  const category = await tx(async (conn) => {
    const current = (await conn.query('SELECT * FROM categories WHERE id=$1', [id(req)])).rows[0];
    if (!current) throw httpError(404, 'ไม่พบหมวดหมู่');
    const name = await newCategoryName(conn, req.body, current);
    const { rows } = await conn.query('UPDATE categories SET name=$1, sort_order=COALESCE($2, sort_order) WHERE id=$3 RETURNING *', [
      name, sortOrder(req.body), current.id,
    ]);
    return rows[0];
  });
  res.json(category);
});
admin.delete('/categories/:id', async (req, res) => {
  await query('DELETE FROM categories WHERE id=$1', [id(req)]);
  res.json({ ok: true });
});

const trimmed = (text) => String(text ?? '').trim();

function cleanItem(body = {}) {
  const item = {
    ...body,
    options: (Array.isArray(body.options) ? body.options : []).map((g) => ({
      name: trimmed(g?.name),
      required: !!g?.required,
      max: g?.max ?? 1,
      choices: (Array.isArray(g?.choices) ? g.choices : []).map((c) => ({ name: trimmed(c?.name), price: c?.price })),
    })),
  };
  const [problem] = Object.values(itemErrors(item));
  if (problem) throw httpError(400, problem);
  return {
    category_id: body.category_id ? Number(body.category_id) : null,
    name: trimmed(body.name),
    description: String(body.description ?? ''),
    price: parseMoney(body.price),
    image_url: trimmed(body.image_url),
    available: body.available !== false,
    options: JSON.stringify(item.options.map((g) => ({
      ...g,
      max: Number(g.max),
      choices: g.choices.map((c) => ({ ...c, price: parseMoney(c.price) || 0 })),
    }))),
    sort_order: sortOrder(body),
  };
}

// Runs `sql` with the item's fields as $1 to $8. A newly uploaded picture
// (body.image_data, a data: URL) is saved with it and replaces image_url.
const saveItem = (body, sql, ...more) =>
  tx(async (conn) => {
    const i = cleanItem(body);
    if (body.image_data) i.image_url = await saveImage(conn, body.image_data);
    const { rows } = await conn.query(sql, [
      i.category_id, i.name, i.description, i.price, i.image_url, i.available, i.options, i.sort_order, ...more,
    ]);
    if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
    await deleteUnusedImages(conn);
    return rows[0];
  });

admin.post('/items', async (req, res) => {
  const item = await saveItem(
    req.body,
    `INSERT INTO menu_items (category_id, name, description, price, image_url, available, options, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,
       COALESCE($8, (SELECT MAX(sort_order) + 1 FROM menu_items WHERE category_id IS NOT DISTINCT FROM $1), 1)) RETURNING *`,
  );
  res.status(201).json(item);
});
admin.put('/items/:id', async (req, res) => {
  res.json(await saveItem(
    req.body,
    `UPDATE menu_items SET category_id=$1, name=$2, description=$3, price=$4, image_url=$5, available=$6, options=$7,
       sort_order=COALESCE($8, sort_order)
     WHERE id=$9 RETURNING *`,
    id(req),
  ));
});
// The items of one category in their new order, after dragging one.
admin.put('/menu-order', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
  if (!ids.length || !ids.every(Number.isInteger)) throw httpError(400, 'ลำดับเมนูไม่ถูกต้อง');
  await query(
    'UPDATE menu_items m SET sort_order = x.position FROM unnest($1::int[]) WITH ORDINALITY AS x(id, position) WHERE m.id = x.id',
    [ids],
  );
  res.json({ ok: true });
});
admin.patch('/items/:id/available', async (req, res) => {
  const { rows } = await query('UPDATE menu_items SET available=$1 WHERE id=$2 RETURNING *', [!!req.body?.available, id(req)]);
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  res.json(rows[0]);
});
admin.delete('/items/:id', async (req, res) => {
  await query('DELETE FROM menu_items WHERE id=$1', [id(req)]);
  await deleteUnusedImages(db);
  res.json({ ok: true });
});

admin.get('/tables', async (_req, res) => {
  res.json(await tablesOverview(db));
});
admin.post('/tables', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อโต๊ะ');
  const { rows } = await query('INSERT INTO tables (name, token) VALUES ($1,$2) RETURNING *', [name, newToken()]);
  res.status(201).json(rows[0]);
});
admin.put('/tables/:id', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อโต๊ะ');
  const { rows } = await query('UPDATE tables SET name=$1, active=$2 WHERE id=$3 RETURNING *', [
    name, req.body?.active !== false, id(req),
  ]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  res.json(rows[0]);
});
admin.post('/tables/:id/clear', async (req, res) => {
  res.json(await tx((conn) => clearTable(conn, id(req), { seenTotal: req.body?.total })));
});

async function tableById(tableId) {
  const { rows } = await query('SELECT * FROM tables WHERE id = $1', [tableId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  return rows[0];
}

// Staff saw the call at the table. Only used by back office pages that were
// opened before alerts moved to /admin/live.
admin.post('/tables/:id/ack', async (req, res) => {
  const type = String(req.body?.type ?? '');
  if (!REQUEST_TYPES.includes(type)) throw httpError(400, 'ประเภทคำขอไม่ถูกต้อง');
  await query(
    `UPDATE service_requests SET status = 'done', handled_at = now() WHERE table_id = $1 AND type = $2 AND status = 'open'`,
    [id(req), type],
  );
  res.json({ ok: true });
});

admin.get('/tables/:id/bill', async (req, res) => {
  res.json(await billWithPayment(await currentBill(db, await tableById(id(req)))));
});

const PAYMENT_METHODS = ['cash', 'promptpay'];

admin.post('/tables/:id/checkout', async (req, res) => {
  const method = PAYMENT_METHODS.includes(req.body?.method) ? req.body.method : 'cash';
  const bill = await tx((conn) => checkout(conn, id(req), { method, seenTotal: req.body?.total, received: req.body?.cash_received }));
  const { shop_name } = await loadSettings();
  res.json({ ...bill, shop_name });
});

// ---------- staff: bill history ----------
const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value : '');

admin.get('/bills', async (req, res) => {
  const { q = '', from, to, offset } = req.query;
  const found = await searchBills(db, { search: String(q), from: day(from), to: day(to), offset: Math.max(0, Number(offset) || 0) });
  const { shop_name } = await loadSettings();
  res.json({ ...found, shop_name });
});
admin.get('/bills/:id', async (req, res) => {
  const { shop_name } = await loadSettings();
  res.json({ ...(await billById(db, id(req))), shop_name });
});
admin.post('/bills/:id/void', async (req, res) => {
  const { reason, cancel_orders: cancelOrders } = req.body ?? {};
  const bill = await tx((conn) => voidBill(conn, id(req), { reason, cancelOrders: !!cancelOrders }));
  const { shop_name } = await loadSettings();
  res.json({ ...bill, shop_name });
});

// ---------- staff: sales reports ----------
admin.get('/reports/sales', async (req, res) => {
  const group = ['day', 'month', 'year'].includes(req.query.group) ? req.query.group : 'day';
  const year = Number(req.query.year) || new Date().getFullYear();
  const month = Math.min(12, Math.max(1, Number(req.query.month) || 1));
  res.json(await salesReport(db, { group, year, month }));
});

// Invalidate the old QR code, e.g. if a photo of it was shared.
admin.post('/tables/:id/regenerate', async (req, res) => {
  const { rows } = await query('UPDATE tables SET token=$1 WHERE id=$2 RETURNING *', [newToken(), id(req)]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  res.json(rows[0]);
});
admin.delete('/tables/:id', async (req, res) => {
  // Orders belong to their table; deleting it would also delete past sales.
  const used = await query('SELECT 1 FROM orders WHERE table_id = $1 LIMIT 1', [id(req)]);
  if (used.rows.length) throw httpError(409, 'โต๊ะนี้มีประวัติออเดอร์ ลบไม่ได้เพื่อไม่ให้ยอดขายหาย กด "ปิดโต๊ะ" แทน');
  await query('DELETE FROM tables WHERE id=$1', [id(req)]);
  res.json({ ok: true });
});

// ---------- staff: shop settings ----------
async function settingsResponse() {
  const s = await loadSettings();
  return { shop_name: s.shop_name, logo_url: s.logo_url, payment: { ...s.payment, image_url: qrImageUrl(s) } };
}

// A picture in the settings: a data: URL to replace it, null to remove it, or
// left out to keep the current one.
function checkPicture(picture, maxLength) {
  if (picture === undefined || picture === null) return;
  if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(picture)) throw httpError(400, 'ไฟล์รูปไม่ถูกต้อง');
  if (picture.length > maxLength) throw httpError(400, 'รูปใหญ่เกินไป');
}
async function savePicture(key, picture) {
  if (picture === null) await query('DELETE FROM settings WHERE key = $1', [key]);
  else if (picture !== undefined) await saveSetting(key, { data_url: picture });
}

admin.get('/settings', async (_req, res) => {
  res.json(await settingsResponse());
});

admin.put('/settings', async (req, res) => {
  const body = req.body ?? {};
  const p = body.payment ?? {};
  const current = await loadSettings();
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

  await savePicture('payment_qr_image', p.qr_image);
  await savePicture('shop_logo', body.logo);
  await saveSetting('shop', { name: String(body.shop_name ?? '').trim().slice(0, 80) });
  await saveSetting('payment', payment);
  res.json(await settingsResponse());
});

api.use('/admin', admin);
api.use(() => {
  throw httpError(404, 'Not found');
});

app.use('/api', api);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'เกิดข้อผิดพลาดในระบบ' : err.message });
});

export default app;
