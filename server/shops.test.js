// Two shops on one site: no address of the API may show or change anything of
// the other shop. Every address has to be in CASES below, or a test fails.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { routers } from './app.js';
import { inShop } from './db.js';
import { device, person } from './testAccounts.js';
import { base, sql } from './testing.js';

const TABLES = ['categories', 'menu_items', 'tables', 'orders', 'order_items', 'service_requests', 'bills', 'settings', 'images', 'stock_items', 'stock_uses', 'stock_changes'];
// Everything a shop saves has its mark in it, so it is easy to find where it does not belong.
const ACCOUNT_TABLES = ['shop_members', 'devices', 'sessions', 'password_links', 'audit_logs'];
const FIRST = { id: 1, mark: 'ครัวหนึ่ง', price: 11 };
const SECOND = { id: 2, mark: 'ครัวสอง', price: 700 };

before(async () => {
  await sql(`INSERT INTO shops (slug) VALUES ('second')`);
  for (const shop of [FIRST, SECOND]) {
    shop.owner = await person({ shopId: shop.id, name: `เจ้าของ ${shop.mark}`, email: `owner${shop.id}@example.com`, password: `รหัสของ ${shop.mark}` });
    const payment = { enabled: true, mode: 'image', account_name: shop.mark, qr_image: image(`qr ${shop.mark}`) };
    await done(as(shop, 'PUT', '/admin/settings', { shop_name: shop.mark, logo: image(`logo ${shop.mark}`), payment }));
  }
});

const image = (text) => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;

// A request by the owner of `shop`; customers send only what is in the address.
const as = (shop, method, path, body) => send(shop.owner.cookie, method, path, body);
async function send(cookie, method, path, body) {
  const res = await fetch(base() + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text), session: res.headers.getSetCookie().find((c) => c.startsWith('mo_session='))?.split(';')[0] };
}
async function done(request) {
  const res = await request;
  assert.ok(res.status < 300, `${res.status} ${res.text}`);
  return res.json();
}

// One of everything, new, in this shop.
let count = 0;
async function thingsOf(shop) {
  const name = (what) => `${what} ${shop.mark} ${++count}`;
  const add = (path, body) => done(as(shop, 'POST', path, body));
  const category = await add('/admin/categories', { name: name('หมวด') });
  const item = await add('/admin/items', { name: name('เมนู'), price: shop.price, category_id: category.id, image_data: image(name('รูป')) });
  const stock = await add('/admin/stock', { name: name('ของ'), unit: 'ขวด', qty: 50, uses: [{ menu_item_id: item.id, qty: 1 }] });
  await add(`/admin/stock/${stock.id}/moves`, { kind: 'in', qty: 5, note: name('รับ') });
  const [table, emptyTable, paidTable] = [
    await add('/admin/tables', { name: name('โต๊ะ') }), await add('/admin/tables', { name: name('โต๊ะ') }), await add('/admin/tables', { name: name('โต๊ะ') })];
  const orderAt = (t) => add('/orders', { tableToken: t.token, note: name('โน้ต'), items: [{ menuItemId: item.id, qty: 1 }] });
  const order = await orderAt(table);
  const call = await add(`/tables/${table.token}/requests`, { type: 'waiter' });
  await orderAt(paidTable);
  const bill = await add(`/admin/tables/${paidTable.id}/checkout`, { method: 'cash' });
  const cashier = await person({ shopId: shop.id, role: 'cashier', name: name('แคชเชียร์'), pin: '246810' });
  const manager = await person({ shopId: shop.id, role: 'manager', name: name('ผู้จัดการ'), email: `manager${count}@example.com` });
  const tablet = await device({ shopId: shop.id, name: name('แท็บเล็ต') });
  return { shop, category, item, stock, table, emptyTable, order, call, bill, cashier, manager, tablet };
}

const rowsOf = async (shop) => Object.fromEntries(await Promise.all(
  [['shops', 'id'], ...[...TABLES, ...ACCOUNT_TABLES].map((t) => [t, 'shop_id'])].map(
    async ([t, column]) => [t, await sql(`SELECT * FROM ${t} WHERE ${column} = $1 ORDER BY 2, 1`, [shop.id])])));

