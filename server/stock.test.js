// What a shop has in stock, and what dishes take from it.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { editLines, inPacks } from '../shared/stock.js';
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
const change = async (id, kind, qty, note, reason = 'ของเสีย') => post(`/admin/stock/${id}/moves`, { kind, qty, note, reason, seen: await left(id) });
const left = async (id) => (await get('/admin/stock')).find((i) => i.id === id)?.qty;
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
    ['count', -5, 50, '', 'owner'], ['out', -5, 55, 'แตก', 'owner'], ['in', 60, 60, '', 'owner'], ['start', 0, 0, '', 'owner'],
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

test('two orders at the same moment for the last one: one succeeds, one is refused, none is left', async () => {
  const water = await add('น้ำขวด', 'ขวด', 1, [['น้ำเปล่า', 1]]);
  const answers = await Promise.all([buy(['น้ำเปล่า', 1]), buy(['น้ำเปล่า', 1])]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409]);
  assert.equal(await left(water), 0);
  assert.equal((await get(`/tables/${table.token}/orders`)).length, 1);
});

test('an order cancelled twice at the same moment gives back once', async () => {
  const water = await add('น้ำขวด', 'ขวด', 10, [['น้ำเปล่า', 1]]);
  const mistake = await order(table, 'น้ำเปล่า', 3);
  await Promise.all([setStatus(mistake, 'cancelled'), setStatus(mistake, 'cancelled')]);
  assert.equal(await left(water), 10);
  assert.equal((await get(`/admin/stock/${water}/moves`)).filter((m) => m.kind === 'return').length, 1);
});

