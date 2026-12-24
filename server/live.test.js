import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base, get, newTable, order, patch, post, put, setStatus, staffHeaders } from './testing.js';

const ask = (table, type) => post(`/tables/${table.token}/requests`, { type });
// Asks the way a browser does that still has an answer, the one with this etag.
const again = (path, etag) => fetch(base() + path, { headers: { ...staffHeaders(), 'if-none-match': etag ?? '' }, cache: 'no-cache' });

test('one request has all that customers see change: their orders, their calls and, when they open it, the bill', async () => {
  const table = await newTable('โต๊ะลูกค้า');
  assert.deepEqual(await get(`/tables/${table.token}/live`), { table: { id: table.id, name: table.name }, orders: [], requests: [], bill: null });

  const tea = await order(table, 'ชาไทยเย็น', 2); // 90
  await setStatus(tea, 'preparing');
  await ask(table, 'waiter');
  const now = await get(`/tables/${table.token}/live?bill=1`);
  assert.deepEqual(now.orders.map((o) => [o.id, o.status, o.items[0].name]), [[tea.id, 'preparing', 'ชาไทยเย็น']]);
  assert.deepEqual(now.requests.map((r) => [r.type, r.status]), [['waiter', 'open']]);
  assert.equal(now.bill.total, 90);
  assert.equal(now.bill.unserved, undefined, 'what only staff should see is not sent');
});

test('a table that is closed, or whose QR was replaced, is not found', async () => {
  const table = await newTable('โต๊ะปิด');
  await put(`/admin/tables/${table.id}`, { name: table.name, active: false });
  for (const token of [table.token, 'no-such-table']) assert.equal((await again(`/tables/${token}/live`)).status, 404);
});

test('an answer that did not change is not sent again', async () => {
  const table = await newTable('โต๊ะไม่เปลี่ยน');
  const tea = await order(table, 'ชาไทยเย็น');
  const item = (await get('/admin/menu')).items[0];
  const changes = {
    [`/tables/${table.token}/live`]: () => setStatus(tea, 'preparing'),
    '/kitchen/live': () => setStatus(tea, 'ready'),
    '/admin/live': () => ask(table, 'bill'),
    [`/tables/${table.token}/menu`]: () => patch(`/admin/items/${item.id}/available`, { available: false }),
  };
  for (const [path, change] of Object.entries(changes)) {
    const first = await again(path);
    const etag = first.headers.get('etag');
    assert.equal(first.status, 200, path);
    assert.equal(first.headers.get('cache-control'), 'private, no-cache', path);
    const second = await again(path, etag);
    assert.deepEqual([second.status, await second.text()], [304, ''], path);
    await change();
    const third = await again(path, etag);
    assert.equal(third.status, 200, `${path} after a change`);
    assert.notEqual(third.headers.get('etag'), etag);
  }
  await patch(`/admin/items/${item.id}/available`, { available: true });
});

test('customers see the name and the logo of the shop', async () => {
  const picture = (text) => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;
  const table = await newTable('โต๊ะดูชื่อร้าน');
  const seen = async () => (await get(`/tables/${table.token}/menu`)).shop;
  assert.deepEqual(await seen(), { name: '', logo_url: null });
  assert.equal((await again('/shops/1/logo')).status, 404);

  assert.equal((await put('/admin/settings', { shop_name: 'ครัวบ้านสวน', logo: picture('first') })).status, 200);
  const shop = await seen();
  assert.equal(shop.name, 'ครัวบ้านสวน');
  assert.equal((await get('/admin/settings')).logo_url, shop.logo_url);
  const logo = await fetch(new URL(shop.logo_url, base()));
  assert.deepEqual([logo.headers.get('content-type'), await logo.text()], ['image/png', 'first']);
  assert.match(logo.headers.get('cache-control'), /immutable/); // its address changes with the picture

  await put('/admin/settings', { shop_name: 'ครัวบ้านสวน' }); // left out: stays the same
  assert.equal((await seen()).logo_url, shop.logo_url);
  await put('/admin/settings', { shop_name: 'ครัวบ้านสวน', logo: picture('second') });
  assert.notEqual((await seen()).logo_url, shop.logo_url);

  for (const wrong of ['ไม่ใช่รูป', 'data:image/svg+xml;base64,PHN2Zz4=', picture('x'.repeat(600_000))]) {
    assert.equal((await put('/admin/settings', { shop_name: 'ครัวบ้านสวน', logo: wrong })).status, 400);
  }
  await put('/admin/settings', { shop_name: 'ครัวบ้านสวน', logo: null });
  assert.equal((await seen()).logo_url, null);
});
