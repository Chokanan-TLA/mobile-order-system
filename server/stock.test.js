// Counting how many of a dish are left.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { del, get, newTable, order, patch, post, put, setStatus, sql } from './testing.js';

let table;
let water; // ids of dishes
let tea;
beforeEach(async () => {
  table = await newTable('โต๊ะสต็อก');
  const { items } = await get('/admin/menu');
  [water, tea] = ['น้ำเปล่า', 'ชาไทยเย็น'].map((name) => items.find((i) => i.name === name).id);
  for (const id of [water, tea]) await del(`/admin/stock/${id}`);
});

const change = (id, kind, qty, note) => post(`/admin/stock/${id}/moves`, { kind, qty, note });
const left = async (id) => (await get('/admin/stock')).find((i) => i.id === id).stock;
const seen = async (id) => (await get(`/tables/${table.token}/menu`)).items.find((i) => i.id === id);
const buy = (...items) => post('/orders', { tableToken: table.token, items: items.map(([menuItemId, qty]) => ({ menuItemId, qty, choices: { 0: [0], 1: [0] } })) });

test('a dish that is not counted sells without end', async () => {
  assert.equal(await left(water), null);
  await order(table, 'น้ำเปล่า', 99);
  assert.equal(await left(water), null);
  const { available, left: shown, stock } = await seen(water);
  assert.deepEqual([available, shown, stock], [true, null, undefined]);
});

test('goods come in, go out and are counted again, and the history says who did it', async () => {
  for (const kind of ['in', 'out']) assert.equal((await change(water, kind, 1)).status, 409, 'not counted yet');
  assert.deepEqual((await change(water, 'count', '20')).body, { id: water, stock: 20 });
  await change(water, 'in', '1,000');
  await change(water, 'out', 5, ' แตก ');
  assert.equal((await change(water, 'count', 1010)).body.stock, 1010);
  const moves = await get(`/admin/stock/${water}/moves`);
  assert.deepEqual(moves.slice(0, 4).map((m) => [m.kind, m.change, m.left_after, m.note, m.by_name]), [
    ['count', -5, 1010, '', 'owner'], ['out', -5, 1015, 'แตก', 'owner'], ['in', 1000, 1020, '', 'owner'], ['count', 20, 20, '', 'owner'],
  ]);
  for (const [kind, qty] of [['in', 0], ['in', -1], ['in', 1.5], ['in', ''], ['in', 99_999], ['out', 1011], ['count', 'x'], ['count', undefined], ['order', 1], ['', 1]]) {
    assert.equal((await change(water, kind, qty)).status, 400, `${kind} ${qty}`);
  }
  assert.equal(await left(water), 1010);
});

test('ordering takes from the stock, and nobody can order more than there is', async () => {
  await change(water, 'count', 3);
  await change(tea, 'count', 5);
  const refused = await buy([tea, 2], [water, 2], [water, 2]); // two lines of one dish count together
  assert.deepEqual([refused.status, refused.body.error], [409, 'น้ำเปล่า เหลือแค่ 3 กรุณาลดจำนวน']);
  assert.deepEqual([await left(tea), await left(water)], [5, 3], 'nothing of a refused order is taken');
  assert.deepEqual((await get(`/tables/${table.token}/orders`)), []);

  const { body } = await buy([tea, 2], [water, 2], [water, 1]);
  assert.deepEqual([await left(tea), await left(water)], [3, 0]);
  const [move] = await get(`/admin/stock/${water}/moves`);
  assert.deepEqual([move.kind, move.change, move.left_after, move.order_no], ['order', -3, 0, body.order_no]);
  assert.equal((await buy([water, 1])).body.error, 'น้ำเปล่า หมดชั่วคราว');
});

test('two tables that order the last one at the same moment: one gets it', async () => {
  await change(water, 'count', 1);
  await change(tea, 'count', 1);
  const answers = await Promise.all([buy([water, 1], [tea, 1]), buy([tea, 1], [water, 1]), buy([water, 1])]);
  assert.equal(answers.filter((a) => a.status === 201).length, 1);
  assert.ok(answers.every((a) => [201, 409].includes(a.status)));
  assert.equal(await left(water), 0);
});