test('two tables that order the last of two things in another order: one gets it', async () => {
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
  assert.deepEqual((await get(`/admin/stock/${water}/moves`)).slice(0, 4).map((m) => [m.kind, m.change]), [['order', -2], ['return', 2], ['edit', 0], ['order', -2]]);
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

test('deleting a dish and retiring a thing in stock leave the orders alone', async () => {
  const { body: item } = await post('/admin/items', { name: 'ของลองขาย', price: 10 });
  dish['ของลองขาย'] = item.id;
  const things = [await add('ก', 'ชิ้น', 5, [['ของลองขาย', 1]]), await add('ข', 'ชิ้น', 5, [['ของลองขาย', 1]])];
  const { body } = await buy(['ของลองขาย', 2]);
  await del(`/admin/stock/${things[1]}`);
  await del(`/admin/items/${item.id}`);
  assert.equal((await setStatus(body, 'cancelled')).status, 200);
  assert.equal(await left(things[0]), 5);
  assert.equal((await retired()).find((i) => i.id === things[1]).qty, 5, 'also what is not used any more, for when it is again');
  assert.deepEqual(await sql('SELECT 1 FROM stock_uses WHERE menu_item_id = $1', [item.id]), []);
  const edit = (await get(`/admin/stock/${things[0]}/moves`)).find((m) => m.kind === 'edit');
  assert.deepEqual([edit.details, edit.by_name], [{ uses: [[{ name: 'ของลองขาย', group: '', choice: '', qty: 1 }], []] }, 'owner']);
});

const retired = () => get('/admin/stock?retired=1');
const PIECES = { name: 'ลูกชิ้น', unit: 'ชิ้น', pack_name: 'กล่อง', pack_size: 10 };

test('the unit stays what it is, and another size of the pack changes neither the amount nor the history', async () => {
  const id = await add('ลูกชิ้น', 'ชิ้น', 23, [], PIECES);
  await change(id, 'out', 19);
  const refused = await put(`/admin/stock/${id}`, { ...PIECES, unit: 'กรัม', pack_size: 4 });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /เปลี่ยนหน่วย "ชิ้น" ไม่ได้.*เพิ่มเป็นรายการใหม่/);

  const { status, body } = await put(`/admin/stock/${id}`, { ...PIECES, pack_size: 4 });
  assert.deepEqual([status, body.qty, body.unit, body.pack_size], [200, 4, 'ชิ้น', 4]);
  const moves = await get(`/admin/stock/${id}/moves`);
  assert.deepEqual(moves.map((m) => [m.kind, inPacks(m, m.change), inPacks(m, m.left_after)]), [
    ['edit', '0 ชิ้น', '1 กล่อง'], ['out', '-1 กล่อง 9 ชิ้น', '4 ชิ้น'], ['start', '2 กล่อง 3 ชิ้น', '2 กล่อง 3 ชิ้น'],
  ]);
  assert.ok(moves.every((m) => m.unit_estimated === false));
});

test('the unit can be corrected as long as there was never any of it', async () => {
  const id = await add('ผักชี', 'กก', 0);
  assert.equal((await put(`/admin/stock/${id}`, { name: 'ผักชี', unit: 'กำ' })).body.unit, 'กำ');
  await change(id, 'in', 3);
  await change(id, 'out', 3);
  assert.equal((await put(`/admin/stock/${id}`, { name: 'ผักชี', unit: 'กก.' })).status, 409, 'nothing left, but the history is in this unit');
  assert.equal((await get('/admin/stock'))[0].unit_locked, true);
});

test('when it last came in is said in the packs of that moment', async () => {
  const id = await add('ลูกชิ้น', 'ชิ้น', 0, [], PIECES);
  await change(id, 'in', 20);
  await put(`/admin/stock/${id}`, { ...PIECES, pack_size: 20 });
  const [item] = await get('/admin/stock');
  assert.equal(inPacks(item.last_in_units, item.last_in), '2 กล่อง');
});

test('the history says who changed the pack, the warning and the dishes, from what to what', async () => {
  const id = await add('ลูกชิ้น', 'ชิ้น', 20, [['ข้าวผัด', 2]], { ...PIECES, low_at: 5 });
  const uses = [{ menu_item_id: dish['ข้าวผัด'], qty: 3 }, { menu_item_id: dish['ผัดไทย'], qty: 1, option_group: MEAT, option_choice: 'กุ้ง' }];
  const edited = { ...PIECES, pack_size: 20, low_at: 8, uses, stops_sale: false };
  await put(`/admin/stock/${id}`, edited);
  await put(`/admin/stock/${id}`, { ...edited, name: 'ลูกชิ้นปลา' }); // nothing that the history tells
  const [edit, ...rest] = await get(`/admin/stock/${id}/moves`);
  assert.deepEqual([edit.kind, edit.by_name, edit.change, edit.left_after, rest.length], ['edit', 'owner', 0, 20, 1]);
  assert.ok(edit.created_at);
  assert.deepEqual(editLines(edit), [
    'หน่วยใหญ่: จาก 1 กล่อง = 10 ชิ้น เป็น 1 กล่อง = 20 ชิ้น', 'จุดเตือน: จาก 5 ชิ้น เป็น 8 ชิ้น', 'เมื่อของหมด: จาก ปิดขายเมนู เป็น แค่เตือน',
    'เมนูที่ใช้: จาก ข้าวผัด 2 ชิ้น เป็น ข้าวผัด 3 ชิ้น, ผัดไทย (กุ้ง) 1 ชิ้น',
  ]);
});

test('what is not used any more keeps its history, touches nothing, and can come back', async () => {
  const id = await add('น้ำขวด', 'ขวด', 1, [['น้ำเปล่า', 1]], { low_at: 5 });
  const low = async () => (await get('/admin/live')).low_stock;
  await order(table, 'น้ำเปล่า', 1);
  assert.deepEqual([(await seen('น้ำเปล่า')).available, await low()], [false, 1]);

  assert.equal((await del(`/admin/stock/${id}`)).status, 200);
  assert.deepEqual([await get('/admin/stock'), (await seen('น้ำเปล่า')).available, await low()], [[], true, 0]);
  assert.equal((await buy(['น้ำเปล่า', 3])).status, 201);
  const old = (await retired()).find((i) => i.id === id);
  assert.deepEqual([old.qty, old.uses.length], [0, 1]);
  for (const answer of [change(id, 'in', 5), put(`/admin/stock/${id}`, { name: 'น้ำขวด', unit: 'ขวด' }), del(`/admin/stock/${id}`)]) assert.equal((await answer).status, 409);

  assert.equal((await post(`/admin/stock/${id}/restore`)).status, 200);
  assert.equal((await post(`/admin/stock/${id}/restore`)).status, 409);
  assert.deepEqual([(await get('/admin/stock')).map((i) => i.id), await low()], [[id], 1]);
  assert.deepEqual((await get(`/admin/stock/${id}/moves`)).map((m) => [m.kind, m.change, m.by_name]), [
    ['restore', 0, 'owner'], ['retire', 0, 'owner'], ['order', -1, null], ['start', 1, 'owner'],
  ]);
});

test('a new thing may have the name of a retired one, which then needs another name to come back', async () => {
  const old = await add('Cola', 'ขวด', 1);
  await del(`/admin/stock/${old}`);
  const now = await add('cola', 'กระป๋อง', 2);
  const refused = await post(`/admin/stock/${old}/restore`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /เปลี่ยนชื่อรายการนั้นก่อน/);
  await put(`/admin/stock/${now}`, { name: 'Cola กระป๋อง', unit: 'กระป๋อง' });
  assert.equal((await post(`/admin/stock/${old}/restore`)).status, 200);
});

test('the same name saved twice at the same moment: one is kept', async () => {
  const twice = await Promise.all([1, 2].map(() => post('/admin/stock', { name: 'เกลือ', unit: 'ถุง' })));
  assert.deepEqual(twice.map((a) => a.status).sort(), [201, 409]);
  assert.match(twice.find((a) => a.status === 409).body.error, /มี "เกลือ" ในสต็อกอยู่แล้ว/);
});

test('taking something out needs a reason, and another reason a note; the history says both', async () => {
  const id = await add('ไข่', 'ฟอง', 10);
  for (const [reason, note, says] of [['', 'แตก', /เลือกเหตุผล/], [null, '', /เลือกเหตุผล/], ['หิว', 'แตก', /เลือกเหตุผล/], ['อื่นๆ', ' ', /ใส่หมายเหตุ/]]) {
    const { status, body } = await change(id, 'out', 1, note, reason);
    assert.equal(status, 400);
    assert.match(body.error, says);
  }
  assert.equal(await left(id), 10);
  assert.match((await change(id, 'out', 11)).body.error, /มีอยู่แค่ 10 ฟอง/);
  await change(id, 'out', 1, '', 'ใช้ในครัว');
  await change(id, 'out', 2, 'แจกเพื่อนบ้าน', 'อื่นๆ');
  await change(id, 'in', 5, '', 'ของเสีย'); // only asked when something goes out
  assert.deepEqual((await get(`/admin/stock/${id}/moves`)).map((m) => [m.kind, m.change, m.reason, m.note]), [
    ['in', 5, null, ''], ['out', -2, 'อื่นๆ', 'แจกเพื่อนบ้าน'], ['out', -1, 'ใช้ในครัว', ''], ['start', 10, null, ''],
  ]);
});

test('an order that came in while somebody counted is not undone: they hear of it and confirm', async () => {
  const id = await add('น้ำขวด', 'ขวด', 10, [['น้ำเปล่า', 1]]);
  const count = (seen) => post(`/admin/stock/${id}/moves`, { kind: 'count', qty: 9, seen });
  await order(table, 'น้ำเปล่า', 3);
  const refused = await count(10);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /ยอดเปลี่ยนจาก 10 ขวด เป็น 7 ขวด/);
  assert.equal(refused.body.item.qty, 7);
  assert.equal((await count()).status, 409, 'without saying what was seen');
  assert.equal(await left(id), 7);
  assert.equal((await count(refused.body.item.qty)).status, 200);
  assert.equal(await left(id), 9);
});

