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

test('bill request shows on tables, checkout saves the bill and clears the table', async () => {
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const t = tables[3];
  const menu = await (await fetch(`${base}/menu`)).json();
  const tea = menu.items.find((i) => i.name === 'ชาไทยเย็น'); // 45, sweet + size required
  const order = (qty) => fetch(`${base}/orders`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ tableToken: t.token, items: [{ menuItemId: tea.id, qty, choices: { 0: [0], 1: [1] } }] }),
  });
  await order(1);
  await order(2);

  // Customer sees merged lines on the bill: 3 x (45+10) = 165
  const bill = await (await fetch(`${base}/tables/${t.token}/bill`)).json();
  assert.equal(bill.total, 165);
  assert.equal(bill.items.length, 1);
  assert.equal(bill.items[0].qty, 3);

  await fetch(`${base}/tables/${t.token}/requests`, { method: 'POST', headers: json, body: JSON.stringify({ type: 'bill' }) });
  let row = (await (await fetch(`${base}/admin/tables`, { headers: staff })).json()).find((x) => x.id === t.id);
  assert.ok(row.bill_requested_at);
  assert.equal(row.bill_total, 165);

  const paid = await (await fetch(`${base}/admin/tables/${t.id}/checkout`, { method: 'POST', headers: staff, body: '{}' })).json();
  assert.equal(paid.total, 165);
  assert.ok(paid.id);

  row = (await (await fetch(`${base}/admin/tables`, { headers: staff })).json()).find((x) => x.id === t.id);
  assert.equal(row.bill_requested_at, null);
  assert.equal(row.bill_total, 0);
  assert.equal((await (await fetch(`${base}/tables/${t.token}/requests`)).json()).length, 0);
});

test('sales report sums orders by day, month and year', async () => {
  const now = new Date(Date.now() + 7 * 3600e3); // Bangkok
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const day = await (await fetch(`${base}/admin/reports/sales?group=day&year=${y}&month=${m}`, { headers: staff })).json();
  assert.ok(day.totals.revenue > 0);
  assert.equal(day.quick.today, day.totals.revenue);
  assert.ok(day.top.length > 0);
  const month = await (await fetch(`${base}/admin/reports/sales?group=month&year=${y}`, { headers: staff })).json();
  assert.equal(month.totals.revenue, day.totals.revenue);
  const year = await (await fetch(`${base}/admin/reports/sales?group=year`, { headers: staff })).json();
  assert.equal(year.buckets.length, 1);
  assert.equal(year.quick.this_year, year.totals.revenue);
  assert.equal((await fetch(`${base}/admin/reports/sales`)).status, 401);
});