// ---- the kinds of addresses ----
// Shows things: those of the own shop, and they are not mixed.
const shows = (path) => async (mine, _theirs, method) => {
  const res = await as(mine.shop, method, path(mine));
  assert.equal(res.status, 200, res.text);
  assert.ok(res.text.includes(mine.shop.mark), `nothing of the own shop: ${res.text}`);
  return res;
};
// Is about one thing: not found when it belongs to the other shop.
const about = (thing, body) => async (mine, theirs, method, path) => {
  const at = (things) => path.replace(':id', things[thing].id);
  const refused = await as(mine.shop, method, at(theirs), body);
  assert.equal(refused.status, 404, refused.text);
  const { status, text } = await as(mine.shop, method, at(mine), body);
  assert.ok(status < 300, `its own: ${status} ${text}`);
};
// Takes a list of things: one of the other shop and nothing is saved.
const aboutAll = (thing, saved) => async (mine, theirs, method, path) => {
  const row = async () => JSON.stringify(await sql(`SELECT * FROM ${saved} WHERE id = $1`, [mine[thing].id]));
  const was = await row();
  assert.equal((await as(mine.shop, method, path, { ids: [theirs[thing].id] })).status, 404);
  assert.equal((await as(mine.shop, method, path, { ids: [theirs[thing].id, mine[thing].id] })).status, 404);
  assert.equal(await row(), was);
  await done(as(mine.shop, method, path, { ids: [mine[thing].id] }));
};
// Adds something: to the own shop. The other one is compared after every case.
const adds = (body, table) => async (mine, _theirs, method, path) => {
  const { id } = await done(as(mine.shop, method, path, body(mine)));
  assert.deepEqual(await sql(`SELECT shop_id FROM ${table} WHERE id = $1`, [id]), [{ shop_id: mine.shop.id }]);
};
const all = (...checks) => async (...args) => { for (const check of checks) await check(...args); };
const inTheirCategory = (item) => async (mine, theirs, method, path) => {
  const body = { name: 'ของแปลก', price: 1, category_id: theirs.category.id };
  assert.equal((await as(mine.shop, method, path.replace(':id', item && mine.item.id), body)).status, 404);
};
// Signs somebody of the own shop in, and that is the shop they are in then.
const signsIn = (cookie, body) => async (mine, theirs, method, path) => {
  const res = await send(cookie(mine), method, path, body(mine, theirs));
  assert.equal(res.status, 200, res.text);
  const { text } = await send(res.session, 'GET', '/kitchen/orders');
  assert.ok(text.includes(mine.shop.mark) && !text.includes(theirs.shop.mark));
};
const linkFor = async (mine) => (await done(as(mine.shop, 'POST', `/admin/staff/${mine.manager.id}/secret`))).link;
const noCookie = () => '';
const NOT_OF_A_SHOP = () => {};
const picture = (kind) => async (mine) => {
  const { text } = await as(mine.shop, 'GET', `/shops/${mine.shop.id}/${kind}`);
  assert.match(text, new RegExp(`${mine.shop.mark}$`));
  for (const nobody of ['0', '99', 'x', '1.5', '1e99']) assert.equal((await as(mine.shop, 'GET', `/shops/${nobody}/${kind}`)).status, 404);
};
const table = (rest = '') => (mine) => `/tables/${mine.table.token}${rest}`;
const THIS_YEAR = new Date().getFullYear();

