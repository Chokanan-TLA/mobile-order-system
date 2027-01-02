// What a shop has in stock, and what dishes take from it.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { del, get, newTable, order, patch, post, put, setStatus, sql } from './testing.js';

let table;
let dish; // { name: id }
beforeEach(async () => {
  table = await newTable('โต๊ะสต็อก');
  dish = Object.fromEntries((await get('/admin/menu')).items.map((i) => [i.name, i.id]));
  for (const { id } of await get('/admin/stock')) await del(`/admin/stock/${id}`);
});

const add = async (name, unit, qty, uses = [], more = {}) => {
  const { status, body } = await post('/admin/stock', {
    name, unit, qty, uses: uses.map(([d, n, group = '', choice = '']) => ({ menu_item_id: dish[d], qty: n, option_group: group, option_choice: choice })), ...more,
  });
  assert.equal(status, 201, body.error);
  return body.id;
};
const change = (id, kind, qty, note) => post(`/admin/stock/${id}/moves`, { kind, qty, note });
const left = async (id) => (await get('/admin/stock')).find((i) => i.id === id).qty;
const seen = async (name) => (await get(`/tables/${table.token}/menu`)).items.find((i) => i.name === name);
const buy = (...items) => post('/orders', { tableToken: table.token, items: items.map(([name, qty, choices = { 0: [0], 1: [0] }]) => ({ menuItemId: dish[name], qty, choices })) });
const MEAT = 'เลือกเนื้อสัตว์';

test('beer comes in by the case and goes by the bottle, and the history says who did it', async () => {
  const beer = await add('เบียร์', 'ขวด', 0, [], { pack_name: 'ลัง', pack_size: '12', low_at: 12, category: 'เครื่องดื่ม' });
  await change(beer, 'in', 60);
  await change(beer, 'out', '5', ' แตก ');
  await change(beer, 'count', 50);
  const [item] = await get('/admin/stock');
  assert.deepEqual([item.qty, item.pack_name, item.pack_size, item.low_at, item.last_in, item.category], [50, 'ลัง', 12, 12, 60, 'เครื่องดื่ม']);
  assert.deepEqual((await get(`/admin/stock/${beer}/moves`)).map((m) => [m.kind, m.change, m.left_after, m.note, m.by_name]), [
    ['count', -5, 50, '', 'owner'], ['out', -5, 55, 'แตก', 'owner'], ['in', 60, 60, '', 'owner'], ['count', 0, 0, '', 'owner'],
  ]);
  for (const [kind, qty] of [['in', 0], ['in', -1], ['in', ''], ['in', 9_999_999], ['out', 51], ['count', 'x'], ['order', 1], ['', 1]]) {
    assert.equal((await change(beer, kind, qty)).status, 400, `${kind} ${qty}`);
  }
  assert.equal(await left(beer), 50);
});

test('a plate takes all it is made of, in parts of a unit too, and what was chosen', async () => {
  const chilli = await add('พริก', 'กรัม', 100, [['ข้าวกะเพรา', 12.5], ['ก๋วยเตี๋ยวต้มยำ', 5]]);
  const pork = await add('หมู', 'กก.', 1, [['ข้าวกะเพรา', 0.1, MEAT, 'หมู'], ['ข้าวผัด', 0.1, MEAT, 'หมู']]);
  const shrimp = await add('กุ้ง', 'ตัว', 10, [['ข้าวกะเพรา', 4, MEAT, 'กุ้ง']]);
  const fishSauce = await add('น้ำปลา', 'ขวด', 3);
  assert.equal((await buy(['ข้าวกะเพรา', 3], ['ข้าวกะเพรา', 1, { 0: [2], 1: [0] }], ['ข้าวผัด', 4])).status, 201);
  assert.deepEqual([await left(chilli), await left(pork), await left(shrimp), await left(fishSauce)], [50, 0.3, 6, 3]);
  assert.equal((await buy(['ข้าวผัด', 3])).status, 201, '0.3 is enough for three times 0.1');
  assert.equal(await left(pork), 0);
});