test('sold out by itself, and back when goods come in; the switch of the staff stays what it was', async () => {
  await change(water, 'count', 11);
  assert.equal((await seen(water)).left, null, 'only said when there are few');
  await order(table, 'น้ำเปล่า', 1);
  assert.equal((await seen(water)).left, 10);
  await order(table, 'น้ำเปล่า', 10);
  assert.equal((await seen(water)).available, false);
  assert.equal((await get('/admin/menu')).items.find((i) => i.id === water).available, true);
  await change(water, 'in', 4);
  assert.equal((await seen(water)).available, true);

  await patch(`/admin/items/${water}/available`, { available: false });
  assert.equal((await seen(water)).available, false);
  assert.equal((await buy([water, 1])).status, 409);
  await patch(`/admin/items/${water}/available`, { available: true });
  assert.equal(await left(water), 4);
});

test('an order that is cancelled before the kitchen starts gives back what it took, once', async () => {
  await change(water, 'count', 10);
  const mistake = await order(table, 'น้ำเปล่า', 2);
  await setStatus(mistake, 'cancelled');
  assert.equal(await left(water), 10);
  assert.equal((await setStatus(mistake, 'cancelled')).status, 409);
  assert.equal(await left(water), 10);

  const made = await order(table, 'น้ำเปล่า', 3);
  await setStatus(made, 'preparing');
  await setStatus(made, 'cancelled');
  assert.equal(await left(water), 7, 'what the kitchen made is gone');
  assert.deepEqual((await get(`/admin/stock/${water}/moves`)).slice(0, 3).map((m) => [m.kind, m.change]), [['order', -3], ['return', 2], ['order', -2]]);
});

test('clearing a table and cancelling a bill give back what was not started, paying keeps it', async () => {
  await change(water, 'count', 20);
  const served = async () => setStatus(await order(table, 'น้ำเปล่า', 1), 'served');
  await served();
  await order(table, 'น้ำเปล่า', 2);
  await order(table, 'น้ำเปล่า', 4);
  assert.equal(await left(water), 13);
  await post(`/admin/tables/${table.id}/clear`);
  assert.equal(await left(water), 19);

  const paid = async () => { await served(); await order(table, 'น้ำเปล่า', 5); return (await post(`/admin/tables/${table.id}/checkout`)).body; };
  const first = await paid();
  assert.equal(first.not_started_ids, undefined);
  assert.equal(await left(water), 13);
  await post(`/admin/bills/${first.id}/void`, { reason: 'คิดผิด', cancel_orders: false });
  assert.equal(await left(water), 13, 'the kitchen still makes them');
  const second = await paid();
  await post(`/admin/bills/${second.id}/void`, { reason: 'คิดผิด', cancel_orders: true });
  assert.equal(await left(water), 12);
});

test('an order cancelled after its dish is no longer counted changes nothing', async () => {
  await change(water, 'count', 5);
  const mistake = await order(table, 'น้ำเปล่า', 2);
  await del(`/admin/stock/${water}`);
  assert.equal((await setStatus(mistake, 'cancelled')).status, 200);
  assert.equal(await left(water), null);
});

test('the back office hears what is running out', async () => {
  const low = async () => (await get('/admin/live')).low_stock;
  const before = await low();
  await change(water, 'count', 6); // warns at 5 unless the shop says otherwise
  assert.equal(await low(), before);
  await order(table, 'น้ำเปล่า', 1);
  assert.equal(await low(), before + 1);
  assert.equal((await put(`/admin/stock/${water}`, { low_at: 2 })).body.low_at, 2);
  assert.equal(await low(), before);
  for (const lowAt of ['', -1, 'x', 1.5]) assert.equal((await put(`/admin/stock/${water}`, { low_at: lowAt })).status, 400);
  await del(`/admin/stock/${water}`);
  assert.equal((await put(`/admin/stock/${water}`, { low_at: 2 })).status, 409);
});

test('deleting a dish deletes its stock, and its orders stay', async () => {
  const { body: item } = await post('/admin/items', { name: 'ของลองขาย', price: 10 });
  await change(item.id, 'count', 5);
  const { body } = await buy([item.id, 2]);
  assert.equal((await del(`/admin/items/${item.id}`)).status, 200);
  assert.deepEqual(await sql('SELECT 1 FROM stock_moves WHERE menu_item_id = $1', [item.id]), []);
  assert.equal((await setStatus(body, 'cancelled')).status, 200);
});
