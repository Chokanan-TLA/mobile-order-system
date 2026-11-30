import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.PGLITE_DIR = 'memory';
process.env.ADMIN_PIN = 'test-pin';
const { default: app } = await import('./app.js');

let server;
let base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

const staff = { 'content-type': 'application/json', 'x-admin-pin': 'test-pin' };
const json = { 'content-type': 'application/json' };

test('customer can order and kitchen sees it, prices computed on server', async () => {
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const token = tables[0].token;

  const menu = await (await fetch(`${base}/menu`)).json();
  const kaprao = menu.items.find((i) => i.name === 'ข้าวกะเพรา'); // 60 + options

  // missing required option -> 400
  let r = await fetch(`${base}/orders`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ tableToken: token, items: [{ menuItemId: kaprao.id, qty: 1, choices: {} }] }),
  });
  assert.equal(r.status, 400);

  // shrimp (+20), medium spicy, fried egg (+10) x2 => (60+20+10)*2 = 180
  r = await fetch(`${base}/orders`, {
    method: 'POST', headers: json,
    body: JSON.stringify({
      tableToken: token,
      items: [{ menuItemId: kaprao.id, qty: 2, choices: { 0: [2], 1: [2], 2: [0] }, note: 'ไม่ใส่ผัก', unit_price: 1 }],
    }),
  });
  assert.equal(r.status, 201);
  const order = await r.json();
  assert.equal(order.total, 180);
  assert.equal(order.items[0].options.length, 3);

  const kitchen = await (await fetch(`${base}/kitchen/orders`, { headers: staff })).json();
  assert.ok(kitchen.some((o) => o.id === order.id && o.status === 'new'));

  r = await fetch(`${base}/orders/${order.id}/status`, { method: 'PATCH', headers: staff, body: JSON.stringify({ status: 'ready' }) });
  assert.equal((await r.json()).status, 'ready');

  const mine = await (await fetch(`${base}/tables/${token}/orders`)).json();
  assert.equal(mine[0].status, 'ready');

  // clearing the table starts a new bill
  await fetch(`${base}/admin/tables/${tables[0].id}/clear`, { method: 'POST', headers: staff });
  const after = await (await fetch(`${base}/tables/${token}/orders`)).json();
  assert.equal(after.length, 0);
});

test('table can call a waiter / ask for the bill, staff can acknowledge', async () => {
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const token = tables[2].token;
  const call = (type) => fetch(`${base}/tables/${token}/requests`, { method: 'POST', headers: json, body: JSON.stringify({ type }) });

  assert.equal((await call('nope')).status, 400);
  const first = await call('bill');
  assert.equal(first.status, 201);
  const again = await call('bill'); // no duplicate while open
  assert.equal(again.status, 200);
  assert.equal((await again.json()).id, (await first.json()).id);

  const open = await (await fetch(`${base}/staff/requests`, { headers: staff })).json();
  const mine = open.find((r) => r.table_name === tables[2].name && r.type === 'bill');
  assert.ok(mine);
  assert.equal((await fetch(`${base}/staff/requests`)).status, 401);

  await fetch(`${base}/staff/requests/${mine.id}`, { method: 'PATCH', headers: staff, body: '{}' });
  const left = await (await fetch(`${base}/tables/${token}/requests`)).json();
  assert.equal(left.length, 0);
});

test('staff endpoints need the PIN', async () => {
  assert.equal((await fetch(`${base}/kitchen/orders`)).status, 401);
  assert.equal((await fetch(`${base}/admin/tables`, { headers: { 'x-admin-pin': 'nope' } })).status, 401);
});

test('unavailable item cannot be ordered', async () => {
  const menu = await (await fetch(`${base}/menu`)).json();
  const water = menu.items.find((i) => i.name === 'น้ำเปล่า');
  await fetch(`${base}/admin/items/${water.id}/available`, { method: 'PATCH', headers: staff, body: JSON.stringify({ available: false }) });
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const r = await fetch(`${base}/orders`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ tableToken: tables[1].token, items: [{ menuItemId: water.id, qty: 1 }] }),
  });
  assert.equal(r.status, 409);
});