const CASES = {
  'GET /health': NOT_OF_A_SHOP,
  'POST /staff/setup': NOT_OF_A_SHOP, // the first shop only, see accounts.test.js
  'GET /images/:id': NOT_OF_A_SHOP, // whoever knows the address, like any picture on the web
  // All shops together, see platform.test.js.
  ...Object.fromEntries(['GET /', 'POST /claim', 'POST /shops', 'PUT /shops/:id/slug', 'PUT /shops/:id/status', 'POST /shops/:id/link', 'POST /shops/:id/view',
    'GET /applications', 'POST /applications/:id/approve', 'POST /applications/:id/reject', 'POST /applications/:id/reopen', 'DELETE /applications/:id']
    .map((address) => [address.replace(' ', ' /platform'), NOT_OF_A_SHOP])),

  // Of people who have no shop yet, see applications.test.js.
  ...Object.fromEntries(['', '/mine', '/password', '/withdraw'].map((path) => [`POST /applications${path}`, NOT_OF_A_SHOP])),

  'GET /shops/:shop/logo': picture('logo'),
  'GET /shops/:shop/qr-image': picture('qr-image'),
  'GET /tables/:token': shows(table()),
  'GET /tables/:token/menu': shows(table('/menu')),
  'GET /tables/:token/live': shows(table('/live?bill=1')),
  'GET /tables/:token/orders': shows(table('/orders')),
  'GET /tables/:token/bill': shows(table('/bill')),
  'GET /tables/:token/requests': async (mine) => {
    const calls = await done(as(mine.shop, 'GET', table('/requests')(mine)));
    assert.deepEqual(calls.map((c) => c.id), [mine.call.id]);
  },
  'POST /tables/:token/requests': (mine) => adds(() => ({ type: 'bill' }), 'service_requests')(mine, null, 'POST', table('/requests')(mine)),
  'POST /orders': async (mine, theirs, method, path) => {
    const ordering = (...items) => ({ tableToken: mine.table.token, items: items.map((i) => ({ menuItemId: i.id, qty: 1 })) });
    for (const items of [[theirs.item], [mine.item, theirs.item]]) {
      const { status, text } = await as(mine.shop, method, path, ordering(...items));
      assert.deepEqual([status, text], [400, '{"error":"ไม่พบเมนูที่เลือก"}']);
    }
    assert.equal((await sql('SELECT id FROM orders WHERE table_id = $1', [mine.table.id])).length, 1);
    await adds(() => ordering(mine.item), 'orders')(mine, theirs, method, path);
  },

  'GET /staff/session': async (mine) => {
    const res = await send(`${mine.shop.owner.cookie}; ${mine.tablet.cookie}`, 'GET', '/staff/session');
    const { user, device: here } = res.json();
    assert.equal(user.name, `เจ้าของ ${mine.shop.mark}`);
    assert.equal(here.shop_name, mine.shop.mark);
    assert.ok(here.people.length && here.people.every((p) => p.name.includes(mine.shop.mark)));
    return res;
  },
  'POST /staff/sign-in': signsIn(noCookie, ({ shop }) => ({ email: `owner${shop.id}@example.com`, password: `รหัสของ ${shop.mark}` })),
  'POST /staff/pin': all(
    async (mine, theirs, method, path) => {
      const { status } = await send(mine.tablet.cookie, method, path, { user_id: theirs.cashier.id, pin: '246810' });
      assert.equal(status, 401);
    },
    signsIn((mine) => mine.tablet.cookie, (mine) => ({ user_id: mine.cashier.id, pin: '246810' })),
  ),
  'POST /staff/sign-out': async (mine, _theirs, method, path) => {
    await done(send(mine.cashier.cookie, method, path));
    assert.equal((await send(mine.cashier.cookie, 'GET', '/kitchen/orders')).status, 401);
  },
  'POST /staff/link': async (mine, _theirs, method, path) => {
    const res = await send('', method, path, { token: await linkFor(mine) });
    assert.equal(res.json().name, mine.manager.name);
  },
  'POST /staff/link/password': async (mine, theirs, method, path) => {
    const token = await linkFor(mine);
    await signsIn(noCookie, () => ({ token, password: 'รหัสผ่านใหม่' }))(mine, theirs, method, path);
  },
  'POST /staff/password': async (mine, _theirs, method, path) => {
    const old = `รหัสของ ${mine.shop.mark}`;
    await done(as(mine.shop, method, path, { current: old, password: `${old} ใหม่` }));
    await done(as(mine.shop, method, path, { current: `${old} ใหม่`, password: old }));
  },
  'GET /admin/staff': shows(() => '/admin/staff'),
  'POST /admin/staff': async (mine, _theirs, method, path) => {
    const { id } = await done(as(mine.shop, method, path, { name: `ครัว ${mine.shop.mark}`, role: 'kitchen', shop_id: 3 - mine.shop.id }));
    assert.deepEqual(await sql('SELECT shop_id FROM shop_members WHERE user_id = $1', [id]), [{ shop_id: mine.shop.id }]);
  },
  'POST /admin/staff/:id/secret': all(about('cashier', {}), about('manager', {})),
  'DELETE /admin/staff/:id': all(about('cashier'), about('manager')),
  'POST /admin/devices': async (mine, _theirs, method, path) => {
    await done(as(mine.shop, method, path, { name: `ผูกใหม่ ${++count} ${mine.shop.mark}` }));
    assert.deepEqual(await sql('SELECT shop_id FROM devices WHERE name LIKE $1', [`ผูกใหม่ ${count} %`]), [{ shop_id: mine.shop.id }]);
  },
  'DELETE /admin/devices/:id': about('tablet'),

  'GET /staff/requests': shows(() => '/staff/requests'),
  'PATCH /staff/requests/:id': about('call', {}),
  'POST /staff/orders/ack': aboutAll('order', 'orders'),
  'GET /kitchen/orders': shows(() => '/kitchen/orders'),
  'GET /kitchen/live': shows(() => '/kitchen/live'),
  'PATCH /orders/:id/status': about('order', { status: 'ready' }),

  'GET /admin/live': shows(() => '/admin/live'),
  'GET /admin/menu': shows(() => '/admin/menu'),
  'GET /admin/categories': shows(() => '/admin/categories'),
  'POST /admin/categories': adds(() => ({ name: `หมวดใหม่ ${++count}` }), 'categories'),
  'PUT /admin/categories/:id': about('category', { sort_order: 3 }),
  'DELETE /admin/categories/:id': about('category'),
  'POST /admin/items': all(inTheirCategory(), adds((mine) => ({ name: 'เมนูใหม่', price: 5, category_id: mine.category.id }), 'menu_items')),
  'PUT /admin/items/:id': all(inTheirCategory('own item'), about('item', { name: 'ชื่อใหม่', price: 9 })),
  'PUT /admin/menu-order': aboutAll('item', 'menu_items'),
  'PATCH /admin/items/:id/available': about('item', { available: false }),
  'DELETE /admin/items/:id': about('item'),
  'GET /admin/stock': shows(() => '/admin/stock'),
  'POST /admin/stock': all(
    async (mine, theirs, method, path) => {
      const body = { name: 'ของแปลก', unit: 'ตัว', uses: [{ menu_item_id: theirs.item.id, qty: 1 }] };
      assert.equal((await as(mine.shop, method, path, body)).status, 404);
      assert.equal((await as(mine.shop, 'PUT', `${path}/${mine.stock.id}`, body)).status, 404);
    },
    adds((mine) => ({ name: `ปลา ${++count}`, unit: 'ตัว', uses: [{ menu_item_id: mine.item.id, qty: 1 }] }), 'stock_items'),
  ),
  'PUT /admin/stock/:id': (...args) => about('stock', { name: `ชื่อของใหม่ ${++count}`, unit: 'ขวด' })(...args),
  'DELETE /admin/stock/:id': about('stock'),
  'POST /admin/stock/:id/restore': all(async (mine) => { await as(mine.shop, 'DELETE', `/admin/stock/${mine.stock.id}`); }, about('stock', {})),
  'GET /admin/stock/:id/moves': all(about('stock'), shows((mine) => `/admin/stock/${mine.stock.id}/moves`)),
  'POST /admin/stock/:id/moves': all(async (mine, ...rest) => {
    const { qty } = (await done(as(mine.shop, 'GET', '/admin/stock'))).find((i) => i.id === mine.stock.id);
    await about('stock', { kind: 'count', qty: 7, seen: qty })(mine, ...rest);
  }, about('stock', { kind: 'in', qty: 7 }), about('stock', { kind: 'out', qty: 7, reason: 'ของเสีย' })),
  'GET /admin/tables': shows(() => '/admin/tables'),
  'POST /admin/tables': adds(() => ({ name: 'โต๊ะใหม่' }), 'tables'),
  'PUT /admin/tables/:id': about('table', { name: 'ชื่อโต๊ะใหม่' }),
  'POST /admin/tables/:id/clear': about('table', {}),
  'POST /admin/tables/:id/ack': about('table', { type: 'waiter' }),
  'GET /admin/tables/:id/bill': about('table'),
  'POST /admin/tables/:id/checkout': about('table', { method: 'cash' }),
  'POST /admin/tables/:id/regenerate': about('table', {}),
  'DELETE /admin/tables/:id': about('emptyTable'),
  'GET /admin/bills': all(shows(() => '/admin/bills'), async (mine, theirs) => {
    const { bills, summary } = await done(as(mine.shop, 'GET', `/admin/bills?q=${encodeURIComponent(theirs.bill.table_name)}`));
    assert.deepEqual([bills, summary], [[], { count: 0, voided: 0, total: 0 }]);
  }),
  'GET /admin/bills/:id': about('bill'),
  'POST /admin/bills/:id/void': about('bill', { reason: 'คิดผิด', cancel_orders: true }),
  'GET /admin/reports/sales': async (mine) => {
    const report = await done(as(mine.shop, 'GET', `/admin/reports/sales?group=month&year=${THIS_YEAR}`));
    const [sold] = await sql('SELECT COUNT(*)::int AS bills, SUM(total) AS revenue FROM bills WHERE shop_id = $1 AND voided_at IS NULL', [mine.shop.id]);
    assert.deepEqual(report.totals, sold);
    assert.equal(report.quick.this_year, sold.revenue);
    assert.ok(report.top.every((dish) => dish.name.includes(mine.shop.mark)));
    assert.equal(report.outstanding.total % mine.shop.price, 0);
    assert.equal(report.outstanding.orders, report.outstanding.total / mine.shop.price);
  },
  'GET /admin/settings': shows(() => '/admin/settings'),
  'PUT /admin/settings': async (mine, _theirs, method, path) => {
    const save = (logo) => done(as(mine.shop, method, path, { shop_name: mine.shop.mark, logo, payment: { enabled: true, mode: 'image' } }));
    assert.equal((await save(null)).logo_url, null);
    const { payment } = await save(image(`logo ${mine.shop.mark}`));
    assert.match(payment.image_url, new RegExp(`^/api/shops/${mine.shop.id}/qr-image`));
  },
};

