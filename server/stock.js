// How many of a dish are left, for the dishes that a shop counts. A dish without
// a row in `stock` is not counted and never runs out by itself.
// Every function takes `db`, the database as one shop sees it (inShop in db.js).
import { parseCount, STOCK_KINDS, stockErrors } from '../shared/stock.js';
import { httpError } from './pricing.js';

const HISTORY = 100;

// Holds the dish, so that it is not deleted meanwhile. Always before its stock.
async function dishById(db, itemId) {
  const { rows } = await db.query('SELECT id, name FROM menu_items WHERE shop_id = $1 AND id = $2 FOR KEY SHARE', [db.shopId, itemId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบเมนู');
  return rows[0];
}

const note = (db, { itemId, kind, change, left, orderId = null, by = null, why = '' }) => db.query(
  `INSERT INTO stock_moves (shop_id, menu_item_id, kind, change, left_after, order_id, by_name, note, created_at)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp())`,
  [db.shopId, itemId, kind, change, left, orderId, by, why]);

// The stock of these dishes, held until the transaction ends. Always in the same
// order, so that two orders for the same dishes never wait for each other.
async function holdStock(db, itemIds) {
  await db.query('SELECT id FROM menu_items WHERE shop_id = $1 AND id = ANY($2::int[]) ORDER BY id FOR KEY SHARE', [db.shopId, itemIds]);
  const { rows } = await db.query(
    'SELECT menu_item_id AS id, qty FROM stock WHERE shop_id = $1 AND menu_item_id = ANY($2::int[]) ORDER BY menu_item_id FOR UPDATE', [db.shopId, itemIds]);
  return rows;
}
const setQty = (db, itemId, qty) => db.query(
  'UPDATE stock SET qty = $3 WHERE shop_id = $1 AND menu_item_id = $2', [db.shopId, itemId, qty]);

// An order takes its dishes from the stock. When there are not enough it is
// refused, and with it the whole order.
// lines: [{ menu_item_id, name, qty }], one dish can be in several of them.
export async function takeStock(db, orderId, lines) {
  const wanted = new Map();
  for (const l of lines) wanted.set(l.menu_item_id, { name: l.name, qty: (wanted.get(l.menu_item_id)?.qty ?? 0) + l.qty });
  for (const { id, qty: stock } of await holdStock(db, [...wanted.keys()])) {
    const { name, qty } = wanted.get(id);
    if (!stock) throw httpError(409, `${name} หมดชั่วคราว`);
    if (qty > stock) throw httpError(409, `${name} เหลือแค่ ${stock} กรุณาลดจำนวน`);
    await setQty(db, id, stock - qty);
    await note(db, { itemId: id, kind: 'order', change: -qty, left: stock - qty, orderId });
  }
}

// Puts back what these orders took. Only for orders that were cancelled before
// the kitchen started on them: later the food is made, and gone.
export async function returnStock(db, orderIds, by) {
  if (!orderIds.length) return;
  const { rows: taken } = await db.query(
    `SELECT menu_item_id AS id, order_id, -SUM(change)::int AS qty FROM stock_moves
     WHERE shop_id = $1 AND order_id = ANY($2::int[]) GROUP BY 1, 2 HAVING SUM(change) < 0 ORDER BY 1, 2`, [db.shopId, orderIds]);
  const left = new Map((await holdStock(db, taken.map((t) => t.id))).map((s) => [s.id, s.qty]));
  for (const { id, order_id: orderId, qty } of taken) {
    if (!left.has(id)) continue; // not counted any more
    left.set(id, left.get(id) + qty);
    await setQty(db, id, left.get(id));
    await note(db, { itemId: id, kind: 'return', change: qty, left: left.get(id), orderId, by });
  }
}

// Every dish of the shop in the order of the menu; stock null = not counted.
export async function stockList(db) {
  const { rows } = await db.query(
    `SELECT i.id, i.name, i.image_url, i.available, c.name AS category, s.qty AS stock, s.low_at
     FROM menu_items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN stock s ON s.menu_item_id = i.id AND s.shop_id = i.shop_id
     WHERE i.shop_id = $1 ORDER BY c.sort_order NULLS LAST, c.id, i.sort_order, i.id`, [db.shopId]);
  return rows;
}

// How many dishes have run out or soon will, for the number on the tab.
export async function countLow(db) {
  const { rows: [{ n }] } = await db.query('SELECT COUNT(*)::int AS n FROM stock WHERE shop_id = $1 AND qty <= low_at', [db.shopId]);
  return n;
}

// Something changed outside the orders: goods came in ('in'), something broke or
// was eaten ('out'), or somebody counted what there is ('count'). Counting a dish
// for the first time is how its stock begins.
export async function changeStock(db, itemId, body, by) {
  const kind = String(body?.kind ?? '');
  const dish = await dishById(db, itemId);
  if (!STOCK_KINDS.includes(kind)) throw httpError(400, 'ประเภทการปรับสต็อกไม่ถูกต้อง');
  if (kind === 'count') {
    await db.query('INSERT INTO stock (shop_id, menu_item_id, qty) VALUES ($1, $2, 0) ON CONFLICT (shop_id, menu_item_id) DO NOTHING', [db.shopId, dish.id]);
  }
  const [held] = await holdStock(db, [dish.id]);
  if (!held) throw httpError(409, `ยังไม่ได้เริ่มนับสต็อกของ ${dish.name}`);
  const [problem] = Object.values(stockErrors({ kind, qty: body.qty, stock: held.qty }));
  if (problem) throw httpError(400, problem);
  const n = parseCount(body.qty);
  const left = { in: held.qty + n, out: held.qty - n, count: n }[kind];
  await setQty(db, dish.id, left);
  await note(db, { itemId: dish.id, kind, change: left - held.qty, left, by, why: String(body.note ?? '').trim().slice(0, 200) });
  return { id: dish.id, stock: left };
}

export async function setLowAt(db, itemId, body) {
  const dish = await dishById(db, itemId);
  const lowAt = parseCount(body?.low_at);
  if (Number.isNaN(lowAt)) throw httpError(400, 'จำนวนที่ให้เตือนต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
  const { rows } = await db.query(
    'UPDATE stock SET low_at = $3 WHERE shop_id = $1 AND menu_item_id = $2 RETURNING menu_item_id AS id, low_at', [db.shopId, dish.id, lowAt]);
  if (!rows[0]) throw httpError(409, `ยังไม่ได้เริ่มนับสต็อกของ ${dish.name}`);
  return rows[0];
}

// The dish can be sold without end again. Its history stays.
export async function stopCounting(db, itemId) {
  const dish = await dishById(db, itemId);
  await db.query('DELETE FROM stock WHERE shop_id = $1 AND menu_item_id = $2', [db.shopId, dish.id]);
  return { ok: true };
}

// The last changes of one dish, newest first.
export async function stockHistory(db, itemId) {
  const dish = await dishById(db, itemId);
  const { rows } = await db.query(
    `SELECT m.id, m.kind, m.change, m.left_after, m.by_name, m.note, m.created_at, o.order_no
     FROM stock_moves m LEFT JOIN orders o ON o.id = m.order_id AND o.shop_id = m.shop_id
     WHERE m.shop_id = $1 AND m.menu_item_id = $2 ORDER BY m.id DESC LIMIT ${HISTORY}`, [db.shopId, dish.id]);
  return rows;
}
