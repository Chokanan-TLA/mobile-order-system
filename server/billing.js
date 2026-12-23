// What a table owes, taking its payment, clearing it, and the sales report.
// Every function takes `db` ({ query }), so it can run inside a transaction.
import { httpError } from './pricing.js';

const TZ = 'Asia/Bangkok';

// A visit starts when the table was last paid or cleared. Unpaid orders from
// before that belong to earlier customers, so they are nobody's bill any more.
const THIS_VISIT = 'o.created_at >= t.session_started_at';
const UNPAID = `o.bill_id IS NULL AND o.status <> 'cancelled' AND ${THIS_VISIT}`;

const money = (sum) => `COALESCE(ROUND((${sum})::numeric, 2), 0)::float8`;

const ORDER_WITH_ITEMS = `
  SELECT o.id, o.status, o.note, o.total, o.created_at, o.updated_at, o.bill_id IS NOT NULL AS paid,
         t.id AS table_id, t.name AS table_name,
         COALESCE((SELECT json_agg(json_build_object(
             'id', oi.id, 'name', oi.name, 'qty', oi.qty, 'unit_price', oi.unit_price,
             'options', oi.options, 'note', oi.note, 'line_total', oi.line_total) ORDER BY oi.id)
           FROM order_items oi WHERE oi.order_id = o.id), '[]'::json) AS items
  FROM orders o JOIN tables t ON t.id = o.table_id`;