const choiceNames = (item) => item.options[0].choices.map((c) => c.name);
const dishNow = async (name) => (await get('/admin/menu')).items.find((i) => i.name === name);
// A dish with one group where something must be chosen.
async function dishOf(name, ...choices) {
  const { body } = await post('/admin/items', { name, price: 50, options: [{ name: 'เนื้อ', required: true, max: 1, choices: choices.map((c) => ({ name: c })) }] });
  dish[name] = body.id;
  return body;
}

test('when the shrimp is out, pork can still be ordered; when nothing is left to choose, the dish is sold out', async () => {
  const noodles = await dishOf('บะหมี่', 'หมูแดง', 'กุ้ง');
  const pork = await add('หมูแดง', 'ชิ้น', 5, [['บะหมี่', 5, 'เนื้อ', 'หมูแดง']]);
  await add('กุ้ง', 'ตัว', 0, [['บะหมี่', 1, 'เนื้อ', 'กุ้ง']]);
  const menu = await seen('บะหมี่');
  assert.deepEqual([menu.available, menu.options[0].choices.map((c) => !!c.out)], [true, [false, true]]);
  assert.equal((await buy(['บะหมี่', 1, { 0: [1] }])).status, 409);
  assert.equal((await buy(['บะหมี่', 1, { 0: [0] }])).status, 201);
  assert.equal(await left(pork), 0);
  assert.deepEqual([(await seen('บะหมี่')).available, (await dishNow('บะหมี่')).left], [false, 0]);

  // Nobody has to choose here, so the dish goes without.
  await put(`/admin/items/${noodles.id}`, { ...noodles, options: [{ ...noodles.options[0], required: false }] });
  assert.equal((await seen('บะหมี่')).available, true);
  await del(`/admin/items/${noodles.id}`);
});

