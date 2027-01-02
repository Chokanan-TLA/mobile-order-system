// The history of paid bills: finding one again, and cancelling one.
import { money, TZ } from './billing.js';
import { httpError } from './pricing.js';
import { returnStock } from './stock.js';

const PAGE = 30;
const IN_KITCHEN = `('new','preparing','ready')`;

const BILL = `
  SELECT b.id, b.bill_no, b.table_name, b.order_count, b.total, b.items, b.opened_at, b.paid_at, b.payment_method,
         b.cash_received, b.voided_at, b.void_reason,
         (SELECT COUNT(*)::int FROM orders o WHERE o.bill_id = b.id AND o.status IN ${IN_KITCHEN}) AS kitchen_count
  FROM bills b WHERE b.shop_id = $1`;

export async function billById(db, billId) {
  const { rows } = await db.query(`${BILL} AND b.id = $2`, [db.shopId, billId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบบิลนี้');
  return rows[0];
}

// Finds bills by number ("12" or "#00012"), table or dish, and by the day they
// were paid ('YYYY-MM-DD', in the restaurant's time). Newest first.
export async function searchBills(db, { search = '', from = '', to = '', offset = 0 }) {
  const params = [db.shopId];
  const param = (value) => `$${params.push(value)}`;
  const where = [];
  const text = search.trim();
  if (text) {
    const like = param(`%${text.replace(/[\\%_]/g, '\\$&')}%`);
    const matches = [`b.table_name ILIKE ${like}`, `EXISTS (SELECT 1 FROM jsonb_array_elements(b.items) it WHERE it->>'name' ILIKE ${like})`];
    const number = /^#?0*(\d{1,9})$/.exec(text);
    if (number) matches.push(`b.bill_no = ${param(Number(number[1]))}::int`);
    where.push(`(${matches.join(' OR ')})`);
  }
  if (from) where.push(`b.paid_at >= ${param(from)}::timestamp AT TIME ZONE '${TZ}'`);
  if (to) where.push(`b.paid_at < (${param(to)}::date + 1)::timestamp AT TIME ZONE '${TZ}'`);
  const filter = where.map((condition) => ` AND ${condition}`).join('');

  const { rows: [summary] } = await db.query(
    `SELECT COUNT(*)::int AS count, (COUNT(*) FILTER (WHERE b.voided_at IS NOT NULL))::int AS voided,
            ${money('SUM(b.total) FILTER (WHERE b.voided_at IS NULL)')} AS total
     FROM bills b WHERE b.shop_id = $1${filter}`, params);
  const { rows: bills } = await db.query(
    `${BILL}${filter} ORDER BY b.paid_at DESC, b.id DESC LIMIT ${PAGE} OFFSET ${param(offset)}::int`, params);
  return { bills, summary };
}

// Cancels a paid bill, for example one that was charged by mistake. It stays in
// the history with the reason and no longer counts as a sale. Food that is
// still being made is only cancelled when the staff ask for that too.
export async function voidBill(db, billId, { reason, cancelOrders, by }) {
  const why = String(reason ?? '').trim().slice(0, 200);
  if (!why) throw httpError(400, 'กรุณาใส่เหตุผลที่ยกเลิกบิล');
  const { rows } = await db.query(
    'UPDATE bills SET voided_at = now(), void_reason = $3 WHERE shop_id = $1 AND id = $2 AND voided_at IS NULL RETURNING id',
    [db.shopId, billId, why]);
  const bill = await billById(db, billId);
  if (!rows.length) throw httpError(409, 'บิลนี้ถูกยกเลิกไปแล้ว');
  if (!cancelOrders) return bill;
  const { rows: orders } = await db.query(
    `SELECT id, status FROM orders WHERE shop_id = $1 AND bill_id = $2 AND status IN ${IN_KITCHEN} ORDER BY id FOR UPDATE`, [db.shopId, billId]);
  await db.query(
    `UPDATE orders SET status = 'cancelled', updated_at = now() WHERE shop_id = $1 AND id = ANY($2::int[])`, [db.shopId, orders.map((o) => o.id)]);
  await returnStock(db, orders.filter((o) => o.status === 'new').map((o) => o.id), by);
  return { ...bill, kitchen_count: 0 };
}