export async function orderById(db, orderId) {
  const { rows } = await db.query(`${ORDER_WITH_ITEMS} WHERE o.id = $1`, [orderId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบออเดอร์');
  return rows[0];
}

// Everything ordered during this visit, for the customer's "my orders".
export async function visitOrders(db, tableId) {
  const { rows } = await db.query(`${ORDER_WITH_ITEMS} WHERE t.id = $1 AND ${THIS_VISIT} ORDER BY o.id DESC`, [tableId]);
  return rows;
}

// Orders the kitchen still has to make or serve: this visit's orders, and paid
// orders from an earlier visit that were not served yet.
export async function kitchenOrders(db) {
  const { rows } = await db.query(
    `${ORDER_WITH_ITEMS} WHERE o.status IN ('new','preparing','ready') AND (o.bill_id IS NOT NULL OR ${THIS_VISIT}) ORDER BY o.id`,
  );
  return rows;
}

// Tables with what they owe right now and any open calls.
export async function tablesOverview(db) {
  const { rows } = await db.query(`
    SELECT t.*, visit.*, calls.*
    FROM tables t
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS order_count, ${money('SUM(o.total)')} AS bill_total,
             (COUNT(*) FILTER (WHERE o.status <> 'served'))::int AS kitchen_count,
             ${money(`SUM(o.total) FILTER (WHERE o.status <> 'served')`)} AS kitchen_total
      FROM orders o WHERE o.table_id = t.id AND ${UNPAID}) visit
    CROSS JOIN LATERAL (
      SELECT MIN(r.created_at) FILTER (WHERE r.type = 'bill') AS bill_requested_at,
             MIN(r.created_at) FILTER (WHERE r.type = 'waiter') AS waiter_requested_at
      FROM service_requests r WHERE r.table_id = t.id AND r.status = 'open') calls
    ORDER BY t.id`);
  return rows;
}

// Holds the table until the transaction ends, so an order, a payment and a
// clear of the same table happen one after the other, never in between.
export async function lockTable(db, tableId) {
  const { rows } = await db.query('SELECT * FROM tables WHERE id = $1 FOR UPDATE', [tableId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบโต๊ะ');
  return rows[0];
}

// The table's current bill: this visit's unpaid orders, with identical lines
// merged for the receipt. `lock` keeps the orders from changing (for example
// being cancelled by the kitchen) until the transaction ends.
export async function currentBill(db, table, { lock = false } = {}) {
  const { rows: orders } = await db.query(
    `${ORDER_WITH_ITEMS} WHERE t.id = $1 AND ${UNPAID} ORDER BY o.id ${lock ? 'FOR UPDATE OF o' : ''}`,
    [table.id],
  );
  const lines = new Map();
  for (const it of orders.flatMap((o) => o.items)) {
    const key = JSON.stringify([it.name, it.unit_price, it.options.map((x) => x.choice)]);
    const line = lines.get(key) ?? { name: it.name, unit_price: it.unit_price, qty: 0, options: it.options, line_total: 0 };
    line.qty += it.qty;
    line.line_total += it.line_total;
    lines.set(key, line);
  }
  const inKitchen = orders.filter((o) => o.status !== 'served');
  const sum = (list) => list.reduce((s, o) => s + o.total, 0);
  return {
    table_id: table.id,
    table_name: table.name,
    opened_at: table.session_started_at,
    order_ids: orders.map((o) => o.id),
    order_count: orders.length,
    unserved: inKitchen.length,
    unserved_total: sum(inKitchen),
    items: [...lines.values()],
    total: sum(orders),
  };
}

// Locks the table's bill for a payment or a clear. `seenTotal` is the amount
// the staff confirmed: an order that came in after that must not be billed or
// cancelled without them knowing.
async function takeBill(db, tableId, seenTotal) {
  const table = await lockTable(db, tableId);
  const bill = await currentBill(db, table, { lock: true });
  if (seenTotal !== undefined && Number(seenTotal) !== bill.total) {
    throw httpError(409, `ยอดของ${table.name}เพิ่งเปลี่ยนเป็น ${bill.total.toLocaleString('en-US')} บาท กรุณาตรวจรายการอีกครั้ง`);
  }
  return bill;
}

async function startNewVisit(db, tableId) {
  await db.query(`UPDATE service_requests SET status = 'done', handled_at = now() WHERE table_id = $1 AND status = 'open'`, [tableId]);
  // clock_timestamp(), not now(): now() is when the transaction began, which
  // can be before the last order that was waiting for the table's lock.
  const { rows } = await db.query('UPDATE tables SET session_started_at = clock_timestamp() WHERE id = $1 RETURNING *', [tableId]);
  return rows[0];
}

// The customer has paid: save the bill, mark its orders as paid and free the
// table. Orders keep their status, so the kitchen still finishes them.
export async function checkout(db, tableId, { method, seenTotal }) {
  const { order_ids, ...bill } = await takeBill(db, tableId, seenTotal);
  let saved = { id: null, paid_at: null };
  if (order_ids.length) {
    ({ rows: [saved] } = await db.query(
      `INSERT INTO bills (table_id, table_name, order_count, total, items, opened_at, paid_at, payment_method)
       VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp(),$7) RETURNING id, paid_at`,
      [bill.table_id, bill.table_name, bill.order_count, bill.total, JSON.stringify(bill.items), bill.opened_at, method],
    ));
    await db.query('UPDATE orders SET bill_id = $1 WHERE id = ANY($2::int[])', [saved.id, order_ids]);
  }
  await startNewVisit(db, bill.table_id);
  return { ...bill, ...saved, payment_method: method };
}

// The customers left without paying (or the orders were a mistake): cancel what
// is unpaid, so it leaves the kitchen and is never counted, and free the table.
export async function clearTable(db, tableId, { seenTotal }) {
  const bill = await takeBill(db, tableId, seenTotal);
  await db.query(`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = ANY($1::int[])`, [bill.order_ids]);
  const table = await startNewVisit(db, bill.table_id);
  return { ...table, cancelled_orders: bill.order_count, cancelled_total: bill.total };
}

// ---------- sales report ----------
const pad = (n) => String(n).padStart(2, '0');
const FORMAT = { day: 'YYYY-MM-DD', month: 'YYYY-MM', year: 'YYYY' };

// First day of the period and of the one after it, or [] for all years.
function periodRange(group, year, month) {
  if (group === 'day') return [`${year}-${pad(month)}-01`, month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`];
  if (group === 'month') return [`${year}-01-01`, `${year + 1}-01-01`];
  return [];
}

// Sales = paid bills, counted when they were paid, in the restaurant's local
// time. What customers have ordered but not paid yet is reported separately.
export async function salesReport(db, { group, year, month }) {
  const range = periodRange(group, year, month);
  const inRange = range.length
    ? `WHERE b.paid_at >= $1::timestamp AT TIME ZONE '${TZ}' AND b.paid_at < $2::timestamp AT TIME ZONE '${TZ}'` : '';
  const startOf = (unit) => `date_trunc('${unit}', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}'`;

  const { rows: buckets } = await db.query(
    `SELECT to_char(b.paid_at AT TIME ZONE '${TZ}', '${FORMAT[group]}') AS period, COUNT(*)::int AS bills, ${money('SUM(b.total)')} AS revenue
     FROM bills b ${inRange} GROUP BY 1 ORDER BY 1`, range);
  const { rows: top } = await db.query(
    `SELECT it->>'name' AS name, SUM((it->>'qty')::int)::int AS qty, ${money(`SUM((it->>'line_total')::numeric)`)} AS revenue
     FROM bills b CROSS JOIN jsonb_array_elements(b.items) it ${inRange}
     GROUP BY 1 ORDER BY revenue DESC, qty DESC LIMIT 10`, range);
  const { rows: payments } = await db.query(
    `SELECT b.payment_method AS method, COUNT(*)::int AS bills, ${money('SUM(b.total)')} AS total
     FROM bills b ${inRange} GROUP BY 1 ORDER BY 1`, range);
  const { rows: [quick] } = await db.query(
    `SELECT ${money(`SUM(b.total) FILTER (WHERE b.paid_at >= ${startOf('day')})`)} AS today,
            ${money(`SUM(b.total) FILTER (WHERE b.paid_at >= ${startOf('month')})`)} AS this_month,
            ${money('SUM(b.total)')} AS this_year
     FROM bills b WHERE b.paid_at >= ${startOf('year')}`);
  // outstanding: on a table now, not paid yet. unbilled: left over from tables
  // that were cleared before clearing cancelled their orders, or before bills
  // existed.
  const { rows: [unpaid] } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE ${THIS_VISIT})::int AS orders,
            COUNT(DISTINCT o.table_id) FILTER (WHERE ${THIS_VISIT})::int AS tables,
            ${money(`SUM(o.total) FILTER (WHERE ${THIS_VISIT})`)} AS total,
            COUNT(*) FILTER (WHERE NOT ${THIS_VISIT})::int AS old_orders,
            ${money(`SUM(o.total) FILTER (WHERE NOT ${THIS_VISIT})`)} AS old_total
     FROM orders o JOIN tables t ON t.id = o.table_id WHERE o.bill_id IS NULL AND o.status <> 'cancelled'`);
  const sum = (key) => buckets.reduce((total, b) => total + b[key], 0);
  return {
    group, year, month, buckets, top, payments, quick,
    totals: { bills: sum('bills'), revenue: sum('revenue') },
    outstanding: { orders: unpaid.orders, tables: unpaid.tables, total: unpaid.total },
    unbilled: { orders: unpaid.old_orders, total: unpaid.old_total },
  };
}