test('nobody can order more than there is, and nothing of a refused order is taken', async () => {
  const water = await add('น้ำขวด', 'ขวด', 3, [['น้ำเปล่า', 1]]);
  const tea = await add('ชา', 'กรัม', 100, [['ชาไทยเย็น', 10]]);
  const refusal = async (...items) => { const { status, body } = await buy(...items); assert.equal(status, 409); return body.error; };
  assert.equal(await refusal(['ชาไทยเย็น', 1], ['น้ำเปล่า', 2], ['น้ำเปล่า', 2]), 'น้ำเปล่า เหลือแค่ 3 กรุณาลดจำนวน');
  assert.deepEqual([await left(tea), await left(water)], [100, 3]);
  assert.deepEqual(await get(`/tables/${table.token}/orders`), []);

  const { body } = await buy(['น้ำเปล่า', 2], ['น้ำเปล่า', 1]);
  const [move] = await get(`/admin/stock/${water}/moves`);
  assert.deepEqual([move.kind, move.change, move.left_after, move.order_no], ['order', -3, 0, body.order_no]);
  assert.equal(await refusal(['น้ำเปล่า', 1]), 'น้ำเปล่า หมดชั่วคราว');

  await add('ไข่', 'ฟอง', 3, [['ข้าวผัด', 2], ['ผัดไทย', 2]]);
  assert.equal(await refusal(['ข้าวผัด', 1], ['ผัดไทย', 1]), 'ข้าวผัด และ ผัดไทย เหลือไม่พอ กรุณาลดจำนวน');
  await add('กุ้งสด', 'ตัว', 0, [['ผัดไทย', 3, MEAT, 'กุ้ง']]);
  assert.equal(await refusal(['ผัดไทย', 1, { 0: [2] }]), 'ผัดไทย (กุ้ง) หมดชั่วคราว');
});

test('two tables that order the last one at the same moment: one gets it', async () => {
  const water = await add('น้ำขวด', 'ขวด', 1, [['น้ำเปล่า', 1]]);
  await add('ชา', 'แก้ว', 1, [['ชาไทยเย็น', 1]]);
  const answers = await Promise.all([buy(['น้ำเปล่า', 1], ['ชาไทยเย็น', 1]), buy(['ชาไทยเย็น', 1], ['น้ำเปล่า', 1]), buy(['น้ำเปล่า', 1])]);
  assert.equal(answers.filter((a) => a.status === 201).length, 1);
  assert.ok(answers.every((a) => [201, 409].includes(a.status)));
  assert.equal(await left(water), 0);
});

test('customers see what is sold out and how few are left; the switch of the staff stays what it was', async () => {
  const water = await add('น้ำขวด', 'ขวด', 11, [['น้ำเปล่า', 1]]);
  assert.equal((await seen('น้ำเปล่า')).left, null, 'only said when there are few');
  await order(table, 'น้ำเปล่า', 1);
  assert.equal((await seen('น้ำเปล่า')).left, 10);
  await order(table, 'น้ำเปล่า', 10);
  assert.equal((await seen('น้ำเปล่า')).available, false);
  const item = (await get('/admin/menu')).items.find((i) => i.name === 'น้ำเปล่า');
  assert.deepEqual([item.available, item.left], [true, 0]);
  await change(water, 'in', 4);
  assert.equal((await seen('น้ำเปล่า')).available, true);
  await patch(`/admin/items/${item.id}/available`, { available: false });
  assert.equal((await seen('น้ำเปล่า')).available, false);
  await patch(`/admin/items/${item.id}/available`, { available: true });

  await add('กุ้งสด', 'ตัว', 2, [['ผัดไทย', 3, MEAT, 'กุ้ง']]);
  const padThai = await seen('ผัดไทย');
  assert.deepEqual([padThai.available, padThai.left], [true, null]);
  assert.deepEqual(padThai.options[0].choices.filter((c) => c.out).map((c) => c.name), ['กุ้ง']);
});

test('what does not stop the sale is only counted, also below zero', async () => {
  const chilli = await add('พริก', 'กรัม', 10, [['ข้าวผัด', 8]], { stops_sale: false });
  assert.equal((await buy(['ข้าวผัด', 2])).status, 201);
  assert.equal(await left(chilli), -6);
  const { available, left: shown } = await seen('ข้าวผัด');
  assert.deepEqual([available, shown], [true, null]);
  assert.equal((await change(chilli, 'out', 1)).status, 400);
  assert.equal((await change(chilli, 'count', 200)).body.qty, 200);
});

