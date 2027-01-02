import express from 'express';
import * as accounts from './accounts.js';
import * as applications from './applications.js';
import { inShop, query } from './db.js';
import { newToken } from './token.js';
import { withChoiceIds } from './choices.js';
import { priceLine, httpError, ORDER_STATUSES } from './pricing.js';
import {
  checkout, clearTable, currentBill, kitchenOrders, newOrders, openCalls, orderById, salesReport, tableById, tableCalls, tablesOverview,
  visitOrders,
} from './billing.js';
import { billById, searchBills, voidBill } from './bills.js';
import { deleteUnusedImages, imageById, saveImage } from './images.js';
import { billWithPayment, loadSettings, saveSettings, settingPicture } from './settings.js';
import * as platform from './platform.js';
import { allow, allowPlatform } from './staff.js';
import {
  addStockItem, changeStock, countLow, editStockItem, noteDeletedDish, restoreStockItem, retireStockItem, returnStock, stockHistory, stockList, takeStock, withStock,
} from './stock.js';
import { isWhole, itemErrors } from '../shared/menuItem.js';
import { parseMoney, sumMoney } from '../shared/money.js';

const app = express();
// Only the settings (the shop's QR) and menu items can carry a picture.
const jsonSmall = express.json({ limit: '200kb' });
const jsonLarge = express.json({ limit: '3mb' });
const WITH_PICTURE = /^\/api\/admin\/(settings|items)\b/;
app.use((req, res, next) => (WITH_PICTURE.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));

const api = express.Router();

// ---------- which shop ----------
// Every answer below is made by a function that gets `db`, the database as one
// shop sees it (inShop in db.js), and returns what to send. Customers are in the
// shop of the QR code they scanned, staff in one they work in (see staff.js).
const send = async (res, shopId, answer) => res.json(await inShop(shopId, answer));

// For staff with this right only (see staff.js), so that no address can go
// without one.
const forStaff = (permission, answer) => [
  allow(permission), (req, res) => send(res, req.staff.shopId, (db) => answer(db, req, res)),
];
const can = (req, permission) => req.staff.can.includes(permission);

async function tableByToken(token) {
  const { rows: [t] } = await query(
    'SELECT t.*, shops.status AS shop_status FROM tables t JOIN shops ON shops.id = t.shop_id WHERE t.token = $1', [String(token ?? '')]);
  if (!t?.active) throw httpError(404, 'ไม่พบโต๊ะนี้ หรือโต๊ะปิดใช้งาน');
  // 423 (locked) and nothing else means this: the page then says it politely.
  if (t.shop_status === 'suspended') throw httpError(423, 'ร้านนี้ปิดรับออเดอร์ผ่านหน้านี้ชั่วคราว กรุณาสั่งกับพนักงานของร้าน');
  return t;
}

const forTable = (answer) => async (req, res) => {
  const table = await tableByToken(req.params.token);
  await send(res, table.shop_id, (db) => answer(db, table, req, res));
};

const id = (req) => Number(req.params.id);

