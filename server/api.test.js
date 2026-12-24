import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.PGLITE_DIR = 'memory';
const { default: app } = await import('./app.js');
const { person } = await import('./testAccounts.js');
const { promptpayPayload } = await import('../shared/promptpay.js');

let server;
let base;
let staff; // the headers of an owner who is signed in
before(async () => {
  staff = (await person()).headers;
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

const json = { 'content-type': 'application/json' };

test('customer can order and kitchen sees it, prices computed on server', async () => {
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const token = tables[0].token;

  const menu = await (await fetch(`${base}/admin/menu`, { headers: staff })).json();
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

  // Acknowledged: no alert any more, but the customer still sees that the bill
  // is on its way.
  await fetch(`${base}/staff/requests/${mine.id}`, { method: 'PATCH', headers: staff, body: '{}' });
  const left = await (await fetch(`${base}/staff/requests`, { headers: staff })).json();
  assert.equal(left.some((r) => r.id === mine.id), false);
  const forCustomer = await (await fetch(`${base}/tables/${token}/requests`)).json();
  assert.deepEqual(forCustomer.map((r) => [r.type, r.status]), [['bill', 'done']]);
});

test('staff endpoints need somebody who is signed in', async () => {
  assert.equal((await fetch(`${base}/kitchen/orders`)).status, 401);
  assert.equal((await fetch(`${base}/admin/tables`, { headers: { cookie: 'mo_session=nope' } })).status, 401);
});

test('unavailable item cannot be ordered', async () => {
  const menu = await (await fetch(`${base}/admin/menu`, { headers: staff })).json();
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
  const menu = await (await fetch(`${base}/admin/menu`, { headers: staff })).json();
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

test('PromptPay settings put a QR with the bill amount on the bill', async () => {
  // Not set up yet: no payment on the bill
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  const t = tables[4];
  const menu = await (await fetch(`${base}/admin/menu`, { headers: staff })).json();
  const water = menu.items.find((i) => i.name === 'น้ำเปล่า');
  await fetch(`${base}/admin/items/${water.id}/available`, { method: 'PATCH', headers: staff, body: JSON.stringify({ available: true }) });
  const r = await fetch(`${base}/orders`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ tableToken: t.token, items: [{ menuItemId: water.id, qty: 3 }] }),
  });
  assert.equal(r.status, 201);
  assert.equal((await (await fetch(`${base}/tables/${t.token}/bill`)).json()).payment, null);

  const put = (payment, extra = {}) => fetch(`${base}/admin/settings`, {
    method: 'PUT', headers: staff, body: JSON.stringify({ shop_name: 'ร้านทดสอบ', payment, ...extra }),
  });
  assert.equal((await put({ enabled: true, mode: 'id', promptpay_id: '12345' })).status, 400);
  assert.equal((await put({ enabled: true, mode: 'image' })).status, 400); // nothing uploaded
  assert.equal((await put({ enabled: true, mode: 'image', qr_payload: 'not a qr' })).status, 400);

  // PromptPay number -> QR with the exact amount (3 x 15 = 45)
  assert.equal((await put({ enabled: true, mode: 'id', promptpay_id: '081-234-5678', account_name: 'ร้านทดสอบ' })).status, 200);
  let bill = await (await fetch(`${base}/tables/${t.token}/bill`)).json();
  assert.equal(bill.shop_name, 'ร้านทดสอบ');
  assert.equal(bill.payment.type, 'qr');
  assert.equal(bill.payment.amount, 45);
  assert.equal(bill.payment.payload, promptpayPayload('0812345678', 45));

  // Uploaded picture whose QR could not be read -> the picture itself
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const saved = await (await put({ enabled: true, mode: 'image', qr_image: png, account_name: 'ร้านทดสอบ' })).json();
  assert.ok(saved.payment.image_url);
  bill = await (await fetch(`${base}/admin/tables/${t.id}/bill`, { headers: staff })).json();
  assert.equal(bill.payment.type, 'image');
  const img = await fetch(`${base}${bill.payment.image_url.replace('/api', '')}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');

  // Uploaded picture that was read as a PromptPay QR -> amount filled in
  await put({ enabled: true, mode: 'image', qr_payload: promptpayPayload('0899999999') });
  bill = await (await fetch(`${base}/tables/${t.token}/bill`)).json();
  assert.equal(bill.payment.payload, promptpayPayload('0899999999', 45));
  const settings = await (await fetch(`${base}/admin/settings`, { headers: staff })).json();
  assert.ok(settings.payment.image_url, 'picture kept when not sent again');

  // Paid by PromptPay -> counted under promptpay in the sales report
  const paid = await (await fetch(`${base}/admin/tables/${t.id}/checkout`, {
    method: 'POST', headers: staff, body: JSON.stringify({ method: 'promptpay' }),
  })).json();
  assert.equal(paid.payment_method, 'promptpay');
  const report = await (await fetch(`${base}/admin/reports/sales?group=year`, { headers: staff })).json();
  const pp = report.payments.find((p) => p.method === 'promptpay');
  assert.equal(pp.total, 45);
  assert.equal(pp.bills, 1);
  assert.ok(report.payments.find((p) => p.method === 'cash'));

  // Turning it off removes the QR again
  await put({ enabled: false, mode: 'image', qr_image: null });
  const off = await (await fetch(`${base}/admin/settings`, { headers: staff })).json();
  assert.equal(off.payment.image_url, null);
});

test('a table with orders cannot be deleted (keeps sales history)', async () => {
  const tables = await (await fetch(`${base}/admin/tables`, { headers: staff })).json();
  assert.equal((await fetch(`${base}/admin/tables/${tables[0].id}`, { method: 'DELETE', headers: staff })).status, 409);
  const fresh = await (await fetch(`${base}/admin/tables`, { method: 'POST', headers: staff, body: JSON.stringify({ name: 'โต๊ะชั่วคราว' }) })).json();
  assert.equal((await fetch(`${base}/admin/tables/${fresh.id}`, { method: 'DELETE', headers: staff })).status, 200);
});
