import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base, get, newTable, post, put, sql } from './testing.js';

const itemNamed = async (name) => (await get('/admin/menu')).items.find((i) => i.name === name);

test('editing an item keeps its display order unless a new one is sent', async () => {
  const before = await itemNamed('ผัดไทย');
  assert.equal(before.sort_order, 2, 'the edit form needs the current order');

  // What the form used to send: no order at all.
  const { sort_order, ...withoutOrder } = before;
  assert.equal((await put(`/admin/items/${before.id}`, { ...withoutOrder, price: 75 })).status, 200);
  assert.equal((await itemNamed('ผัดไทย')).sort_order, 2);
  assert.equal((await put(`/admin/items/${before.id}`, { ...before, sort_order: '' })).status, 200);
  assert.equal((await itemNamed('ผัดไทย')).sort_order, 2);

  await put(`/admin/items/${before.id}`, { ...before, sort_order: 0 });
  assert.equal((await itemNamed('ผัดไทย')).sort_order, 0);
  assert.equal((await put(`/admin/items/${before.id}`, { ...before, sort_order: 'abc' })).status, 400);
});

test('renaming a category keeps its display order, and moving it keeps its name', async () => {
  const drinks = (await get('/admin/categories')).find((c) => c.name === 'เครื่องดื่ม');
  const now = async () => (await get('/admin/categories')).find((c) => c.id === drinks.id);
  await put(`/admin/categories/${drinks.id}`, { name: 'เครื่องดื่มเย็น' });
  assert.equal((await now()).sort_order, drinks.sort_order);
  await put(`/admin/categories/${drinks.id}`, { sort_order: 3 });
  assert.equal((await now()).name, 'เครื่องดื่มเย็น');
});

test('the menu is sorted by category order, then item order', async () => {
  const [main, noodle, drink] = await get('/admin/categories');
  // Drinks first, then noodles, then mains.
  await put(`/admin/categories/${drink.id}`, { name: drink.name, sort_order: 1 });
  await put(`/admin/categories/${noodle.id}`, { name: noodle.name, sort_order: 2 });
  await put(`/admin/categories/${main.id}`, { name: main.name, sort_order: 3 });
  // An item with a low number must not jump ahead of an earlier category.
  await post('/admin/items', { name: 'ข้าวไข่เจียว', price: 40, category_id: main.id, sort_order: -5 });
  await post('/admin/items', { name: 'ไม่มีหมวด', price: 10, sort_order: -9 });

  const menu = await get('/admin/menu');
  assert.deepEqual(menu.categories.map((c) => c.id), [drink.id, noodle.id, main.id]);
  const rank = new Map(menu.categories.map((c, i) => [c.id, i]));
  const key = (i) => [rank.get(i.category_id) ?? 99, i.sort_order];
  for (let n = 1; n < menu.items.length; n++) {
    const [a, b] = [key(menu.items[n - 1]), key(menu.items[n])];
    assert.ok(a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]), `${menu.items[n - 1].name} before ${menu.items[n].name}`);
  }
  assert.equal(menu.items.at(-1).name, 'ไม่มีหมวด');
});

test('a new item without an order goes to the end of its category', async () => {
  const [first] = await get('/admin/categories');
  await post('/admin/items', { name: 'เมนูใหม่ล่าสุด', price: 10, category_id: first.id });
  const inCategory = (await get('/admin/menu')).items.filter((i) => i.category_id === first.id);
  assert.equal(inCategory.at(-1).name, 'เมนูใหม่ล่าสุด');
});

