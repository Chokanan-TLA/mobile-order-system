import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, monthReport, newTable, order, post, setStatus, sql, tableRow } from './testing.js';
import { linkOldBills } from './schema.js';

const DAY = 24 * 3600e3;
const inKitchen = async (o) => (await get('/kitchen/orders')).some((x) => x.id === o.id);

test('sales count paid bills only, on the day they were paid', async () => {
  const table = await newTable('โต๊ะยอดขาย');
  const o = await order(table, 'น้ำเปล่า', 2); // 30 baht
  await setStatus(o, 'served');

  // Ordered (even served) but not paid: no sale yet, shown as outstanding.
  let report = await monthReport();
  assert.deepEqual(report.totals, { bills: 0, revenue: 0 });
  assert.deepEqual(report.buckets, []);
  assert.deepEqual(report.top, []);
  assert.equal(report.quick.today, 0);
  assert.deepEqual(report.outstanding, { orders: 1, tables: 1, total: 30 });

  // Ordered 40 days ago, paid today: a sale of today, not of that month.
  const orderedAt = new Date(Date.now() - 40 * DAY);
  await sql('UPDATE tables SET session_started_at = $1 WHERE id = $2', [new Date(orderedAt - DAY), table.id]);
  await sql('UPDATE orders SET created_at = $1 WHERE id = $2', [orderedAt, o.id]);
  await post(`/admin/tables/${table.id}/checkout`, { method: 'promptpay' });

  report = await monthReport();
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  assert.deepEqual(report.totals, { bills: 1, revenue: 30 });
  assert.deepEqual(report.buckets, [{ period: today, bills: 1, revenue: 30 }]);
  assert.deepEqual(report.top, [{ name: 'น้ำเปล่า', qty: 2, revenue: 30 }]);
  assert.deepEqual(report.payments, [{ method: 'promptpay', bills: 1, total: 30 }]);
  assert.deepEqual(report.quick, { today: 30, this_month: 30, this_year: 30 });
  assert.deepEqual(report.outstanding, { orders: 0, tables: 0, total: 0 });
  assert.equal((await monthReport(orderedAt)).totals.revenue, 0);
});

test('clearing a table cancels its unpaid orders: gone from the kitchen, never a sale', async () => {
  const table = await newTable('โต๊ะเคลียร์');
  const served = await order(table, 'น้ำเปล่า', 1); // 15
  await setStatus(served, 'served');
  const cooking = await order(table, 'ข้าวผัด', 2); // 120
  await setStatus(cooking, 'preparing');
  await post(`/tables/${table.token}/requests`, { type: 'bill' });

  // The confirm dialog shows what is still in the kitchen.
  const before = await tableRow(table.id);
  assert.equal(before.order_count, 2);
  assert.equal(before.bill_total, 135);
  assert.equal(before.kitchen_count, 1);
  assert.equal(before.kitchen_total, 120);

  const sales = (await monthReport()).totals.revenue;
  const { body } = await post(`/admin/tables/${table.id}/clear`);
  assert.equal(body.cancelled_orders, 2);
  assert.equal(body.cancelled_total, 135);

  assert.equal(await inKitchen(cooking), false);
  assert.equal((await tableRow(table.id)).bill_total, 0);
  assert.equal((await tableRow(table.id)).bill_requested_at, null);
  assert.deepEqual((await sql('SELECT DISTINCT status FROM orders WHERE table_id = $1', [table.id])), [{ status: 'cancelled' }]);
  const report = await monthReport();
  assert.equal(report.totals.revenue, sales);
  assert.equal(report.outstanding.total, 0);

  // A kitchen screen that has not refreshed yet cannot bring the order back.
  const refused = await setStatus(cooking, 'ready');
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, new RegExp(`#${cooking.order_no} `));
  assert.equal(await inKitchen(cooking), false);
});

test('a paid order that is not served yet stays in the kitchen when the table is cleared', async () => {
  const table = await newTable('โต๊ะจ่ายก่อน');
  const paid = await order(table, 'ผัดไทย');
  await post(`/admin/tables/${table.id}/checkout`, { method: 'cash' });
  assert.equal(await inKitchen(paid), true);

  const next = await order(table, 'น้ำเปล่า'); // the next customers, who then leave
  await post(`/admin/tables/${table.id}/clear`);
  assert.equal(await inKitchen(next), false);
  assert.equal(await inKitchen(paid), true);
  assert.equal((await setStatus(paid, 'served')).status, 200);
});

