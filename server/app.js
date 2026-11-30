import express from 'express';
import { query } from './db.js';
import { newToken } from './schema.js';
import { priceLine, httpError, ORDER_STATUSES } from './pricing.js';
import { promptpayPayload, promptpayIdError, parseThaiQr, withAmount, sanitizeId } from '../shared/promptpay.js';

const app = express();
// Only the settings page sends large bodies (the shop's QR picture).
const jsonSmall = express.json({ limit: '200kb' });
const jsonLarge = express.json({ limit: '3mb' });
app.use((req, res, next) => (req.path === '/api/admin/settings' ? jsonLarge : jsonSmall)(req, res, next));

const api = express.Router();

// ---------- staff auth (simple shared PIN for the MVP) ----------
function requireStaff(req, _res, next) {
  const pin = process.env.ADMIN_PIN || '1234';
  if (req.get('x-admin-pin') !== pin) throw httpError(401, 'PIN ไม่ถูกต้อง');
  next();
}

const ORDER_WITH_ITEMS = `
  SELECT o.id, o.status, o.note, o.total, o.created_at, o.updated_at,
         t.id AS table_id, t.name AS table_name,
         COALESCE((SELECT json_agg(json_build_object(
             'id', oi.id, 'name', oi.name, 'qty', oi.qty, 'unit_price', oi.unit_price,
             'options', oi.options, 'note', oi.note, 'line_total', oi.line_total) ORDER BY oi.id)
           FROM order_items oi WHERE oi.order_id = o.id), '[]'::json) AS items
  FROM orders o JOIN tables t ON t.id = o.table_id`;

async function tableByToken(token) {
  const { rows } = await query('SELECT * FROM tables WHERE token = $1', [token]);
  const t = rows[0];
  if (!t || !t.active) throw httpError(404, 'ไม่พบโต๊ะนี้ หรือโต๊ะปิดใช้งาน');
  return t;
}

const id = (req) => Number(req.params.id);

// ---------- shop settings & PromptPay ----------
const PAYMENT_DEFAULTS = { enabled: false, mode: 'image', promptpay_id: '', account_name: '', qr_payload: '', has_image: false };

async function loadSettings() {
  const { rows } = await query(`SELECT key, value, updated_at FROM settings WHERE key IN ('shop', 'payment')`);
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  return {
    shop_name: by.shop?.value?.name ?? '',
    payment: { ...PAYMENT_DEFAULTS, ...by.payment?.value },
    version: by.payment ? new Date(by.payment.updated_at).getTime() : 0,
  };
}

const saveSetting = (key, value) =>
  query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );

const qrImageUrl = (s) => (s.payment.has_image ? `/api/payment/qr-image?v=${s.version}` : null);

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

async function billWithPayment(bill) {
  const s = await loadSettings();
  return { ...bill, shop_name: s.shop_name, payment: paymentFor(bill.total, s) };
}

// The current (unpaid) bill of a table: every non-cancelled order since the
// table was last cleared, with identical lines merged for the receipt.
async function currentBill(t) {
  const { rows: orders } = await query(
    `${ORDER_WITH_ITEMS} WHERE o.table_id = $1 AND o.created_at >= $2 AND o.status <> 'cancelled' ORDER BY o.id`,
    [t.id, t.session_started_at],
  );
  const lines = new Map();
  for (const o of orders) {
    for (const it of o.items) {
      const key = JSON.stringify([it.name, it.unit_price, it.options.map((x) => x.choice)]);
      const l = lines.get(key);
      if (l) {
        l.qty += it.qty;
        l.line_total += it.line_total;
      } else {
        lines.set(key, { name: it.name, unit_price: it.unit_price, qty: it.qty, options: it.options, line_total: it.line_total });
      }
    }
  }
  return {
    table_id: t.id,
    table_name: t.name,
    opened_at: t.session_started_at,
    order_count: orders.length,
    unserved: orders.filter((o) => o.status !== 'served').length,
    items: [...lines.values()],
    total: orders.reduce((s, o) => s + o.total, 0),
  };
}

