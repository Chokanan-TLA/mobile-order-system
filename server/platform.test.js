// The platform: opening and suspending shops, looking at one, and which shop a
// page is about. x-shop is what pages send: the shop in their address.
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { routers } from './app.js';
import { device, person, session } from './testAccounts.js';
import { base, newTable, order, sql } from './testing.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';
const CODE = 'a-long-setup-code';

async function send(cookie, method, path, { shop, body, ...headers } = {}) {
  const res = await fetch(base() + path, {
    method, headers: { 'content-type': 'application/json', cookie, ...(shop && { 'x-shop': shop }), ...headers },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const session = res.headers.getSetCookie().find((c) => c.startsWith('mo_session='))?.split(';')[0];
  return { status: res.status, body: await res.json(), session };
}
const ok = ({ status, body }) => { assert.equal(status, 200, body.error); return body; };
const refused = ({ status, body }, expected) => { assert.equal(status, expected, JSON.stringify(body)); return body.error; };
const session_ = async (cookie, shop) => ok(await send(cookie, 'GET', '/staff/session', { shop }));

let count = 0;
const email = () => `platform${++count}@example.com`;
const asAdmin = (method, path, body) => send(admin.cookie, method, `/platform${path}`, { body });
// Opens a shop and signs its owner in with the link: { id, slug, owner: cookie, table, item }.
async function open(more = {}) {
  const slug = `shop-${++count}`;
  const address = email();
  const { id, link } = ok(await asAdmin('POST', '/shops', { shop_name: `ร้าน ${slug}`, slug, name: 'เจ้าของใหม่', email: address, sample_menu: true, ...more }));
  const { session: owner } = await send('', 'POST', '/staff/link/password', { body: { token: link, password: PASSWORD } });
  const [table] = await sql('SELECT id, token FROM tables WHERE shop_id = $1 ORDER BY id LIMIT 1', [id]);
  const [item] = await sql(`SELECT id FROM menu_items WHERE shop_id = $1 AND name = 'น้ำเปล่า'`, [id]);
  return { id, slug, email: address, owner, table, item };
}
const orderAt = ({ table, item }) => send('', 'POST', '/orders', { body: { tableToken: table.token, items: [{ menuItemId: item.id, qty: 1 }] } });
const suspend = (shop, status = 'suspended') => asAdmin('PUT', `/shops/${shop.id}/status`, { status });
const logOf = (id) => sql('SELECT action, user_id FROM audit_logs WHERE shop_id = $1 AND action LIKE $2 ORDER BY id', [id, 'platform.%']);

// Every address that asks for a right, from the program itself.
const addresses = Object.entries(routers).flatMap(([start, router]) => router.stack.filter((l) => l.route)
  .flatMap(({ route }) => Object.keys(route.methods).map((m) => [m.toUpperCase(), start + route.path])));
const STAFF = addresses.filter(([, path]) => (/^\/(admin|kitchen)\b|\/status$/.test(path) && !path.startsWith('/platform')) || ['/staff/requests', '/staff/requests/:id', '/staff/orders/ack', '/staff/password'].includes(path));

let admin;
before(async () => {
  admin = await person({ name: 'โย', email: email(), password: PASSWORD });
  await sql('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
});
beforeEach(() => sql('DELETE FROM sign_in_tries'));

// ---------- who is let in ----------
test('nobody but a platform admin gets anything from the platform', async () => {
  const shop = await open();
  const others = [(await person({ role: 'owner' })).cookie, (await person({ role: 'cashier' })).cookie, shop.owner];
  const platform = addresses.filter(([, path]) => path.startsWith('/platform') && path !== '/platform/claim');
  assert.equal(platform.length, 6);
  for (const [method, path] of platform) {
    const at = path.replace(':id', shop.id);
    refused(await send('', method, at), 401);
    for (const cookie of others) refused(await send(cookie, method, at, { body: { status: 'suspended', slug: 'taken-over' } }), 403);
  }
  assert.deepEqual(await sql('SELECT slug, status FROM shops WHERE id = $1', [shop.id]), [{ slug: shop.slug, status: 'active' }]);
});

test('the right counts from the moment it is given or taken', async () => {
  const { id, cookie } = await person({ role: 'owner', email: email() });
  refused(await send(cookie, 'GET', '/platform'), 403);
  await sql('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [id]);
  ok(await send(cookie, 'GET', '/platform'));
  await sql('UPDATE users SET is_platform_admin = FALSE WHERE id = $1', [id]);
  refused(await send(cookie, 'GET', '/platform'), 403);
});

test('an owner of the first shop with the setup code becomes the platform admin, once', async () => {
  const claim = (cookie, code) => send(cookie, 'POST', '/platform/claim', { body: { code } });
  const [me, partner] = [await person({ role: 'owner' }), await person({ role: 'owner' })];
  const { owner: elsewhere } = await open();
  // Whoever has a link for this account would otherwise get the platform with it.
  const linkFor = async ({ id }) => ok(await asAdmin('POST', '/shops/1/link', { user_id: id })).link;
  const links = { [me.id]: await linkFor(me), [partner.id]: await linkFor(partner) };
  await sql('UPDATE users SET is_platform_admin = FALSE');
  delete process.env.OWNER_SETUP_CODE;
  refused(await claim(me.cookie, ''), 409);
  process.env.OWNER_SETUP_CODE = 'short';
  refused(await claim(me.cookie, 'short'), 409);
  process.env.OWNER_SETUP_CODE = CODE;
  refused(await claim('', CODE), 401);
  refused(await claim(elsewhere, CODE), 403);
  refused(await claim((await person({ role: 'manager' })).cookie, CODE), 403);
  refused(await claim(me.cookie, 'wrong'), 403);
  assert.equal((await session_(me.cookie)).claim, true);
  assert.equal((await session_(elsewhere)).claim, false);
  const answers = await Promise.all([claim(me.cookie, CODE), claim(partner.cookie, CODE)]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 403]);
  const platformAdmins = await sql('SELECT id FROM users WHERE is_platform_admin');
  assert.equal(platformAdmins.length, 1);
  refused(await send('', 'POST', '/staff/link/password', { body: { token: links[platformAdmins[0].id], password: PASSWORD } }), 404);
  assert.equal((await session_(me.cookie)).claim, false);
  refused(await claim(me.cookie, CODE), 403);
  await sql('UPDATE users SET is_platform_admin = FALSE');
  for (let i = 0; i < 5; i++) refused(await claim(me.cookie, `guess ${i}`), 403);
  refused(await claim(me.cookie, CODE), 429);
  delete process.env.OWNER_SETUP_CODE;
  await sql('UPDATE users SET is_platform_admin = (id = $1)', [admin.id]);
});

test('a shop cannot remove a platform admin, who could not sign in any more', async () => {
  const owner = await person({ role: 'owner' });
  refused(await send(owner.cookie, 'DELETE', `/admin/staff/${admin.id}`), 409);
});

// ---------- opening a shop ----------
test('a new shop has an owner with a link for a week, and a sample menu only when asked for', async () => {
  const address = email();
  const shop = { shop_name: 'ครัวใหม่', slug: 'new-kitchen', name: 'สมใจ', email: address };
  const { id, link } = ok(await asAdmin('POST', '/shops', shop));
  assert.deepEqual(await sql('SELECT (SELECT COUNT(*)::int FROM menu_items WHERE shop_id = $1) AS items, (SELECT COUNT(*)::int FROM tables WHERE shop_id = $1) AS tables', [id]), [{ items: 0, tables: 0 }]);
  const [{ days }] = await sql('SELECT ROUND(EXTRACT(EPOCH FROM expires_at - now()) / 86400)::int AS days FROM password_links WHERE shop_id = $1', [id]);
  assert.equal(days, 7);
  assert.deepEqual(ok(await send('', 'POST', '/staff/link', { body: { token: link } })), { name: 'สมใจ', email: address });
  const { session: owner } = await send('', 'POST', '/staff/link/password', { body: { token: link, password: PASSWORD } });
  const { user, shop: here, home, shops } = await session_(owner);
  assert.deepEqual([user.role, user.platform, here, home], ['owner', false, { slug: 'new-kitchen', name: 'ครัวใหม่', suspended: false }, 'new-kitchen']);
  assert.deepEqual(shops, [{ slug: 'new-kitchen', name: 'ครัวใหม่' }]);
  refused(await send('', 'POST', '/staff/link', { body: { token: link } }), 404);

  const listed = ok(await asAdmin('GET', '')).shops.find((s) => s.id === id);
  assert.deepEqual([listed.name, listed.status, listed.mine, listed.owners.map((o) => [o.email, o.invited])], ['ครัวใหม่', 'active', false, [[address, false]]]);
  assert.deepEqual(await logOf(id), [{ action: 'platform.shop_opened', user_id: admin.id }]);
  assert.ok(!JSON.stringify(ok(await asAdmin('GET', ''))).includes(link));

  const shops_ = async () => (await sql('SELECT COUNT(*)::int AS n FROM shops'))[0].n;
  const before_ = await shops_();
  refused(await asAdmin('POST', '/shops', { ...shop, email: email() }), 409);
  for (const bad of [{ shop_name: ' ' }, { name: '' }, { email: 'x' }, ...['', 'ab', 'a b', '-ab', 'ab-', 'a--b', 'ร้าน', 'a/b', 'x'.repeat(41)].map((slug) => ({ slug }))]) {
    refused(await asAdmin('POST', '/shops', { ...shop, slug: 'another', email: email(), ...bad }), 400);
  }
  assert.equal(await shops_(), before_, 'nothing is left of a shop that was not opened');
});

test('the shop counts from 1 and works apart from the others', async () => {
  const shop = await open();
  const { body } = await orderAt(shop);
  assert.equal(body.order_no, 1);
  assert.equal(ok(await send(shop.owner, 'GET', '/kitchen/orders')).length, 1);
  assert.ok(!ok(await send(admin.cookie, 'GET', '/kitchen/orders')).some((o) => o.id === body.id));
});

test('who has a shop already gets the new one with the same password', async () => {
  const mine = await open();
  const { id, link } = ok(await asAdmin('POST', '/shops', { shop_name: 'สาขาสอง', slug: 'second-branch', name: 'ชื่ออื่น', email: mine.email.toUpperCase() }));
  assert.equal(link, null);
  const { shops, user } = await session_(mine.owner);
  assert.deepEqual([user.name, shops.map((s) => s.slug)], ['เจ้าของใหม่', [mine.slug, 'second-branch']]);

  // One session, and each page says which shop it is about.
  const add = (shop, name) => send(mine.owner, 'POST', '/admin/categories', { shop, body: { name } });
  assert.equal((await add('second-branch', 'ของสาขาสอง')).status, 201);
  assert.equal((await add(undefined, 'ของสาขาแรก')).status, 201);
  assert.deepEqual(await sql(`SELECT shop_id, name FROM categories WHERE name LIKE 'ของสาขา%' ORDER BY id`), [{ shop_id: id, name: 'ของสาขาสอง' }, { shop_id: mine.id, name: 'ของสาขาแรก' }]);
  assert.equal((await session_(mine.owner, 'second-branch')).home, mine.slug);

  // Signing in on a page of the second goes there, and otherwise to the first.
  const signIn = async (shop) => (await send('', 'POST', '/staff/sign-in', { shop, body: { email: mine.email, password: PASSWORD } })).session;
  assert.equal((await session_(await signIn('second-branch'))).home, 'second-branch');
  assert.equal((await session_(await signIn())).home, mine.slug);
  assert.equal((await session_(await signIn('main'))).home, mine.slug, 'not a shop they work in');

  // A tablet of the second shop, bound while signed in to the first.
  const bound = await send(await signIn(), 'POST', '/admin/devices', { shop: 'second-branch', body: { name: 'แท็บเล็ตสาขาสอง' } });
  ok(bound);
  assert.deepEqual(await sql('SELECT d.shop_id, s.shop_id AS session FROM devices d JOIN sessions s ON s.device_id = d.id WHERE d.name = $1', ['แท็บเล็ตสาขาสอง']), [{ shop_id: id, session: id }]);
});

test('a link that another shop made does not open the new shop', async () => {
  const first = await open();
  const address = email();
  const { link } = ok(await send(first.owner, 'POST', '/admin/staff', { body: { name: 'มานะ', role: 'manager', email: address } }));
  const opened = ok(await asAdmin('POST', '/shops', { shop_name: 'ร้านมานะ', slug: 'mana', name: 'มานะ', email: address }));
  refused(await send('', 'POST', '/staff/link', { body: { token: link } }), 404);
  ok(await send('', 'POST', '/staff/link', { body: { token: opened.link } }));
});

test('an owner who lost the link or the password gets a new one from the platform', async () => {
  const shop = await open();
  const [{ user_id: id }] = await sql('SELECT user_id FROM shop_members WHERE shop_id = $1', [shop.id]);
  const { link } = ok(await asAdmin('POST', `/shops/${shop.id}/link`, { user_id: id }));
  assert.equal((await send('', 'POST', '/staff/link/password', { body: { token: link, password: `${PASSWORD}ใหม่` } })).status, 200);
  refused(await asAdmin('POST', `/shops/${shop.id}/link`, { user_id: admin.id }), 404); // not of this shop
  refused(await asAdmin('POST', '/shops/1/link', { user_id: admin.id }), 409);
  const manager = await person({ shopId: shop.id, role: 'manager', email: email() });
  refused(await asAdmin('POST', `/shops/${shop.id}/link`, { user_id: manager.id }), 404); // that is for the owner to do
  for (const nobody of [0, 'x', 99999, 2 ** 40]) refused(await asAdmin('POST', `/shops/${nobody}/link`, { user_id: id }), 404);
});

test('a shop can get another name in its address', async () => {
  const [shop, other] = [await open(), await open()];
  ok(await asAdmin('PUT', `/shops/${shop.id}/slug`, { slug: 'Somtam-House' }));
  assert.equal((await session_(shop.owner, 'somtam-house')).shop.slug, 'somtam-house');
  assert.equal((await session_(shop.owner, shop.slug)).unknown_shop, true);
  refused(await asAdmin('PUT', `/shops/${other.id}/slug`, { slug: 'somtam-house' }), 409);
  refused(await asAdmin('PUT', `/shops/${other.id}/slug`, { slug: 'ส้มตำ' }), 400);
  assert.equal((await orderAt(shop)).status, 201, 'the QR codes do not change');
});

// ---------- the shop in the address ----------
test('the shop in the address opens nothing for who does not work there', async () => {
  const shop = await open();
  const strangers = { owner: await person({ role: 'owner' }), cashier: await person({ role: 'cashier', pin: '111222' }), platform: admin };
  for (const [who, { cookie }] of Object.entries(strangers)) {
    for (const [method, path] of STAFF) refused(await send(cookie, method, path.replace(':id', shop.table.id), { shop: shop.slug }), 403, `${who} ${path}`);
    const { user, shop: here } = await session_(cookie, shop.slug);
    assert.deepEqual([here, user.can], [null, []], who);
    for (const odd of ['no-such-shop', '1', String(shop.id), "' OR 1=1 --"]) refused(await send(cookie, 'GET', '/admin/tables', { shop: odd }), 403);
  }
  assert.ok(STAFF.length > 35);
});

test('somebody with a PIN in one shop is not let into another, also when they work in both', async () => {
  const shop = await open();
  const cook = await person({ role: 'kitchen', pin: '111222' });
  await sql(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'cashier')`, [shop.id, cook.id]);
  refused(await send(cook.cookie, 'GET', '/kitchen/orders', { shop: shop.slug }), 403);
  ok(await send(cook.cookie, 'GET', '/kitchen/orders', { shop: 'main' }));
});

test('the shared PIN is for the first shop only', async () => {
  const shop = await open();
  await sql('UPDATE shops SET shared_pin_closed_at = NULL');
  const pin = { 'x-admin-pin': '1234' };
  ok(await send('', 'GET', '/admin/tables', pin));
  refused(await send('', 'GET', '/admin/tables', { ...pin, shop: shop.slug }), 401);
  const cookie = await session({});
  ok(await send(cookie, 'GET', '/admin/tables', { shop: 'main' }));
  refused(await send(cookie, 'GET', '/admin/tables', { shop: shop.slug }), 403);
  assert.deepEqual([(await session_('')).shared_pin, (await session_('', 'main')).shared_pin, (await session_('', shop.slug)).shared_pin], [true, true, false]);
  await sql('UPDATE shops SET shared_pin_closed_at = now()');
});

test('a tablet shows its people only on the pages of its own shop', async () => {
  const shop = await open();
  await person({ role: 'cashier', name: 'คนร้านแรก' });
  const { cookie } = await device();
  assert.ok((await session_(cookie, 'main')).device.people.length);
  assert.ok((await session_(cookie)).device.people.length);
  assert.equal((await session_(cookie, shop.slug)).device, null);
  assert.equal((await session_(cookie, 'no-such-shop')).device, null);
});

// ---------- looking ----------
test('a platform admin looks at a shop without changing anything, and each time is written down', async () => {
  const shop = await open();
  await orderAt(shop);
  const look = (method, path, body) => send(admin.cookie, method, path.replace(':id', shop.table.id), { shop: shop.slug, body });
  refused(await look('GET', '/admin/tables'), 403);
  assert.deepEqual(ok(await asAdmin('POST', `/shops/${shop.id}/view`)), { slug: shop.slug });
  assert.deepEqual((await logOf(shop.id)).at(-1), { action: 'platform.shop_viewed', user_id: admin.id });
  assert.equal(ok(await look('GET', '/admin/tables')).length, 5);
  const { user, shop: here } = await session_(admin.cookie, shop.slug);
  assert.deepEqual([user.read_only, user.viewing, user.role, here.slug], [true, true, null, shop.slug]);
  assert.ok(!user.can.includes('void') && !user.can.includes('managers'));

  const everything = async () => JSON.stringify(await Promise.all(['categories', 'menu_items', 'tables', 'orders', 'bills', 'settings', 'service_requests', 'shop_members', 'devices', 'password_links']
    .map((t) => sql(`SELECT * FROM ${t} WHERE shop_id = $1 ORDER BY 1, 2`, [shop.id]))));
  const was = await everything();
  for (const [method, path] of STAFF) {
    const { status } = await look(method, path, { name: 'แก้', role: 'owner', email: email(), status: 'cancelled', available: false });
    if (method === 'GET') assert.ok([200, 404].includes(status), `${path}: ${status}`);
    else assert.equal(status, 403, `${method} ${path}`);
  }
  assert.equal(await everything(), was);

  // Their own shop stays theirs, another one stays closed, and an hour later this one is too.
  ok(await send(admin.cookie, 'POST', '/admin/tables', { shop: 'main', body: { name: 'โต๊ะของโย' } }).then((r) => ({ ...r, status: r.status - 1 })));
  refused(await send(admin.cookie, 'GET', '/admin/tables', { shop: (await open()).slug }), 403);
  await sql(`UPDATE sessions SET viewing_until = now() - INTERVAL '1 second' WHERE viewing_shop_id = $1`, [shop.id]);
  refused(await look('GET', '/admin/tables'), 403);
  ok(await asAdmin('POST', `/shops/${shop.id}/view`));
  await sql('UPDATE users SET is_platform_admin = FALSE WHERE id = $1', [admin.id]);
  refused(await look('GET', '/admin/tables'), 403);
  await sql('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
});

// ---------- suspended ----------
test('customers of a suspended shop get a polite answer and cannot order', async () => {
  const [shop, other] = [await open(), await open()];
  assert.equal((await orderAt(shop)).status, 201);
  ok(await suspend(shop));
  assert.match(refused(await orderAt(shop), 423), /ชั่วคราว/);
  const customer = addresses.filter(([, path]) => path.startsWith('/tables/:token'));
  assert.equal(customer.length, 7);
  for (const [method, path] of customer) refused(await send('', method, path.replace(':token', shop.table.token), { body: { type: 'bill' } }), 423);
  assert.equal((await sql('SELECT 1 FROM orders WHERE shop_id = $1', [shop.id])).length, 1);
  assert.equal((await orderAt(other)).status, 201);
  ok(await suspend(shop, 'active'));
  assert.equal((await orderAt(shop)).status, 201);
  ok(await suspend(shop, 'active')); // again: nothing to write down
  assert.deepEqual((await logOf(shop.id)).map((l) => l.action), ['platform.shop_opened', 'platform.shop_suspended', 'platform.shop_activated']);
  refused(await suspend(shop, 'closed'), 400);
});

test('the owner of a suspended shop still gets its sales, and nobody changes anything', async () => {
  const shop = await open();
  await orderAt(shop);
  assert.equal((await send(shop.owner, 'POST', `/admin/tables/${shop.table.id}/checkout`, { body: { method: 'cash' } })).status, 200);
  const manager = await person({ shopId: shop.id, role: 'manager' });
  const cook = await person({ shopId: shop.id, role: 'kitchen' });
  ok(await suspend(shop));
  assert.equal(ok(await send(shop.owner, 'GET', '/admin/reports/sales?group=year')).totals.revenue, 15);
  assert.equal(ok(await send(shop.owner, 'GET', '/admin/bills')).bills.length, 1);
  const { user, shop: here } = await session_(shop.owner);
  assert.deepEqual([user.read_only, user.can, here.suspended], [true, ['bills', 'sales'], true]);
  for (const [method, path] of STAFF) {
    const at = path.replace(':id', shop.table.id);
    if (method !== 'GET') refused(await send(shop.owner, method, at), 403);
    for (const { cookie } of [manager, cook]) assert.match(refused(await send(cookie, method, at), 403), /ระงับ/);
  }
  ok(await suspend(shop, 'active'));
  ok(await send(cook.cookie, 'GET', '/kitchen/orders'));
});

test('suspending the first shop also stops the shared PIN, but not the platform admin', async () => {
  await sql('UPDATE shops SET shared_pin_closed_at = NULL WHERE id = 1');
  const table = await newTable('โต๊ะร้านแรก');
  await order(table, 'น้ำเปล่า');
  ok(await suspend({ id: 1 }));
  refused(await send(await session({}), 'GET', '/admin/tables'), 403);
  refused(await send('', 'GET', '/admin/tables', { 'x-admin-pin': '1234' }), 403);
  ok(await asAdmin('GET', ''));
  ok(await suspend({ id: 1 }, 'active'));
  ok(await send(await session({}), 'GET', '/admin/tables'));
  await sql('UPDATE shops SET shared_pin_closed_at = now() WHERE id = 1');
});

test('the log shows who did what', async () => {
  const shop = await open();
  const [entry] = ok(await asAdmin('GET', '')).log;
  assert.deepEqual([entry.action, entry.by, entry.slug], ['platform.shop_opened', 'โย', shop.slug]);
});