test('an order that is cancelled before the kitchen starts gives back what it took, once', async () => {
  const water = await add('น้ำขวด', 'ขวด', 10, [['น้ำเปล่า', 1]]);
  const mistake = await order(table, 'น้ำเปล่า', 2);
  await put(`/admin/stock/${water}`, { name: 'น้ำขวด', unit: 'ขวด', uses: [{ menu_item_id: dish['น้ำเปล่า'], qty: 2 }] });
  await setStatus(mistake, 'cancelled');
  assert.equal(await left(water), 10, 'what it took then, not what it would take now');
  assert.equal((await setStatus(mistake, 'cancelled')).status, 409);
  assert.equal(await left(water), 10);

  const made = await order(table, 'น้ำเปล่า', 1);
  await setStatus(made, 'preparing');
  await setStatus(made, 'cancelled');
  assert.equal(await left(water), 8, 'what the kitchen made is gone');
  assert.deepEqual((await get(`/admin/stock/${water}/moves`)).slice(0, 3).map((m) => [m.kind, m.change]), [['order', -2], ['return', 2], ['order', -2]]);
});

test('clearing a table and cancelling a bill give back what was not started, paying keeps it', async () => {
  const water = await add('น้ำขวด', 'ขวด', 20, [['น้ำเปล่า', 1]]);
  const served = async () => setStatus(await order(table, 'น้ำเปล่า', 1), 'served');
  await served();
  await order(table, 'น้ำเปล่า', 2);
  await order(table, 'น้ำเปล่า', 4);
  await post(`/admin/tables/${table.id}/clear`);
  assert.equal(await left(water), 19);

  const paid = async () => { await served(); await order(table, 'น้ำเปล่า', 5); return (await post(`/admin/tables/${table.id}/checkout`)).body; };
  const first = await paid();
  assert.equal(first.not_started_ids, undefined);
  await post(`/admin/bills/${first.id}/void`, { reason: 'คิดผิด', cancel_orders: false });
  assert.equal(await left(water), 13, 'the kitchen still makes them');
  const second = await paid();
  await post(`/admin/bills/${second.id}/void`, { reason: 'คิดผิด', cancel_orders: true });
  assert.equal(await left(water), 12);
});

test('what is wrong is refused, and nothing half is saved', async () => {
  await add('ปลา', 'ตัว', 4);
  const good = { name: 'ปลานิล', unit: 'ตัว', qty: 1, uses: [] };
  const use = { menu_item_id: dish['ผัดไทย'], qty: 1 };
  for (const [wrong, status] of [[{ name: ' ' }, 400], [{ unit: '' }, 400], [{ pack_name: 'ลัง' }, 400], [{ pack_size: 12 }, 400], [{ qty: -1 }, 400], [{ low_at: 'x' }, 400],
    [{ uses: [{ ...use, qty: 0 }] }, 400], [{ uses: [use, use] }, 400], [{ uses: [{ ...use, menu_item_id: 999999 }] }, 404], [{ name: 'ปลา' }, 409]]) {
    assert.equal((await post('/admin/stock', { ...good, ...wrong })).status, status, JSON.stringify(wrong));
  }
  assert.deepEqual((await get('/admin/stock')).map((i) => i.name), ['ปลา']);
});

test('the back office hears what is running out', async () => {
  const low = async () => (await get('/admin/live')).low_stock;
  const water = await add('น้ำขวด', 'ขวด', 6, [['น้ำเปล่า', 1]], { low_at: 5 });
  assert.equal(await low(), 0);
  await order(table, 'น้ำเปล่า', 1);
  assert.equal(await low(), 1);
  await put(`/admin/stock/${water}`, { name: 'น้ำขวด', unit: 'ขวด' });
  assert.equal(await low(), 0);
});

test('deleting a dish or a thing in stock leaves the orders alone', async () => {
  const { body: item } = await post('/admin/items', { name: 'ของลองขาย', price: 10 });
  dish['ของลองขาย'] = item.id;
  const things = [await add('ก', 'ชิ้น', 5, [['ของลองขาย', 1]]), await add('ข', 'ชิ้น', 5, [['ของลองขาย', 1]])];
  const { body } = await buy(['ของลองขาย', 2]);
  await del(`/admin/items/${item.id}`);
  await del(`/admin/stock/${things[1]}`);
  assert.equal((await setStatus(body, 'cancelled')).status, 200);
  assert.equal(await left(things[0]), 5);
  assert.deepEqual(await sql('SELECT 1 FROM stock_uses'), []);
});