test('a choice that is renamed or moved still takes from the same thing', async () => {
  const made = await dishOf('บะหมี่', 'หมูแดง', 'กุ้ง');
  const shrimp = await add('กุ้ง', 'ตัว', 10, [['บะหมี่', 2, 'เนื้อ', 'กุ้ง']]);
  const [group] = made.options;
  const [pork, prawn] = group.choices;
  const save = (...choices) => put(`/admin/items/${made.id}`, { ...made, options: [{ ...group, name: 'ใส่อะไร', choices }] });
  await save({ ...prawn, name: 'กุ้งแม่น้ำ' }, { ...pork, name: 'กุ้ง' }); // and now another one has the old name
  assert.equal((await buy(['บะหมี่', 1, { 0: [1] }])).status, 201);
  assert.equal(await left(shrimp), 10);
  assert.equal((await buy(['บะหมี่', 1, { 0: [0] }])).status, 201);
  assert.equal(await left(shrimp), 8);
  const [{ uses: [use] }] = await get('/admin/stock');
  assert.deepEqual([use.option_group, use.option_choice, use.choice_gone], ['ใส่อะไร', 'กุ้งแม่น้ำ', false]);

  // Deleted: it is said, can be kept as it is, and not be chosen again.
  await save(pork);
  const [item] = await get('/admin/stock');
  assert.equal(item.uses[0].choice_gone, true);
  assert.equal((await put(`/admin/stock/${shrimp}`, item)).status, 200);
  assert.equal((await put(`/admin/stock/${await add('ปู', 'ตัว', 1)}`, { ...item, name: 'ปู' })).status, 409);
  assert.equal((await buy(['บะหมี่', 1, { 0: [0] }])).status, 201);
  assert.equal(await left(shrimp), 8);
  await del(`/admin/items/${made.id}`);
});

test('the id of a choice comes from the server, and pages without ids keep the one they mean', async () => {
  const made = await dishOf('บะหมี่', 'หมูแดง', 'กุ้ง');
  const ids = async () => (await dishNow('บะหมี่')).options[0].choices.map((c) => c.id);
  const before = await ids();
  assert.equal(new Set(before).size, 2);
  const save = (choices) => put(`/admin/items/${made.id}`, { ...made, options: [{ ...made.options[0], choices }] });
  await save([{ name: 'กุ้ง' }, { name: 'หมูแดง' }]);
  assert.deepEqual(await ids(), [before[1], before[0]]);
  await save([{ name: 'ก', id: before[0] }, { name: 'ข', id: before[0] }, { name: 'ค', id: 'made-up' }]);
  const after = await ids();
  assert.equal(after[0], before[0]);
  assert.equal(new Set([...after, ...before, 'made-up']).size, 5);
  assert.deepEqual(choiceNames(await dishNow('บะหมี่')), ['ก', 'ข', 'ค']);
  await del(`/admin/items/${made.id}`);
});