// The display order sent by the form, or null when it was left out or blank:
// the caller then keeps the current order instead of overwriting it with 0.
function sortOrder(body) {
  const v = body?.sort_order;
  if (v === undefined || v === null || String(v).trim() === '') return null;
  if (!isWhole(v)) throw httpError(400, 'ลำดับการแสดงต้องเป็นจำนวนเต็ม');
  return Number(v);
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

async function menuOf(db) {
  const { rows: categories } = await db.query('SELECT id, name, sort_order FROM categories WHERE shop_id = $1 ORDER BY sort_order, id', [db.shopId]);
  const { rows: items } = await db.query(`
    SELECT i.id, i.category_id, i.name, i.description, i.price, i.image_url, i.available, i.options, i.sort_order
    FROM menu_items i LEFT JOIN categories c ON c.id = i.category_id
    WHERE i.shop_id = $1
    ORDER BY c.sort_order NULLS LAST, c.id, i.sort_order, i.id`, [db.shopId]);
  const { shop_name: name, logo_url } = await loadSettings(db);
  return { shop: { name, logo_url }, categories, items };
}

// Customers see what is sold out, whether staff said so or the stock did, and how
// many of a dish are left once there are only a few.
const FEW = 10;
api.get('/tables/:token/menu', live, forTable(async (db) => {
  const menu = await menuOf(db);
  const items = await withStock(db, menu.items);
  return { ...menu, items: items.map((i) => ({ ...i, available: i.available && i.left !== 0, left: i.left <= FEW ? i.left : null })) };
}));

// Sends a picture that is kept in the settings. Its address changes with the
// picture (?v=), so browsers may keep it for good.
const picture = (key) => async (req, res) => {
  const shopId = Number(req.params.shop);
  if (!isWhole(shopId) || shopId < 1) throw httpError(404, 'ไม่พบรูปนี้');
  const { mime, data } = await inShop(shopId, (db) => settingPicture(db, key));
  res.set({ 'Cache-Control': req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.type(mime).send(data);
};
api.get('/shops/:shop/logo', picture('shop_logo'));
// The shop's uploaded PromptPay QR picture (shown on bills when it cannot be
// turned into a QR with the amount).
api.get('/shops/:shop/qr-image', picture('payment_qr_image'));

// Pictures never change (a new picture gets a new address), so browsers and
// Vercel's cache may keep them for good.
api.get('/images/:id', async (req, res) => {
  const { mime, data } = await imageById(req.params.id);
  res.set({ 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.type(mime).send(data);
});

async function customerBill(db, table) {
  const { table_id, opened_at, unserved, unserved_total, ...bill } = await currentBill(db, table);
  return billWithPayment(db, bill);
}

// Everything about a table that its customers see change, in one request: what
// they ordered since the table was last paid or cleared, their calls, and
// while they look at it (?bill=1) the bill.
api.get('/tables/:token/live', live, forTable(async (db, t, req) => ({
  table: { id: t.id, name: t.name },
  orders: await visitOrders(db, t.id),
  requests: await tableCalls(db, t.id),
  bill: req.query.bill ? await customerBill(db, t) : null,
})));

// The same in parts, for pages that were opened before /live existed.
api.get('/tables/:token', forTable((_db, t) => ({ id: t.id, name: t.name })));
api.get('/tables/:token/orders', forTable((db, t) => visitOrders(db, t.id)));
api.get('/tables/:token/bill', forTable(customerBill));

// A table orders again and again, but not this fast: that is somebody playing
// with the page, and the kitchen would drown in it. One order of a table at a
// time, so that many at the same moment are counted as well.
const ORDERING = 727276; // any number no other lock uses
const MAX_ORDERS = 15;
async function checkPace(db, tableId) {
  await db.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [ORDERING, tableId]);
  const { rows: [{ count }] } = await db.query(
    `SELECT COUNT(*)::int AS count FROM orders WHERE shop_id = $1 AND table_id = $2 AND created_at > clock_timestamp() - INTERVAL '5 minutes'`, [db.shopId, tableId]);
  if (count >= MAX_ORDERS) throw httpError(429, 'โต๊ะนี้สั่งถี่มากในช่วง 5 นาทีที่ผ่านมา กรุณารอสักครู่ หรือเรียกพนักงานให้ช่วยสั่ง');
}

api.post('/orders', async (req, res) => {
  const { tableToken, items, note } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'ตะกร้าว่าง');
  if (items.length > 50) throw httpError(400, 'รายการมากเกินไป');
  const { shop_id: shopId, token } = await tableByToken(tableToken);

  const order = await inShop(shopId, async (db) => {
    // Wait for a payment or a clear of this table that is being saved right
    // now, so the order lands on the right bill.
    const { rows: [t] } = await db.query('SELECT id FROM tables WHERE shop_id = $1 AND token = $2 AND active FOR SHARE', [shopId, token]);
    if (!t) throw httpError(404, 'ไม่พบโต๊ะนี้ หรือโต๊ะปิดใช้งาน');
    await checkPace(db, t.id);
    const ids = [...new Set(items.map((l) => Number(l.menuItemId)))];
    const { rows: menu } = await db.query('SELECT * FROM menu_items WHERE shop_id = $1 AND id = ANY($2::int[])', [shopId, ids]);
    const byId = new Map(menu.map((m) => [m.id, m]));
    const lines = items.map((l) => {
      const m = byId.get(Number(l.menuItemId));
      if (!m) throw httpError(400, 'ไม่พบเมนูที่เลือก');
      return priceLine(m, l);
    });
    const total = sumMoney(lines.map((l) => l.line_total));

    const { rows: [{ id: orderId }] } = await db.query(
      `INSERT INTO orders (shop_id, table_id, note, total, created_at, updated_at)
       VALUES ($1,$2,$3,$4,clock_timestamp(),clock_timestamp()) RETURNING id`,
      [shopId, t.id, String(note ?? '').slice(0, 300), total],
    );
    for (const l of lines) {
      await db.query(
        `INSERT INTO order_items (shop_id, order_id, menu_item_id, name, unit_price, qty, options, note, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [shopId, orderId, l.menu_item_id, l.name, l.unit_price, l.qty, JSON.stringify(l.options), l.note, l.line_total],
      );
    }
    await takeStock(db, orderId, lines);
    return orderById(db, orderId);
  });
  res.status(201).json(order);
});

// Call a waiter or ask for the bill. A second tap while one is still open
// returns the existing request instead of creating duplicates.
const REQUEST_TYPES = ['waiter', 'bill'];

api.get('/tables/:token/requests', forTable((db, t) => tableCalls(db, t.id)));

api.post('/tables/:token/requests', forTable(async (db, t, req, res) => {
  const type = String(req.body?.type ?? '');
  if (!REQUEST_TYPES.includes(type)) throw httpError(400, 'ประเภทคำขอไม่ถูกต้อง');
  const open = await db.query(
    `SELECT id, type, status, created_at FROM service_requests WHERE shop_id = $1 AND table_id = $2 AND type = $3 AND status = 'open'`,
    [db.shopId, t.id, type],
  );
  if (open.rows[0]) return open.rows[0];
  const { rows } = await db.query(
    'INSERT INTO service_requests (shop_id, table_id, type) VALUES ($1,$2,$3) RETURNING id, type, status, created_at',
    [db.shopId, t.id, type],
  );
  res.status(201);
  return rows[0];
}));

// ---------- signing in ----------
// Answers about people and sessions are never kept by a browser.
const account = (work) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await work(req, res) ?? { ok: true });
};

api.get('/staff/session', account(accounts.sessionInfo));
api.post('/staff/sign-in', account(accounts.signInWithPassword));
api.post('/staff/pin', account(accounts.signInWithPin));
api.post('/staff/sign-out', account(accounts.signOut));
api.post('/staff/setup', account(accounts.setUpOwner));
api.post('/staff/link', account(accounts.linkInfo));
api.post('/staff/link/password', account(accounts.usePasswordLink));

// ---------- staff: kitchen ----------
api.get('/staff/requests', forStaff('kitchen', openCalls));

api.patch('/staff/requests/:id', forStaff('kitchen', async (db, req) => {
  const { rows } = await db.query(
    `UPDATE service_requests SET status = 'done', handled_at = now() WHERE shop_id = $1 AND id = $2 RETURNING id, type, status`,
    [db.shopId, id(req)],
  );
  if (!rows[0]) throw httpError(404, 'ไม่พบคำขอ');
  return rows[0];
}));

// The back office has seen these new orders; the kitchen shows that too.
api.post('/staff/orders/ack', forStaff('kitchen', async (db, req) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger))];
  const { rows } = await db.query('UPDATE orders SET acked_at = COALESCE(acked_at, now()) WHERE shop_id = $1 AND id = ANY($2::int[]) RETURNING id', [db.shopId, ids]);
  if (rows.length < ids.length) throw httpError(404, 'ไม่พบออเดอร์');
  return { ok: true };
}));

api.get('/kitchen/orders', forStaff('kitchen', kitchenOrders));

// Everything the kitchen screen shows, in one request.
api.get('/kitchen/live', live, forStaff('kitchen', async (db) => ({
  orders: await kitchenOrders(db), requests: await openCalls(db),
})));

api.patch('/orders/:id/status', forStaff('kitchen', async (db, req) => {
  const status = String(req.body?.status ?? '');
  if (!ORDER_STATUSES.includes(status)) throw httpError(400, 'สถานะไม่ถูกต้อง');
  // A cancelled order stays cancelled: a kitchen screen that has not refreshed
  // yet must not bring back an order whose table was cleared.
  // Who may not cancel bills may only cancel what nobody has started on or paid
  // for, and cannot make an order look new again to get around that.
  const onlyNew = ['cancelled', 'new'].includes(status) && !can(req, 'void');
  const { rows } = await db.query(
    `UPDATE orders o SET status = $3, updated_at = now()
     FROM (SELECT id, status FROM orders WHERE shop_id = $1 AND id = $2 FOR UPDATE) before
     WHERE o.shop_id = $1 AND o.id = before.id AND before.status <> 'cancelled'
     ${onlyNew ? `AND before.status = 'new' AND o.bill_id IS NULL` : ''} RETURNING o.id, before.status AS before`,
    [db.shopId, id(req), status]);
  if (status === 'cancelled' && rows[0]?.before === 'new') await returnStock(db, [rows[0].id], req.staff.name);
  const order = await orderById(db, id(req));
  if (!rows.length && order.status !== 'cancelled') throw httpError(403, 'ออเดอร์นี้เริ่มทำหรือจ่ายเงินแล้ว ให้เจ้าของร้านหรือผู้จัดการเป็นคนยกเลิก');
  if (!rows.length) throw httpError(409, `ออเดอร์ #${order.order_no} ถูกยกเลิกไปแล้ว`);
  return order;
}));

// ---------- staff: admin ----------
const admin = express.Router();

// The state of the tables and what still needs somebody's attention. Every page
// of the back office asks for this every few seconds.
admin.get('/live', live, forStaff('bills', async (db, req) => ({
  tables: await tablesOverview(db), requests: await openCalls(db), orders: await newOrders(db),
  low_stock: can(req, 'stock') ? await countLow(db) : 0,
})));

// left: for how many there is enough in stock, null when nothing limits the dish.
admin.get('/menu', forStaff('available', async (db) => {
  const menu = await menuOf(db);
  return { ...menu, items: await withStock(db, menu.items) };
}));

admin.get('/categories', forStaff('available', async (db) =>
  (await db.query('SELECT * FROM categories WHERE shop_id = $1 ORDER BY sort_order, id', [db.shopId])).rows));

async function categoryById(db, categoryId) {
  const { rows } = await db.query('SELECT * FROM categories WHERE shop_id = $1 AND id = $2', [db.shopId, categoryId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบหมวดหมู่');
  return rows[0];
}

// Two categories with one name cannot be told apart in the menu. A shop names
// them one at a time, so that two requests at the same moment cannot both add
// the name.
const NAMING = 727275; // any number no other lock uses
async function newCategoryName(db, body, current) {
  const name = trimmed(body?.name ?? current?.name).replace(/\s+/g, ' ');
  if (!name) throw httpError(400, 'ใส่ชื่อหมวดหมู่');
  if (name === current?.name) return name;
  await db.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [NAMING, db.shopId]);
  const { rows } = await db.query(
    'SELECT name FROM categories WHERE shop_id = $1 AND lower(name) = lower($2) AND id IS DISTINCT FROM $3', [db.shopId, name, current?.id ?? null]);
  if (rows[0]) throw httpError(409, `มีหมวดหมู่ "${rows[0].name}" อยู่แล้ว`);
  return name;
}
admin.post('/categories', forStaff('menu', async (db, req, res) => {
  const name = await newCategoryName(db, req.body);
  const { rows } = await db.query(
    `INSERT INTO categories (shop_id, name, sort_order)
     VALUES ($1, $2, COALESCE($3, (SELECT MAX(sort_order) + 1 FROM categories WHERE shop_id = $1), 1)) RETURNING *`,
    [db.shopId, name, sortOrder(req.body)],
  );
  res.status(201);
  return rows[0];
}));
admin.put('/categories/:id', forStaff('menu', async (db, req) => {
  const current = await categoryById(db, id(req));
  const name = await newCategoryName(db, req.body, current);
  const { rows } = await db.query(
    'UPDATE categories SET name = $3, sort_order = COALESCE($4, sort_order) WHERE shop_id = $1 AND id = $2 RETURNING *',
    [db.shopId, current.id, name, sortOrder(req.body)]);
  return rows[0];
}));
admin.delete('/categories/:id', forStaff('menu', async (db, req) => {
  await categoryById(db, id(req));
  await db.query('DELETE FROM categories WHERE shop_id = $1 AND id = $2', [db.shopId, id(req)]);
  return { ok: true };
}));

const trimmed = (text) => String(text ?? '').trim();

function cleanItem(body = {}) {
  const item = {
    ...body,
    options: (Array.isArray(body.options) ? body.options : []).map((g) => ({
      name: trimmed(g?.name),
      required: !!g?.required,
      max: g?.max ?? 1,
      choices: (Array.isArray(g?.choices) ? g.choices : []).map((c) => ({ id: c?.id, name: trimmed(c?.name), price: c?.price })),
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
    options: item.options.map((g) => ({
      ...g,
      max: Number(g.max),
      choices: g.choices.map((c) => ({ ...c, price: parseMoney(c.price) || 0 })),
    })),
    sort_order: sortOrder(body),
  };
}

// Runs `sql` with the shop as $1 and the item's fields as $2 to $9. A newly
// uploaded picture (body.image_data, a data: URL) is saved with it and replaces
// image_url.
async function saveItem(db, body, sql, itemId = null) {
  const i = cleanItem(body);
  const { rows: [before] } = await db.query('SELECT options FROM menu_items WHERE shop_id = $1 AND id = $2 FOR UPDATE', [db.shopId, itemId]);
  const options = JSON.stringify(withChoiceIds(i.options, before?.options));
  if (i.category_id !== null) await categoryById(db, i.category_id);
  if (body.image_data) i.image_url = await saveImage(db, body.image_data);
  const { rows } = await db.query(sql, [
    db.shopId, i.category_id, i.name, i.description, i.price, i.image_url, i.available, options, i.sort_order, ...(itemId === null ? [] : [itemId]),
  ]);
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  await deleteUnusedImages(db);
  return rows[0];
}

admin.post('/items', forStaff('menu', async (db, req, res) => {
  const item = await saveItem(
    db, req.body,
    `INSERT INTO menu_items (shop_id, category_id, name, description, price, image_url, available, options, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
       COALESCE($9, (SELECT MAX(sort_order) + 1 FROM menu_items WHERE shop_id = $1 AND category_id IS NOT DISTINCT FROM $2), 1)) RETURNING *`,
  );
  res.status(201);
  return item;
}));
admin.put('/items/:id', forStaff('menu', (db, req) => saveItem(
  db, req.body,
  `UPDATE menu_items SET category_id=$2, name=$3, description=$4, price=$5, image_url=$6, available=$7, options=$8,
     sort_order=COALESCE($9, sort_order)
   WHERE shop_id = $1 AND id = $10 RETURNING *`,
  id(req),
)));
// The items of one category in their new order, after dragging one.
admin.put('/menu-order', forStaff('menu', async (db, req) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(Number))] : [];
  if (!ids.length || !ids.every(Number.isInteger)) throw httpError(400, 'ลำดับเมนูไม่ถูกต้อง');
  const { rows } = await db.query(
    `UPDATE menu_items m SET sort_order = x.position FROM unnest($2::int[]) WITH ORDINALITY AS x(id, position)
     WHERE m.shop_id = $1 AND m.id = x.id RETURNING m.id`,
    [db.shopId, ids],
  );
  if (rows.length < ids.length) throw httpError(404, 'ไม่พบเมนูบางรายการ อาจถูกลบไปแล้ว');
  return { ok: true };
}));
admin.patch('/items/:id/available', forStaff('available', async (db, req) => {
  const { rows } = await db.query('UPDATE menu_items SET available = $3 WHERE shop_id = $1 AND id = $2 RETURNING *', [db.shopId, id(req), !!req.body?.available]);
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  return rows[0];
}));
admin.delete('/items/:id', forStaff('menu', async (db, req) => {
  const { rows } = await noteDeletedDish(db, id(req), req.staff.name, () =>
    db.query('DELETE FROM menu_items WHERE shop_id = $1 AND id = $2 RETURNING id', [db.shopId, id(req)]));
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  await deleteUnusedImages(db);
  return { ok: true };
}));

// ---------- staff: stock ----------
admin.get('/stock', forStaff('stock', (db, req) => stockList(db, { retired: !!req.query.retired })));
admin.post('/stock', forStaff('stock', async (db, req, res) => {
  const item = await addStockItem(db, req.body, req.staff.name);
  res.status(201);
  return item;
}));
admin.put('/stock/:id', forStaff('stock', (db, req) => editStockItem(db, id(req), req.body, req.staff.name)));
admin.delete('/stock/:id', forStaff('stock', (db, req) => retireStockItem(db, id(req), req.staff.name)));
admin.post('/stock/:id/restore', forStaff('stock', (db, req) => restoreStockItem(db, id(req), req.staff.name)));
admin.get('/stock/:id/moves', forStaff('stock', (db, req) => stockHistory(db, id(req))));
admin.post('/stock/:id/moves', forStaff('stock', (db, req) => changeStock(db, id(req), req.body, req.staff.name)));

admin.get('/tables', forStaff('bills', tablesOverview));

function tableName(body) {
  const name = trimmed(body?.name);
  if (!name) throw httpError(400, 'กรุณาใส่ชื่อโต๊ะ');
  return name;
}
admin.post('/tables', forStaff('menu', async (db, req, res) => {
  const { rows } = await db.query('INSERT INTO tables (shop_id, name, token) VALUES ($1,$2,$3) RETURNING *', [db.shopId, tableName(req.body), newToken()]);
  res.status(201);
  return rows[0];
}));
admin.put('/tables/:id', forStaff('menu', async (db, req) => {
  const { rows } = await db.query(
    'UPDATE tables SET name = $3, active = $4 WHERE shop_id = $1 AND id = $2 RETURNING *', [db.shopId, id(req), tableName(req.body), req.body?.active !== false]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  return rows[0];
}));
admin.post('/tables/:id/clear', forStaff('bills', (db, req) => clearTable(db, id(req), { seenTotal: req.body?.total, mayCancel: can(req, 'void'), by: req.staff.name })));

// Staff saw the call at the table. Only used by back office pages that were
// opened before alerts moved to /admin/live.
admin.post('/tables/:id/ack', forStaff('bills', async (db, req) => {
  const type = String(req.body?.type ?? '');
  if (!REQUEST_TYPES.includes(type)) throw httpError(400, 'ประเภทคำขอไม่ถูกต้อง');
  const table = await tableById(db, id(req));
  await db.query(
    `UPDATE service_requests SET status = 'done', handled_at = now() WHERE shop_id = $1 AND table_id = $2 AND type = $3 AND status = 'open'`,
    [db.shopId, table.id, type],
  );
  return { ok: true };
}));

admin.get('/tables/:id/bill', forStaff('bills', async (db, req) =>
  billWithPayment(db, await currentBill(db, await tableById(db, id(req))))));

const PAYMENT_METHODS = ['cash', 'promptpay'];
const withShopName = async (db, bill) => ({ ...bill, shop_name: (await loadSettings(db)).shop_name });

admin.post('/tables/:id/checkout', forStaff('bills', async (db, req) => {
  const method = PAYMENT_METHODS.includes(req.body?.method) ? req.body.method : 'cash';
  return withShopName(db, await checkout(db, id(req), { method, seenTotal: req.body?.total, received: req.body?.cash_received }));
}));

// ---------- staff: bill history ----------
const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value : '');

admin.get('/bills', forStaff('bills', async (db, req) => {
  const { q = '', from, to, offset } = req.query;
  const found = await searchBills(db, { search: String(q), from: day(from), to: day(to), offset: Math.max(0, Number(offset) || 0) });
  // How much was sold is for those who may see the sales.
  if (!can(req, 'sales')) found.summary = { count: found.summary.count };
  return withShopName(db, found);
}));
admin.get('/bills/:id', forStaff('bills', async (db, req) => withShopName(db, await billById(db, id(req)))));
admin.post('/bills/:id/void', forStaff('void', async (db, req) => {
  const { reason, cancel_orders: cancelOrders } = req.body ?? {};
  return withShopName(db, await voidBill(db, id(req), { reason, cancelOrders: !!cancelOrders, by: req.staff.name }));
}));

// ---------- staff: sales reports ----------
admin.get('/reports/sales', forStaff('sales', (db, req) => {
  const group = ['day', 'month', 'year'].includes(req.query.group) ? req.query.group : 'day';
  const year = Number(req.query.year) || new Date().getFullYear();
  const month = Math.min(12, Math.max(1, Number(req.query.month) || 1));
  return salesReport(db, { group, year, month });
}));

// Invalidate the old QR code, e.g. if a photo of it was shared.
admin.post('/tables/:id/regenerate', forStaff('menu', async (db, req) => {
  const { rows } = await db.query('UPDATE tables SET token = $3 WHERE shop_id = $1 AND id = $2 RETURNING *', [db.shopId, id(req), newToken()]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  return rows[0];
}));
admin.delete('/tables/:id', forStaff('menu', async (db, req) => {
  // Orders belong to their table; deleting it would also delete past sales.
  const table = await tableById(db, id(req), 'FOR UPDATE');
  const used = await db.query('SELECT 1 FROM orders WHERE shop_id = $1 AND table_id = $2 LIMIT 1', [db.shopId, table.id]);
  if (used.rows.length) throw httpError(409, 'โต๊ะนี้มีประวัติออเดอร์ ลบไม่ได้เพื่อไม่ให้ยอดขายหาย กด "ปิดโต๊ะ" แทน');
  await db.query('DELETE FROM tables WHERE shop_id = $1 AND id = $2', [db.shopId, table.id]);
  return { ok: true };
}));

// ---------- staff: shop settings ----------
admin.get('/settings', forStaff('settings', loadSettings));
admin.put('/settings', forStaff('settings', (db, req) => saveSettings(db, req.body)));

// ---------- staff: people and devices ----------
admin.get('/staff', allow('staff'), account(accounts.listStaff));
admin.post('/staff', allow('staff'), account(accounts.addStaff));
admin.post('/staff/:id/secret', allow('staff'), account(accounts.renewSecret));
admin.delete('/staff/:id', allow('staff'), account(accounts.removeStaff));
admin.post('/devices', allow('staff'), account(accounts.bindDevice));
admin.delete('/devices/:id', allow('staff'), account(accounts.removeDevice));
api.post('/staff/password', allow('kitchen'), account(accounts.changePassword));

// ---------- the platform: all shops ----------
const shops = express.Router();
shops.get('/', allowPlatform, account(platform.overview));
shops.post('/shops', allowPlatform, account(platform.openShop));
shops.put('/shops/:id/slug', allowPlatform, account(platform.renameShop));
shops.put('/shops/:id/status', allowPlatform, account(platform.setStatus));
shops.post('/shops/:id/link', allowPlatform, account(platform.linkForOwner));
shops.post('/shops/:id/view', allowPlatform, account(platform.viewShop));
shops.post('/claim', account(platform.claim));
shops.get('/applications', allowPlatform, account(applications.listApplications));
shops.post('/applications/:id/approve', allowPlatform, account(applications.approve));
shops.post('/applications/:id/reject', allowPlatform, account(applications.reject));
shops.post('/applications/:id/reopen', allowPlatform, account(applications.reopen));
shops.delete('/applications/:id', allowPlatform, account(applications.remove));

// ---------- public: asking for a shop ----------
// The secret of an application is in the body, because addresses end up in logs.
api.post('/applications', account(applications.apply));
api.post('/applications/mine', account(applications.myApplication));
api.post('/applications/password', account(applications.myPasswordLink));
api.post('/applications/withdraw', account(applications.withdraw));

api.use('/admin', admin);
api.use('/platform', shops);
api.use(() => {
  throw httpError(404, 'Not found');
});

app.use('/api', api);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json(status >= 500 ? { error: 'เกิดข้อผิดพลาดในระบบ' } : { error: err.message, ...err.data });
});

// For the test that tries every address across shops (shops.test.js).
export const routers = { '': api, '/admin': admin, '/platform': shops };
export default app;
