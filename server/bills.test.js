import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, monthReport, newTable, order, post, setStatus, sql } from './testing.js';

const pay = async (table, body = {}) => post(`/admin/tables/${table.id}/checkout`, { method: 'cash', ...body });
const search = (params) => get(`/admin/bills?${new URLSearchParams(params)}`);
const ids = (found) => found.bills.map((b) => b.id);

test('cash: the money received is saved with the bill, and too little is refused', async () => {
  const table = await newTable('โต๊ะเงินสด');
  await order(table, 'ผัดไทย', 2); // 140
  const short = await pay(table, { cash_received: 100 });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /ขาดอีก 40 บาท/);
  assert.equal((await pay(table, { cash_received: 'abc' })).status, 400);

  const { body } = await pay(table, { cash_received: 500 });
  assert.equal(body.cash_received, 500);
  assert.equal((await get(`/admin/bills/${body.id}`)).cash_received, 500);

  await order(table, 'น้ำเปล่า');
  assert.equal((await pay(table, { method: 'promptpay', cash_received: 500 })).body.cash_received, null);
});

test('the bill history finds bills by number, table, dish and day', async () => {
  const [a, b] = [await newTable('ระเบียง 9'), await newTable('ห้อง 100%')];
  await order(a, 'ก๋วยเตี๋ยวต้มยำ');
  const first = (await pay(a)).body;
  await order(b, 'กาแฟเย็น', 2);
  const second = (await pay(b)).body;
  await sql(`UPDATE bills SET paid_at = '2026-03-31T18:30:00Z' WHERE id = $1`, [first.id]); // 01:30 on 1 April in Bangkok

  assert.deepEqual(ids(await search({ q: `#${String(second.bill_no).padStart(5, '0')}` })), [second.id]);
  assert.deepEqual(ids(await search({ q: 'ระเบียง' })), [first.id]);
  assert.deepEqual(ids(await search({ q: 'ต้มยำ' })), [first.id]);
  assert.deepEqual(ids(await search({ q: '100%' })), [second.id]);
  assert.deepEqual(ids(await search({ q: '%' })), [second.id], 'a % is a character here, not "anything"');
  assert.deepEqual(ids(await search({ q: 'ไม่มีเมนูนี้' })), []);
  assert.deepEqual(ids(await search({ from: '2026-04-01', to: '2026-04-01' })), [first.id]);
  assert.deepEqual(ids(await search({ to: '2026-03-31' })), []);

  const all = await search({});
  assert.deepEqual(ids(all).slice(0, 1), [second.id], 'newest first');
  assert.equal(all.summary.count, all.bills.length);
});

test('the history comes in pages, but its totals cover everything', async () => {
  const table = await newTable('โต๊ะหลายบิล');
  await sql(
    `INSERT INTO bills (shop_id, table_id, table_name, order_count, total, opened_at) SELECT 1, $1, 'หลายบิล', 1, 10, now() FROM generate_series(1, 45)`,
    [table.id],
  );
  const first = await search({ q: 'หลายบิล' });
  const next = await search({ q: 'หลายบิล', offset: first.bills.length });
  assert.equal(new Set([...ids(first), ...ids(next)]).size, 45);
  assert.deepEqual(first.summary, { count: 45, voided: 0, total: 450 });
});

test('a cancelled bill needs a reason, is no sale any more, and stays in the history', async () => {
  const table = await newTable('โต๊ะยกเลิกบิล');
  const cooking = await order(table, 'ข้าวผัด', 2); // 120
  await setStatus(cooking, 'preparing');
  const before = await monthReport();
  const { body: bill } = await pay(table);
  assert.equal((await monthReport()).totals.revenue, before.totals.revenue + 120);

  assert.equal((await post(`/admin/bills/${bill.id}/void`, { reason: '  ' })).status, 400);
  const { status, body } = await post(`/admin/bills/${bill.id}/void`, { reason: 'คิดเงินผิดโต๊ะ' });
  assert.equal(status, 200);
  assert.equal(body.void_reason, 'คิดเงินผิดโต๊ะ');
  assert.ok(body.voided_at);
  assert.equal((await post(`/admin/bills/${bill.id}/void`, { reason: 'อีกครั้ง' })).status, 409);
  assert.equal((await post('/admin/bills/999999/void', { reason: 'x' })).status, 404);

  const after = await monthReport();
  assert.deepEqual(after.totals, before.totals);
  assert.deepEqual(after.top, before.top);
  assert.deepEqual(after.payments, before.payments);
  assert.deepEqual(after.quick, before.quick);
  assert.deepEqual(after.outstanding, { orders: 0, tables: 0, total: 0 }, 'a cancelled bill is not owed either');
  assert.deepEqual(after.voided, { bills: before.voided.bills + 1, total: before.voided.total + 120 });

  const { bills: [found], summary } = await search({ q: `#${bill.bill_no}` });
  assert.equal(found.void_reason, 'คิดเงินผิดโต๊ะ');
  assert.deepEqual(summary, { count: 1, voided: 1, total: 0 });

  // The kitchen goes on unless the staff also cancelled the food.
  const ticket = (await get('/kitchen/orders')).find((o) => o.id === cooking.id);
  assert.equal(ticket.paid, false);
});

test('cancelling a bill can also take its food out of the kitchen', async () => {
  const table = await newTable('โต๊ะยกเลิกอาหาร');
  const served = await order(table, 'น้ำเปล่า');
  await setStatus(served, 'served');
  const cooking = await order(table, 'ผัดไทย');
  const { body: bill } = await pay(table);
  assert.equal((await get(`/admin/bills/${bill.id}`)).kitchen_count, 1);
  assert.equal((await post(`/admin/bills/${bill.id}/void`, { reason: 'ลูกค้าเปลี่ยนใจ', cancel_orders: true })).body.kitchen_count, 0);
  assert.equal((await get('/kitchen/orders')).some((o) => o.id === cooking.id), false);
  const [{ status }] = await sql('SELECT status FROM orders WHERE id = $1', [served.id]);
  assert.equal(status, 'served');
});