test('an order that arrives while staff confirm is not billed or cancelled unseen', async () => {
  const table = await newTable('โต๊ะชนกัน');
  await order(table, 'น้ำเปล่า'); // staff see 15 baht
  const late = await order(table, 'น้ำเปล่า', 2); // and this comes in before they confirm

  const paid = await post(`/admin/tables/${table.id}/checkout`, { method: 'cash', total: 15 });
  assert.equal(paid.status, 409);
  assert.match(paid.body.error, /45 บาท/);
  assert.equal((await post(`/admin/tables/${table.id}/clear`, { total: 15 })).status, 409);
  assert.equal(await inKitchen(late), true);

  assert.equal((await post(`/admin/tables/${table.id}/checkout`, { method: 'cash', total: 45 })).body.total, 45);
});

test('orders and bills count on from the last one, and everybody sees the same number', async () => {
  const table = await newTable('โต๊ะเลขที่');
  const first = await order(table, 'น้ำเปล่า');
  const second = await order(table, 'ผัดไทย');
  assert.equal(second.order_no, first.order_no + 1);
  const mine = (orders) => orders.filter((o) => o.table_id === table.id).map((o) => o.order_no).sort((a, b) => a - b);
  for (const path of [`/tables/${table.token}/live`, '/kitchen/live', '/admin/live']) {
    assert.deepEqual(mine((await get(path)).orders), [first.order_no, second.order_no], path);
  }

  const { body: bill } = await post(`/admin/tables/${table.id}/checkout`);
  await order(table, 'น้ำเปล่า');
  const { body: next } = await post(`/admin/tables/${table.id}/checkout`);
  assert.equal(next.bill_no, bill.bill_no + 1);
  assert.equal((await get(`/admin/bills/${bill.id}`)).bill_no, bill.bill_no);
  const { body: nothing } = await post(`/admin/tables/${table.id}/checkout`);
  assert.equal(nothing.bill_no, null, 'a table that ordered nothing gets no bill, so no number either');
});

test('clearing a table is all or nothing', async () => {
  const table = await newTable('โต๊ะพลาด');
  const o = await order(table, 'น้ำเปล่า');
  await post(`/tables/${table.token}/requests`, { type: 'waiter' });
  const { session_started_at } = await tableRow(table.id);

  // Make the last step (closing the table's calls) fail.
  await sql(`CREATE FUNCTION fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$ LANGUAGE plpgsql`);
  await sql('CREATE TRIGGER fail BEFORE UPDATE ON service_requests FOR EACH ROW EXECUTE FUNCTION fail()');
  const { status } = await post(`/admin/tables/${table.id}/clear`);
  await sql('DROP TRIGGER fail ON service_requests');

  assert.equal(status, 500);
  assert.equal(await inKitchen(o), true, 'the order must not be cancelled when the table was not cleared');
  assert.equal((await tableRow(table.id)).session_started_at, session_started_at);

  // Without the failure the same button works.
  assert.equal((await post(`/admin/tables/${table.id}/clear`)).body.cancelled_orders, 1);
  assert.equal(await inKitchen(o), false);
});

test('data from before this version: old bills get their orders, left-over orders are not sales', async () => {
  const table = await newTable('โต๊ะเก่า');
  const billed = await order(table, 'ชาไทยเย็น');
  const paidBefore = (await monthReport()).totals.revenue;
  await post(`/admin/tables/${table.id}/checkout`);
  await sql('UPDATE orders SET bill_id = NULL WHERE id = $1', [billed.id]); // as the old version saved it
  const leftOver = await order(table, 'ข้าวผัด'); // table cleared the old way: only a new visit was started
  await sql('UPDATE tables SET session_started_at = clock_timestamp() WHERE id = $1', [table.id]);

  await linkOldBills({ query: async (text) => ({ rows: await sql(text) }) });

  assert.equal((await sql('SELECT bill_id FROM orders WHERE id = $1', [billed.id]))[0].bill_id !== null, true);
  assert.equal(await inKitchen(leftOver), false, 'orders of a cleared table must not stay in the kitchen');
  const report = await monthReport();
  assert.equal(report.totals.revenue, paidBefore + billed.total);
  assert.equal(report.outstanding.total, 0);
  assert.deepEqual(report.unbilled, { orders: 1, total: leftOver.total });
});