test('dragging an item saves the new order of its category', async () => {
  const [first] = await get('/admin/categories');
  const inCategory = async () => (await get('/admin/menu')).items.filter((i) => i.category_id === first.id).map((i) => i.id);
  const ids = await inCategory();
  const moved = [ids.at(-1), ...ids.slice(0, -1)];
  assert.equal((await put('/admin/menu-order', { ids: moved })).status, 200);
  assert.deepEqual(await inCategory(), moved);
  assert.equal((await put('/admin/menu-order', { ids: ['x'] })).status, 400);
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('an uploaded picture is saved with its item, served, and deleted when nothing uses it', async () => {
  const water = await itemNamed('น้ำเปล่า');
  const { status, body } = await put(`/admin/items/${water.id}`, { ...water, image_data: `data:image/png;base64,${PNG}` });
  assert.equal(status, 200);
  assert.match(body.image_url, /^\/api\/images\/[0-9a-f]{32}$/);

  const picture = await fetch(base().replace('/api', body.image_url));
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.match(picture.headers.get('cache-control'), /immutable/);
  assert.equal(Buffer.from(await picture.arrayBuffer()).toString('base64'), PNG);

  // Saving other fields keeps it.
  await put(`/admin/items/${water.id}`, { ...water, image_url: body.image_url, price: 20 });
  assert.equal((await itemNamed('น้ำเปล่า')).image_url, body.image_url);

  // A link takes its place: the picture stays for a while, then it is removed.
  const link = { ...water, image_url: 'https://example.com/water.jpg' };
  await put(`/admin/items/${water.id}`, link);
  assert.equal((await sql('SELECT id FROM images')).length, 1);
  await sql(`UPDATE images SET created_at = now() - INTERVAL '2 hours'`);
  await put(`/admin/items/${water.id}`, link);
  assert.equal((await sql('SELECT id FROM images')).length, 0);
});

test('only pictures and web links are accepted as an item picture', async () => {
  const water = await itemNamed('น้ำเปล่า');
  const save = async (picture) => (await put(`/admin/items/${water.id}`, { ...water, ...picture })).status;
  assert.equal(await save({ image_data: 'data:image/svg+xml;base64,PHN2Zy8+' }), 400);
  assert.equal(await save({ image_data: 'data:text/html;base64,PGI+' }), 400);
  assert.equal(await save({ image_url: 'javascript:alert(1)' }), 400);
  assert.equal(await save({ image_url: '' }), 200);
  assert.equal((await sql('SELECT id FROM images')).length, 0);
});

test('prices keep their satang, from the menu to the bill', async () => {
  const { body: saved } = await post('/admin/items', {
    name: 'กาแฟดริป', price: '59.50', options: [{ name: 'เพิ่มช็อต', max: 1, choices: [{ name: '1 ช็อต', price: '10.25' }, { name: 'ไม่เพิ่ม', price: '' }] }],
  });
  assert.equal(saved.price, 59.5);
  assert.deepEqual(saved.options[0].choices.map((c) => c.price), [10.25, 0]);

  const table = await newTable('โต๊ะสตางค์');
  const items = [{ menuItemId: saved.id, qty: 3, choices: { 0: [0] } }];
  const { body: order } = await post('/orders', { tableToken: table.token, items });
  assert.equal(order.total, 209.25);
  await post('/orders', { tableToken: table.token, items: [{ menuItemId: saved.id, qty: 1, choices: {} }] });
  const paid = await post(`/admin/tables/${table.id}/checkout`, { method: 'cash', total: 268.75, cash_received: 300 });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.total, 268.75);
});

test('an option group without a name or choices is refused, not dropped', async () => {
  const item = { name: 'ชาเขียว', price: 45 };
  for (const [group, reason] of [
    [{ name: '', choices: [{ name: 'หวานน้อย' }] }, /ใส่ชื่อกลุ่มตัวเลือก/],
    [{ name: 'ความหวาน', choices: [] }, /เพิ่มตัวเลือกอย่างน้อย 1 อย่าง/],
    [{ name: 'ความหวาน', choices: [{ name: ' ' }] }, /ใส่ชื่อตัวเลือก/],
  ]) {
    const res = await post('/admin/items', { ...item, options: [group] });
    assert.equal(res.status, 400);
    assert.match(res.body.error, reason);
  }
  assert.equal(await itemNamed('ชาเขียว'), undefined);
});

test('two categories cannot have the same name', async () => {
  assert.equal((await post('/admin/categories', { name: 'Dessert' })).status, 201);
  const again = await post('/admin/categories', { name: '  dessert ' });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /มีหมวดหมู่ "Dessert" อยู่แล้ว/);

  const { body: other } = await post('/admin/categories', { name: 'Snack' });
  assert.equal((await put(`/admin/categories/${other.id}`, { name: 'DESSERT' })).status, 409);
  assert.equal((await put(`/admin/categories/${other.id}`, { name: 'snack' })).status, 200, 'its own name in other letters is fine');
  assert.equal((await put(`/admin/categories/${other.id}`, { name: ' ' })).status, 400);
});
