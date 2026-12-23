import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, newTable, order, patch, post, setStatus, tableRow } from './testing.js';

const ask = async (table, type) => (await post(`/tables/${table.token}/requests`, { type })).body;
const live = () => get('/admin/live');
const has = (list, x) => list.some((i) => i.id === x.id);

test('a new order is an alert until the back office acknowledges it, and the kitchen sees that', async () => {
  const table = await newTable('โต๊ะแจ้งเตือน');
  const [first, second] = [await order(table, 'น้ำเปล่า', 2), await order(table, 'ผัดไทย')];
  let { orders } = await live();
  assert.ok(has(orders, first) && has(orders, second));
  assert.equal(orders.find((o) => o.id === first.id).table_name, table.name);

  await post('/staff/orders/ack', { ids: [first.id] });
  ({ orders } = await live());
  assert.deepEqual([has(orders, first), has(orders, second)], [false, true]);
  const kitchen = (await get('/kitchen/live')).orders;
  assert.equal(kitchen.find((o) => o.id === first.id).acked, true);
  assert.equal(kitchen.find((o) => o.id === second.id).acked, false);

  // Started in the kitchen: nothing left to acknowledge in the back office.
  await setStatus(second, 'preparing');
  assert.equal(has((await live()).orders, second), false);
});

test('clearing the table takes its new orders out of the alerts', async () => {
  const table = await newTable('โต๊ะเคลียร์แล้ว');
  const o = await order(table, 'น้ำเปล่า');
  await post(`/admin/tables/${table.id}/clear`);
  assert.equal(has((await live()).orders, o), false);
});

test('acknowledging a call on one screen removes it from the other', async () => {
  const table = await newTable('โต๊ะเรียก');
  const [waiter, bill] = [await ask(table, 'waiter'), await ask(table, 'bill')];
  assert.ok(has((await live()).requests, waiter) && has((await get('/kitchen/live')).requests, bill));
  assert.equal((await live()).requests.find((r) => r.id === waiter.id).table_id, table.id);

  await patch(`/staff/requests/${waiter.id}`);
  await patch(`/staff/requests/${bill.id}`);
  assert.deepEqual([has((await live()).requests, waiter), has((await get('/kitchen/live')).requests, bill)], [false, false]);
});

test('a table keeps waiting for its bill after the request was acknowledged, until it pays or orders more', async () => {
  const table = await newTable('โต๊ะรอบิล');
  await order(table, 'น้ำเปล่า');
  const { id } = await ask(table, 'bill');
  await patch(`/staff/requests/${id}`);
  assert.ok((await tableRow(table.id)).bill_requested_at);

  // They change their mind and order more: the old request is over, and
  // asking again is a new alert.
  await order(table, 'น้ำเปล่า');
  assert.equal((await tableRow(table.id)).bill_requested_at, null);
  assert.deepEqual(await get(`/tables/${table.token}/requests`), []);
  assert.notEqual((await ask(table, 'bill')).id, id);
  assert.ok((await tableRow(table.id)).bill_requested_at);

  await post(`/admin/tables/${table.id}/checkout`, { method: 'cash' });
  assert.equal((await tableRow(table.id)).bill_requested_at, null);
  assert.deepEqual(await get(`/tables/${table.token}/requests`), []);
});

test('a table knows since when somebody has been sitting there', async () => {
  const table = await newTable('โต๊ะนั่งนาน');
  assert.equal((await tableRow(table.id)).seated_at, null);
  const call = await ask(table, 'waiter');
  const o = await order(table, 'น้ำเปล่า');
  assert.equal((await tableRow(table.id)).seated_at, call.created_at);
  await patch(`/staff/requests/${call.id}`);
  assert.equal((await tableRow(table.id)).seated_at, o.created_at);
  await post(`/admin/tables/${table.id}/checkout`, { method: 'cash' });
  assert.equal((await tableRow(table.id)).seated_at, null);
});