// ---------- public (customer) ----------
api.get('/health', async (_req, res) => {
  await query('SELECT 1');
  res.json({ ok: true });
});

api.get('/menu', async (_req, res) => {
  const cats = await query('SELECT id, name FROM categories ORDER BY sort_order, id');
  const items = await query(
    'SELECT id, category_id, name, description, price, image_url, available, options FROM menu_items ORDER BY sort_order, id',
  );
  res.json({ categories: cats.rows, items: items.rows });
});

api.get('/tables/:token', async (req, res) => {
  const t = await tableByToken(req.params.token);
  res.json({ id: t.id, name: t.name });
});

// Orders placed at this table since it was last cleared (the current bill).
api.get('/tables/:token/orders', async (req, res) => {
  const t = await tableByToken(req.params.token);
  const { rows } = await query(
    `${ORDER_WITH_ITEMS} WHERE o.table_id = $1 AND o.created_at >= $2 ORDER BY o.id DESC`,
    [t.id, t.session_started_at],
  );
  res.json(rows);
});

api.get('/tables/:token/bill', async (req, res) => {
  const t = await tableByToken(req.params.token);
  const { table_id, opened_at, unserved, ...bill } = await currentBill(t);
  res.json(await billWithPayment(bill));
});

// The shop's uploaded PromptPay QR picture (shown on bills when it cannot be
// turned into a QR with the amount).
api.get('/payment/qr-image', async (req, res) => {
  const { rows } = await query(`SELECT value FROM settings WHERE key = 'payment_qr_image'`);
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/.exec(rows[0]?.value?.data_url ?? '');
  if (!m) throw httpError(404, 'ไม่พบรูป QR');
  res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.type(m[1]).send(Buffer.from(m[2], 'base64'));
});