test('every address of the API is tried across shops', () => {
  const nested = (router) => router.stack.filter((layer) => layer.handle.stack && !layer.route).map((layer) => layer.handle);
  assert.deepEqual(Object.values(routers).flatMap(nested), [routers['/admin'], routers['/platform']], 'a router this test does not know');
  const addresses = Object.entries(routers).flatMap(([start, router]) =>
    router.stack.filter((layer) => layer.route).flatMap(({ route }) =>
      Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${start}${route.path}`)));
  assert.deepEqual(Object.keys(CASES).sort(), addresses.sort());
});

// Looking changes nothing, so all of those cases can look at the same things.
const looking = {};
const thingsToLookAt = (shop) => (looking[shop.id] ??= thingsOf(shop));

async function tryEverything(t) {
  for (const [mineShop, theirShop] of [[FIRST, SECOND], [SECOND, FIRST]]) {
    for (const [address, check] of Object.entries(CASES)) {
      if (check === NOT_OF_A_SHOP) continue;
      await t.test(`${mineShop.mark}: ${address}`, async () => {
        const [method, path] = address.split(' ');
        const things = method === 'GET' ? thingsToLookAt : thingsOf;
        const [mine, theirs] = [await things(mineShop), await things(theirShop)];
        const before = await rowsOf(theirShop);
        const res = await check(mine, theirs, method, path);
        if (res) assert.ok(!res.text.includes(theirShop.mark), 'shows something of the other shop');
        assert.deepEqual(await rowsOf(theirShop), before, 'changed something in the other shop');
      });
    }
  }
}

// The same picture in two shops is saved twice, so one cannot delete that of the other.
async function samePicture() {
  const [mine, theirs] = [await thingsOf(FIRST), await thingsOf(SECOND)];
  const put = async ({ shop, item }) => (await done(as(shop, 'PUT', `/admin/items/${item.id}`, { ...item, image_data: image('ชาไทย') }))).image_url;
  const [a, b] = [await put(mine), await put(theirs)];
  assert.notEqual(a, b);
  const saved = await sql('SELECT COUNT(*)::int AS n FROM images WHERE shop_id = 2');
  await sql(`INSERT INTO images (shop_id, id, mime, data) VALUES (2, 'unused', 'image/png', '')`);
  await sql(`UPDATE images SET created_at = now() - INTERVAL '2 hours'`);
  await done(as(FIRST, 'DELETE', `/admin/items/${mine.item.id}`));
  const status = async (url) => (await as(FIRST, 'GET', url.replace('/api', ''))).status;
  assert.deepEqual([await status(a), await status(b)], [404, 200]);
  assert.deepEqual(await sql('SELECT COUNT(*)::int AS n FROM images WHERE shop_id = 2'), [{ n: saved[0].n + 1 }], 'every shop cleans up its own');
  await sql(`DELETE FROM images WHERE id = 'unused'`);
}

// What one shop has does not matter to the other: names, places in the menu, numbers.
async function ownNamesAndPlaces() {
  const name = `ของหวาน ${++count}`;
  const add = (shop, path, body) => as(shop, 'POST', path, body);
  const theirs = await done(add(SECOND, '/admin/categories', { name, sort_order: 5000 }));
  await done(add(SECOND, '/admin/items', { name, price: 1, sort_order: 5000 }));
  const mine = await done(add(FIRST, '/admin/categories', { name }));
  const item = await done(add(FIRST, '/admin/items', { name, price: 1 }));
  assert.ok(mine.sort_order < 5000 && item.sort_order < 5000);
  assert.notEqual(mine.id, theirs.id);
  assert.equal((await add(SECOND, '/admin/categories', { name })).status, 409);
  await sql('DELETE FROM categories WHERE id = $1', [theirs.id]);
  await sql('DELETE FROM menu_items WHERE sort_order = 5000');

  const orders = await sql('SELECT shop_id, COUNT(*)::int AS n, MIN(order_no) AS first, MAX(order_no) AS last FROM orders GROUP BY 1 ORDER BY 1');
  assert.deepEqual(orders.map((o) => [o.first, o.last]), orders.map((o) => [1, o.n]));
}

async function tryAll(t) {
  await tryEverything(t);
  await t.test('the same picture in two shops', samePicture);
  await t.test('the same names in two shops', ownNamesAndPlaces);
}

test('no address reaches into the other shop', tryAll);

test('nor when the row security of the database is off: the queries name the shop themselves', async (t) => {
  const setSecurity = async (how) => { for (const name of TABLES) await sql(`ALTER TABLE ${name} ${how} ROW LEVEL SECURITY`); };
  await setSecurity('DISABLE');
  await tryAll(t);
  await setSecurity('ENABLE');
});

test('a query that forgets its shop reaches only the rows of the shop it runs in', async () => {
  await thingsOf(FIRST);
  await thingsOf(SECOND);
  for (const [shop, other] of [[FIRST, SECOND], [SECOND, FIRST]]) {
    const theirs = await rowsOf(other);
    for (const name of TABLES) {
      const run = (text) => inShop(shop.id, async (db) => (await db.query(text)).rows);
      assert.deepEqual(await run(`SELECT DISTINCT shop_id FROM ${name}`), [{ shop_id: shop.id }], name);
      await assert.rejects(run(`UPDATE ${name} SET shop_id = ${other.id}`), /row-level security|foreign key/, name);
      await assert.rejects(run(`INSERT INTO ${name} SELECT (jsonb_populate_record(x, '{"shop_id": ${other.id}}')).* FROM ${name} x LIMIT 1`), /row-level security/, name);
    }
    await assert.rejects(inShop(shop.id, async (db) => {
      for (const name of ['stock_changes', 'stock_uses', 'stock_items', 'order_items', 'orders', 'bills', 'service_requests', 'tables', 'menu_items', 'categories', 'settings', 'images']) await db.query(`DELETE FROM ${name}`);
      assert.deepEqual((await db.query('SELECT 1 FROM orders')).rows, []);
      await db.query('RESET ROLE');
      const left = await Promise.all(TABLES.map(async (name) => (await db.query(`SELECT COUNT(*)::int AS n FROM ${name} WHERE shop_id = ${other.id}`)).rows[0].n));
      assert.deepEqual(left, TABLES.map((name) => theirs[name].length));
      throw new Error('put everything back');
    }), /put everything back/);
    for (const name of ['shops', 'users', 'sign_in_tries', 'shop_applications', ...ACCOUNT_TABLES]) {
      await assert.rejects(inShop(shop.id, (db) => db.query(`SELECT * FROM ${name}`)), /permission denied/, name);
    }
  }
});

test('without a shop there is nothing to see, and the next request does not inherit one', async () => {
  await inShop(FIRST.id, async (db) => {
    await db.query(`SELECT set_config('app.shop_id', '', true)`);
    for (const name of TABLES) assert.deepEqual((await db.query(`SELECT 1 FROM ${name}`)).rows, [], name);
  });
  assert.deepEqual(await sql(`SELECT current_user = session_user AS owner, COALESCE(current_setting('app.shop_id', true), '') AS shop`), [{ owner: true, shop: '' }]);
  for (const nobody of [undefined, null, 0, -1, NaN, 1.5, '1', "1'; DROP TABLE orders"]) await assert.rejects(inShop(nobody, () => {}), /Not a shop/);
});

const WITHOUT_SESSION = ['session', 'sign-in', 'sign-out', 'pin', 'setup', 'link', 'link/password'].map((path) => `/staff/${path}`);
test('staff who are not signed in get nothing, whatever shop they ask for', async () => {
  const { table: t, item } = await thingsOf(SECOND);
  for (const [address, check] of Object.entries(CASES)) {
    const [method, path] = address.split(' ');
    if (WITHOUT_SESSION.includes(path)) continue;
    if (!/^\/(admin|kitchen|staff|platform)/.test(path) && !path.endsWith('/status')) continue;
    const res = await fetch(`${base()}${path.replace(':id', t.id)}?shop_id=2&shop=2`, {
      method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify({ shop_id: 2, ids: [item.id] }),
    });
    assert.equal(res.status, 401, address);
    assert.ok(check);
  }
});
