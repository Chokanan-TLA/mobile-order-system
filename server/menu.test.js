import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, put } from './testing.js';

const itemNamed = async (name) => (await get('/menu')).items.find((i) => i.name === name);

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

test('renaming a category keeps its display order', async () => {
  const drinks = (await get('/admin/categories')).find((c) => c.name === 'เครื่องดื่ม');
  await put(`/admin/categories/${drinks.id}`, { name: 'เครื่องดื่มเย็น' });
  assert.equal((await get('/admin/categories')).find((c) => c.id === drinks.id).sort_order, drinks.sort_order);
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

  const menu = await get('/menu');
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
  const inCategory = (await get('/menu')).items.filter((i) => i.category_id === first.id);
  assert.equal(inCategory.at(-1).name, 'เมนูใหม่ล่าสุด');
});