api.post('/orders', async (req, res) => {
  const { tableToken, items, note } = req.body ?? {};
  const t = await tableByToken(String(tableToken ?? ''));
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'ตะกร้าว่าง');
  if (items.length > 50) throw httpError(400, 'รายการมากเกินไป');

  const ids = [...new Set(items.map((l) => Number(l.menuItemId)))];
  const { rows: menu } = await query('SELECT * FROM menu_items WHERE id = ANY($1::int[])', [ids]);
  const byId = new Map(menu.map((m) => [m.id, m]));
  const lines = items.map((l) => {
    const m = byId.get(Number(l.menuItemId));
    if (!m) throw httpError(400, 'ไม่พบเมนูที่เลือก');
    return priceLine(m, l);
  });
  const total = lines.reduce((s, l) => s + l.line_total, 0);

  const { rows } = await query('INSERT INTO orders (table_id, note, total) VALUES ($1,$2,$3) RETURNING id', [
    t.id, String(note ?? '').slice(0, 300), total,
  ]);
  const orderId = rows[0].id;
  for (const l of lines) {
    await query(
      `INSERT INTO order_items (order_id, menu_item_id, name, unit_price, qty, options, note, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [orderId, l.menu_item_id, l.name, l.unit_price, l.qty, JSON.stringify(l.options), l.note, l.line_total],
    );
  }
  const full = await query(`${ORDER_WITH_ITEMS} WHERE o.id = $1`, [orderId]);
  res.status(201).json(full.rows[0]);
});

// Call a waiter or ask for the bill. A second tap while one is still open
// returns the existing request instead of creating duplicates.
const REQUEST_TYPES = ['waiter', 'bill'];

api.get('/tables/:token/requests', async (req, res) => {
  const t = await tableByToken(req.params.token);
  const { rows } = await query(
    `SELECT id, type, status, created_at FROM service_requests WHERE table_id = $1 AND status = 'open' ORDER BY id`,
    [t.id],
  );
  res.json(rows);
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
  const { rows } = await query(
    `SELECT r.id, r.type, r.status, r.created_at, t.name AS table_name
     FROM service_requests r JOIN tables t ON t.id = r.table_id
     WHERE r.status = 'open' ORDER BY r.id`,
  );
  res.json(rows);
});

api.patch('/staff/requests/:id', requireStaff, async (req, res) => {
  const { rows } = await query(
    `UPDATE service_requests SET status = 'done', handled_at = now() WHERE id = $1 RETURNING id, type, status`,
    [id(req)],
  );
  if (!rows[0]) throw httpError(404, 'ไม่พบคำขอ');
  res.json(rows[0]);
});

api.post('/staff/login', requireStaff, (_req, res) => res.json({ ok: true }));

api.get('/kitchen/orders', requireStaff, async (req, res) => {
  const where = req.query.scope === 'all'
    ? `WHERE o.created_at >= now() - interval '24 hours'`
    : `WHERE o.status IN ('new','preparing','ready')`;
  const { rows } = await query(`${ORDER_WITH_ITEMS} ${where} ORDER BY o.id ASC`);
  res.json(rows);
});

api.patch('/orders/:id/status', requireStaff, async (req, res) => {
  const status = String(req.body?.status ?? '');
  if (!ORDER_STATUSES.includes(status)) throw httpError(400, 'สถานะไม่ถูกต้อง');
  const { rowCount } = await query('UPDATE orders SET status = $1, updated_at = now() WHERE id = $2', [status, id(req)]);
  if (!rowCount) throw httpError(404, 'ไม่พบออเดอร์');
  const full = await query(`${ORDER_WITH_ITEMS} WHERE o.id = $1`, [id(req)]);
  res.json(full.rows[0]);
});

// ---------- staff: admin ----------
const admin = express.Router();
admin.use(requireStaff);

admin.get('/categories', async (_req, res) => {
  res.json((await query('SELECT * FROM categories ORDER BY sort_order, id')).rows);
});
admin.post('/categories', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อหมวดหมู่');
  const { rows } = await query('INSERT INTO categories (name, sort_order) VALUES ($1,$2) RETURNING *', [
    name, Number(req.body?.sort_order) || 0,
  ]);
  res.status(201).json(rows[0]);
});
admin.put('/categories/:id', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อหมวดหมู่');
  const { rows } = await query('UPDATE categories SET name=$1, sort_order=$2 WHERE id=$3 RETURNING *', [
    name, Number(req.body?.sort_order) || 0, id(req),
  ]);
  if (!rows[0]) throw httpError(404, 'ไม่พบหมวดหมู่');
  res.json(rows[0]);
});
admin.delete('/categories/:id', async (req, res) => {
  await query('DELETE FROM categories WHERE id=$1', [id(req)]);
  res.json({ ok: true });
});

function cleanItem(body = {}) {
  const name = String(body.name ?? '').trim();
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อเมนู');
  const price = Math.round(Number(body.price));
  if (!Number.isFinite(price) || price < 0) throw httpError(400, 'ราคาไม่ถูกต้อง');
  const options = (Array.isArray(body.options) ? body.options : [])
    .map((g) => ({
      name: String(g.name ?? '').trim(),
      required: !!g.required,
      max: Math.max(1, Math.round(Number(g.max) || 1)),
      choices: (Array.isArray(g.choices) ? g.choices : [])
        .map((c) => ({ name: String(c.name ?? '').trim(), price: Math.round(Number(c.price) || 0) }))
        .filter((c) => c.name),
    }))
    .filter((g) => g.name && g.choices.length);
  return [
    body.category_id ? Number(body.category_id) : null,
    name,
    String(body.description ?? ''),
    price,
    String(body.image_url ?? ''),
    body.available !== false,
    JSON.stringify(options),
    Number(body.sort_order) || 0,
  ];
}

admin.post('/items', async (req, res) => {
  const { rows } = await query(
    `INSERT INTO menu_items (category_id, name, description, price, image_url, available, options, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    cleanItem(req.body),
  );
  res.status(201).json(rows[0]);
});
admin.put('/items/:id', async (req, res) => {
  const { rows } = await query(
    `UPDATE menu_items SET category_id=$1, name=$2, description=$3, price=$4, image_url=$5, available=$6, options=$7, sort_order=$8
     WHERE id=$9 RETURNING *`,
    [...cleanItem(req.body), id(req)],
  );
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  res.json(rows[0]);
});
admin.patch('/items/:id/available', async (req, res) => {
  const { rows } = await query('UPDATE menu_items SET available=$1 WHERE id=$2 RETURNING *', [!!req.body?.available, id(req)]);
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  res.json(rows[0]);
});
admin.delete('/items/:id', async (req, res) => {
  await query('DELETE FROM menu_items WHERE id=$1', [id(req)]);
  res.json({ ok: true });
});

admin.get('/tables', async (_req, res) => {
  const { rows } = await query(`
    SELECT t.*,
      (SELECT COUNT(*)::int FROM orders o WHERE o.table_id = t.id AND o.created_at >= t.session_started_at AND o.status <> 'cancelled') AS order_count,
      (SELECT COALESCE(SUM(o.total),0)::int FROM orders o WHERE o.table_id = t.id AND o.created_at >= t.session_started_at AND o.status <> 'cancelled') AS bill_total,
      (SELECT MIN(r.created_at) FROM service_requests r WHERE r.table_id = t.id AND r.type = 'bill' AND r.status = 'open') AS bill_requested_at,
      (SELECT MIN(r.created_at) FROM service_requests r WHERE r.table_id = t.id AND r.type = 'waiter' AND r.status = 'open') AS waiter_requested_at
    FROM tables t ORDER BY t.id`);
  res.json(rows);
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
// Start a new bill for the table (after the customer pays and leaves).
admin.post('/tables/:id/clear', async (req, res) => {
  const { rows } = await query('UPDATE tables SET session_started_at = now() WHERE id=$1 RETURNING *', [id(req)]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  await closeRequests(rows[0].id);
  res.json(rows[0]);
});

const closeRequests = (tableId) =>
  query(`UPDATE service_requests SET status = 'done', handled_at = now() WHERE table_id = $1 AND status = 'open'`, [tableId]);

async function tableById(tableId) {
  const { rows } = await query('SELECT * FROM tables WHERE id = $1', [tableId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  return rows[0];
}

// Staff saw the call at the table (from the admin tables page).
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
  res.json(await billWithPayment(await currentBill(await tableById(id(req)))));
});

const PAYMENT_METHODS = ['cash', 'promptpay'];

// Customer has paid: save the bill, close the table's requests and start a new bill.
admin.post('/tables/:id/checkout', async (req, res) => {
  const t = await tableById(id(req));
  const method = PAYMENT_METHODS.includes(req.body?.method) ? req.body.method : 'cash';
  const bill = await currentBill(t);
  let saved = null;
  if (bill.order_count > 0) {
    const { rows } = await query(
      `INSERT INTO bills (table_id, table_name, order_count, total, items, opened_at, payment_method)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, paid_at`,
      [t.id, t.name, bill.order_count, bill.total, JSON.stringify(bill.items), t.session_started_at, method],
    );
    saved = rows[0];
  }
  await query('UPDATE tables SET session_started_at = now() WHERE id = $1', [t.id]);
  await closeRequests(t.id);
  const { shop_name } = await loadSettings();
  res.json({ ...bill, shop_name, id: saved?.id ?? null, paid_at: saved?.paid_at ?? null, payment_method: method });
});

// ---------- staff: sales reports ----------
// Sales = all non-cancelled orders, bucketed by the restaurant's local time.
const TZ = 'Asia/Bangkok';
const pad = (n) => String(n).padStart(2, '0');

admin.get('/reports/sales', async (req, res) => {
  const group = ['day', 'month', 'year'].includes(req.query.group) ? req.query.group : 'day';
  const year = Number(req.query.year) || new Date().getFullYear();
  const month = Math.min(12, Math.max(1, Number(req.query.month) || 1));
  let from = null;
  let to = null;
  if (group === 'day') {
    from = `${year}-${pad(month)}-01`;
    to = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
  } else if (group === 'month') {
    from = `${year}-01-01`;
    to = `${year + 1}-01-01`;
  }
  const local = `(o.created_at AT TIME ZONE '${TZ}')`;
  const range = from ? `AND ${local} >= $1::timestamp AND ${local} < $2::timestamp` : '';
  const params = from ? [from, to] : [];
  const fmt = { day: 'YYYY-MM-DD', month: 'YYYY-MM', year: 'YYYY' }[group];

  const buckets = await query(
    `SELECT to_char(date_trunc('${group}', ${local}), '${fmt}') AS period,
            COUNT(*)::int AS orders, COALESCE(SUM(o.total),0)::int AS revenue
     FROM orders o WHERE o.status <> 'cancelled' ${range}
     GROUP BY 1 ORDER BY 1`,
    params,
  );
  const top = await query(
    `SELECT oi.name, SUM(oi.qty)::int AS qty, SUM(oi.line_total)::int AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'cancelled' ${range}
     GROUP BY oi.name ORDER BY revenue DESC, qty DESC LIMIT 10`,
    params,
  );
  const paidLocal = `(b.paid_at AT TIME ZONE '${TZ}')`;
  const payments = await query(
    `SELECT b.payment_method AS method, COUNT(*)::int AS bills, COALESCE(SUM(b.total),0)::int AS total
     FROM bills b WHERE true ${from ? `AND ${paidLocal} >= $1::timestamp AND ${paidLocal} < $2::timestamp` : ''}
     GROUP BY 1 ORDER BY 1`,
    params,
  );
  const totals = buckets.rows.reduce((s, b) => ({ orders: s.orders + b.orders, revenue: s.revenue + b.revenue }), { orders: 0, revenue: 0 });

  const now = `(now() AT TIME ZONE '${TZ}')`;
  const { rows: [quick] } = await query(
    `SELECT
       COALESCE(SUM(total) FILTER (WHERE date_trunc('day', ${local}) = date_trunc('day', ${now})),0)::int AS today,
       COALESCE(SUM(total) FILTER (WHERE date_trunc('month', ${local}) = date_trunc('month', ${now})),0)::int AS this_month,
       COALESCE(SUM(total) FILTER (WHERE date_trunc('year', ${local}) = date_trunc('year', ${now})),0)::int AS this_year
     FROM orders o WHERE o.status <> 'cancelled'`,
  );
  res.json({ group, year, month, buckets: buckets.rows, top: top.rows, totals, quick, payments: payments.rows });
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
  return { shop_name: s.shop_name, payment: { ...s.payment, image_url: qrImageUrl(s) } };
}

admin.get('/settings', async (_req, res) => {
  res.json(await settingsResponse());
});

// payment.qr_image: a data: URL to replace the picture, null to remove it,
// or left out to keep the current one.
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
    has_image: current.payment.has_image,
  };
  if (payment.promptpay_id && promptpayIdError(payment.promptpay_id)) throw httpError(400, promptpayIdError(payment.promptpay_id));
  if (payment.qr_payload && !parseThaiQr(payment.qr_payload)) throw httpError(400, 'ข้อมูลใน QR นี้ไม่ใช่ QR พร้อมเพย์ / Thai QR Payment');

  const image = p.qr_image;
  if (typeof image === 'string') {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) throw httpError(400, 'ไฟล์รูปไม่ถูกต้อง');
    if (image.length > 2_000_000) throw httpError(400, 'รูปใหญ่เกินไป');
    payment.has_image = true;
  } else if (image === null) {
    payment.has_image = false;
  }

  if (payment.enabled && payment.mode === 'id' && !payment.promptpay_id) throw httpError(400, 'กรุณาใส่เบอร์หรือเลขพร้อมเพย์');
  if (payment.enabled && payment.mode === 'image' && !payment.qr_payload && !payment.has_image) {
    throw httpError(400, 'กรุณาอัปโหลดรูป QR พร้อมเพย์ของร้าน');
  }

  if (typeof image === 'string') await saveSetting('payment_qr_image', { data_url: image });
  else if (image === null) await query(`DELETE FROM settings WHERE key = 'payment_qr_image'`);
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
