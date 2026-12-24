// Signing in, and what every role may do.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { routers } from './app.js';
import { matches, slowHash } from './secrets.js';
import { device, person, session } from './testAccounts.js';
import { base, newTable, order, post, sql } from './testing.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';

// Sends as a browser does: with its cookies, and it keeps the new ones.
class Browser {
  constructor(...cookies) { this.cookies = Object.fromEntries(cookies.map((c) => c.split(/=(.*)/))); }

  async send(method, path, body, headers = {}) {
    const cookie = Object.entries(this.cookies).map((c) => c.join('=')).join('; ');
    const res = await fetch(base() + path, {
      method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.setCookies = res.headers.getSetCookie();
    for (const c of this.setCookies) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c);
      if (value) this.cookies[name] = value;
      else delete this.cookies[name];
    }
    return { status: res.status, body: await res.json(), headers: res.headers };
  }

  get = (path) => this.send('GET', path);
  post = (path, body = {}) => this.send('POST', path, body);
  who = async () => (await this.get('/staff/session')).body.user;
}
const ok = ({ status, body }) => { assert.equal(status, 200, body.error); return body; };
const refused = ({ status, body }, expected) => { assert.equal(status, expected, JSON.stringify(body)); return body.error; };

let count = 0;
const email = () => `person${++count}@example.com`;
const setSharedPin = (open) => sql(`UPDATE shops SET shared_pin_closed_at = ${open ? 'NULL' : 'now()'} WHERE id = 1`);
beforeEach(() => sql('DELETE FROM sign_in_tries'));

// ---------- rights ----------
// Who may do what, as in the plan that the owner agreed to. O M C K = owner,
// manager, cashier, kitchen; S = the shared PIN.
const RIGHTS = {
  'GET /staff/requests': 'OMCKS',
  'PATCH /staff/requests/:id': 'OMCKS',
  'POST /staff/orders/ack': 'OMCKS',
  'GET /kitchen/orders': 'OMCKS',
  'GET /kitchen/live': 'OMCKS',
  'PATCH /orders/:id/status': 'OMCKS',
  'POST /staff/login': 'OMCKS',
  'POST /staff/password': 'OM', // the others have no password
  'GET /admin/live': 'OMCS',
  'GET /admin/menu': 'OMCS',
  'GET /admin/categories': 'OMCS',
  'PATCH /admin/items/:id/available': 'OMCS',
  'GET /admin/tables': 'OMCS',
  'GET /admin/tables/:id/bill': 'OMCS',
  'POST /admin/tables/:id/checkout': 'OMCS',
  'POST /admin/tables/:id/clear': 'OMCS', // a table without unpaid orders, see below
  'POST /admin/tables/:id/ack': 'OMCS',
  'GET /admin/bills': 'OMCS',
  'GET /admin/bills/:id': 'OMCS',
  'POST /admin/bills/:id/void': 'OMS',
  'POST /admin/categories': 'OMS',
  'PUT /admin/categories/:id': 'OMS',
  'DELETE /admin/categories/:id': 'OMS',
  'POST /admin/items': 'OMS',
  'PUT /admin/items/:id': 'OMS',
  'PUT /admin/menu-order': 'OMS',
  'DELETE /admin/items/:id': 'OMS',
  'POST /admin/tables': 'OMS',
  'PUT /admin/tables/:id': 'OMS',
  'POST /admin/tables/:id/regenerate': 'OMS',
  'DELETE /admin/tables/:id': 'OMS',
  'GET /admin/reports/sales': 'OMS',
  'GET /admin/settings': 'OS',
  'PUT /admin/settings': 'OS',
  'GET /admin/staff': 'OM',
  'POST /admin/staff': 'OM',
  'POST /admin/staff/:id/secret': 'OM',
  'DELETE /admin/staff/:id': 'OM',
  'POST /admin/devices': 'OM',
  'DELETE /admin/devices/:id': 'OM',
  'POST /admin/shared-pin/close': 'O',
};
const OPEN = ['session', 'sign-in', 'pin', 'shared-pin', 'sign-out', 'setup', 'link', 'link/password'].map((path) => `/staff/${path}`);

test('every address for staff is in the list of rights', () => {
  const addresses = Object.entries(routers).flatMap(([start, router]) => router.stack.filter((l) => l.route)
    .flatMap(({ route }) => Object.keys(route.methods).map((m) => `${m.toUpperCase()} ${start}${route.path}`)));
  const forStaff = addresses.filter((a) => !a.includes(' /platform') && / \/(admin|staff|kitchen)\b|\/status$/.test(a) && !OPEN.includes(a.split(' ')[1]));
  assert.deepEqual(Object.keys(RIGHTS).sort(), forStaff.sort());
});

test('every role can do what it may, and nothing else', async () => {
  await setSharedPin(true);
  const people = { S: await session({}) };
  for (const role of ['owner', 'manager', 'cashier', 'kitchen']) {
    people[role[0].toUpperCase()] = (await person({ role, password: PASSWORD })).cookie;
  }
  await sql(`UPDATE users SET password_hash = NULL WHERE id IN (SELECT user_id FROM shop_members WHERE role IN ('cashier', 'kitchen'))`);
  for (const [address, may] of Object.entries(RIGHTS)) {
    const [method, path] = address.split(' ');
    for (const [who, cookie] of Object.entries(people)) {
      // About things that do not exist, so that nothing changes on the way.
      const { status } = await new Browser(cookie).send(method, path.replace(':id', '999999'), method === 'GET' ? undefined : {});
      if (may.includes(who)) assert.ok(![401, 403, 500].includes(status), `${who} may ${address}: ${status}`);
      else assert.ok(status === 403 || (status === 401 && who === 'S'), `${who} may not ${address}: ${status}`);
      if (address === 'POST /admin/shared-pin/close') await setSharedPin(false);
    }
  }
});

test('the page learns from the server what somebody may do', async () => {
  const cashier = new Browser((await person({ role: 'cashier', name: 'แดง' })).cookie);
  assert.deepEqual(await cashier.who(), { ...(await cashier.who()), name: 'แดง', role: 'cashier', can: ['kitchen', 'available', 'bills'] });
  assert.equal(await new Browser().who(), null);
  assert.match((await cashier.get('/staff/session')).headers.get('cache-control'), /no-store/);
});

test('a new role counts right away, also for who is signed in', async () => {
  const { id, cookie } = await person({ role: 'manager' });
  const browser = new Browser(cookie);
  ok(await browser.get('/admin/reports/sales'));
  await sql(`UPDATE shop_members SET role = 'kitchen' WHERE user_id = $1`, [id]);
  refused(await browser.get('/admin/reports/sales'), 403);
});

test('a cashier cannot make unpaid or started orders disappear', async () => {
  const cashier = new Browser((await person({ role: 'cashier' })).cookie);
  const manager = new Browser((await person({ role: 'manager' })).cookie);
  const table = await newTable('โต๊ะแคชเชียร์');
  const setStatus = (who, { id }, status) => who.send('PATCH', `/orders/${id}/status`, { status });

  const [mistake, started] = [await order(table, 'น้ำเปล่า'), await order(table, 'น้ำเปล่า')];
  ok(await setStatus(cashier, mistake, 'cancelled'));
  refused(await setStatus(cashier, mistake, 'cancelled'), 409);
  ok(await setStatus(cashier, started, 'preparing'));
  refused(await setStatus(cashier, started, 'cancelled'), 403);
  refused(await setStatus(cashier, started, 'new'), 403);
  refused(await cashier.post(`/admin/tables/${table.id}/clear`), 403);
  assert.deepEqual(await sql('SELECT status FROM orders WHERE id = $1', [started.id]), [{ status: 'preparing' }]);

  ok(await manager.post(`/admin/tables/${table.id}/clear`));
  ok(await cashier.post(`/admin/tables/${table.id}/clear`)); // nothing unpaid any more

  const paid = await order(table, 'น้ำเปล่า');
  ok(await cashier.post(`/admin/tables/${table.id}/checkout`, { method: 'cash' }));
  refused(await setStatus(cashier, paid, 'cancelled'), 403);
  ok(await setStatus(manager, paid, 'cancelled'));
});

test('a cashier finds bills to print again, but not how much was sold', async () => {
  const cashier = new Browser((await person({ role: 'cashier' })).cookie);
  const { bills, summary } = ok(await cashier.get('/admin/bills'));
  assert.deepEqual(Object.keys(summary), ['count']);
  assert.ok(bills.length);
});

// ---------- email and password ----------
test('owners and managers sign in with email and password', async () => {
  const address = email();
  await person({ role: 'manager', name: 'มานี', email: address, password: PASSWORD });
  const browser = new Browser();
  ok(await browser.post('/staff/sign-in', { email: ` ${address.toUpperCase()} `, password: PASSWORD }));
  const [cookie] = browser.setCookies;
  assert.match(cookie, /^mo_session=[\w-]{43}; Max-Age=\d+; Path=\/api; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
  assert.equal((await browser.who()).name, 'มานี');
  const saved = JSON.stringify(await sql('SELECT * FROM sessions'));
  assert.ok(!saved.includes(browser.cookies.mo_session), 'the database does not hold what is in the cookie');

  // Signing out ends it at the server, not only in this browser.
  const copy = new Browser(`mo_session=${browser.cookies.mo_session}`);
  assert.ok(await copy.who());
  ok(await browser.post('/staff/sign-out'));
  assert.equal(browser.cookies.mo_session, undefined);
  assert.equal(await copy.who(), null);
});

test('a wrong password and an unknown address look the same, and are checked the same way', async (t) => {
  const address = email();
  await person({ email: address, password: PASSWORD });
  const cashierAddress = email();
  await person({ role: 'cashier', email: cashierAddress, password: PASSWORD });
  const say = async (mail, password) => refused(await new Browser().post('/staff/sign-in', { email: mail, password }), 401);
  const wrong = await say(address, 'ผิดแน่นอน');
  assert.equal(await say('nobody@example.com', PASSWORD), wrong);
  assert.equal(await say(cashierAddress, PASSWORD), wrong, 'only owners and managers');
  assert.equal(await say('', ''), wrong);

  await t.test('without an account the slow part is not left out', async () => {
    const time = async (stored) => { const start = performance.now(); assert.equal(await matches('x', stored), false); return performance.now() - start; };
    const stored = await slowHash('y');
    await time(null);
    const fastest = async (hash) => Math.min(await time(hash), await time(hash), await time(hash));
    const [known, unknown] = [await fastest(stored), await fastest(null)];
    assert.ok(unknown > known / 2, `${unknown} ms, with an account ${known} ms`);
  });
});

test('after five wrong passwords even the right one has to wait', async () => {
  const address = email();
  await person({ email: address, password: PASSWORD });
  const attempt = (password) => new Browser().post('/staff/sign-in', { email: address, password });
  for (let i = 0; i < 4; i++) refused(await attempt('ผิด'), 401);
  ok(await attempt(PASSWORD)); // starts the count again
  // Many at once are counted like one after the other.
  const answers = await Promise.all(Array.from({ length: 8 }, () => attempt('ผิด')));
  assert.deepEqual(answers.map((a) => a.status).sort(), [401, 401, 401, 401, 401, 429, 429, 429]);
  assert.match(refused(await attempt(PASSWORD), 429), /รออีก 15 นาที/);
  await sql(`UPDATE sign_in_tries SET until = now() - INTERVAL '1 second'`);
  ok(await attempt(PASSWORD));
  assert.ok(!JSON.stringify(await sql('SELECT * FROM sign_in_tries')).includes(address));
});

// ---------- PIN on a device ----------
test('cashiers and kitchen staff sign in with their own PIN, on a device of the shop only', async () => {
  const cashier = await person({ role: 'cashier', name: 'ก้อย', pin: '111222' });
  const cook = await person({ role: 'kitchen', name: 'เชฟ', pin: '333444' });
  const boss = await person({ role: 'owner', name: 'เจ้าของร้าน', pin: '555666' });
  const pin = (browser, { id }, value) => browser.post('/staff/pin', { user_id: id, pin: value });

  refused(await pin(new Browser(), cashier, '111222'), 403);
  refused(await pin(new Browser('mo_device=made-up'), cashier, '111222'), 403);
  assert.equal((await new Browser().get('/staff/session')).body.device, null, 'strangers do not see who works here');

  const tablet = await device({ name: 'แท็บเล็ตหน้าร้าน' });
  const browser = new Browser(tablet.cookie);
  const { device: here } = (await browser.get('/staff/session')).body;
  assert.equal(here.name, 'แท็บเล็ตหน้าร้าน');
  const names = here.people.map((p) => p.name);
  assert.ok(names.includes('ก้อย') && names.includes('เชฟ') && !names.includes('เจ้าของร้าน'));

  refused(await pin(browser, cashier, '333444'), 401); // that of somebody else
  refused(await pin(browser, boss, '555666'), 401);
  for (const odd of [undefined, 'x', -1, 1.5, 2 ** 40]) refused(await browser.post('/staff/pin', { user_id: odd, pin: '111222' }), 401);
  ok(await pin(browser, cashier, '111222'));
  assert.equal((await browser.who()).name, 'ก้อย');
  ok(await pin(browser, cook, '333444')); // the next one takes over
  assert.equal((await browser.who()).name, 'เชฟ');
  assert.equal((await sql('SELECT 1 FROM sessions WHERE device_id = $1', [tablet.id])).length, 1);
});

test('five wrong PINs lock this person out until there is a new PIN', async () => {
  const [cashier, other] = [await person({ role: 'cashier', pin: '111222' }), await person({ role: 'cashier', pin: '777888' })];
  const { cookie } = await device();
  const pin = ({ id }, value) => new Browser(cookie).post('/staff/pin', { user_id: id, pin: value });
  for (let i = 0; i < 5; i++) refused(await pin(cashier, '000000'), 401);
  refused(await pin(cashier, '111222'), 429);
  ok(await pin(other, '777888'));

  const manager = new Browser((await person({ role: 'manager' })).cookie);
  const { pin: next } = ok(await manager.post(`/admin/staff/${cashier.id}/secret`));
  assert.match(next, /^\d{6}$/);
  assert.equal(await new Browser(cashier.cookie).who(), null, 'the old PIN is not signed in any more');
  refused(await pin(cashier, '111222'), 401);
  ok(await pin(cashier, next));
});

test('an owner makes a browser a device of the shop, and takes it back', async () => {
  const owner = new Browser((await person({ role: 'owner' })).cookie);
  refused(await owner.post('/admin/devices', { name: ' ' }), 400);
  ok(await owner.post('/admin/devices', { name: 'เครื่องคิดเงิน' }));
  assert.match(owner.setCookies[0], /^mo_device=[\w-]{43}; Max-Age=\d+; Path=\/api; .*HttpOnly; SameSite=Lax$/);
  const hours = async () => (await sql(`SELECT ROUND(EXTRACT(EPOCH FROM MAX(expires_at) - now()) / 3600)::int AS h FROM sessions WHERE device_id IS NOT NULL AND user_id IN (SELECT user_id FROM shop_members WHERE role = 'owner')`))[0].h;
  assert.equal(await hours(), 12, 'the owner is not signed in for a month there');

  const list = async () => ok(await owner.get('/admin/staff')).devices.filter((d) => d.here);
  assert.deepEqual((await list()).map((d) => d.name), ['เครื่องคิดเงิน']);
  ok(await owner.post('/admin/devices', { name: 'ชื่อใหม่' })); // again: it replaces the first
  assert.deepEqual((await sql(`SELECT name FROM devices WHERE name IN ('เครื่องคิดเงิน', 'ชื่อใหม่')`)).map((d) => d.name), ['ชื่อใหม่']);
  assert.ok(!JSON.stringify(ok(await owner.get('/admin/staff'))).includes('token_hash'));

  const cashier = await person({ role: 'cashier', pin: '111222' });
  const staff = new Browser(`mo_device=${owner.cookies.mo_device}`);
  ok(await staff.post('/staff/pin', { user_id: cashier.id, pin: '111222' }));
  ok(await owner.send('DELETE', `/admin/devices/${(await list())[0].id}`));
  assert.equal(await staff.who(), null, 'who was signed in there is signed out');
  refused(await staff.post('/staff/pin', { user_id: cashier.id, pin: '111222' }), 403);
  assert.ok(await owner.who(), 'but not who took it back');
});

test('sessions end when nobody uses them, and go on while somebody does', async () => {
  const { id, cookie } = await person();
  const hoursLeft = async () => Math.round((await sql('SELECT EXTRACT(EPOCH FROM expires_at - now())::float / 3600 AS h FROM sessions WHERE user_id = $1', [id]))[0].h);
  assert.equal(await hoursLeft(), 1);
  assert.ok(await new Browser(cookie).who());
  assert.equal(await hoursLeft(), 30 * 24);
  await sql(`UPDATE sessions SET expires_at = now() - INTERVAL '1 second' WHERE user_id = $1`, [id]);
  assert.equal(await new Browser(cookie).who(), null);
  refused(await new Browser(cookie).get('/admin/live'), 401);
});

// ---------- people ----------
test('an owner adds a manager, who chooses a password with a link that works once', async () => {
  const owner = new Browser((await person({ role: 'owner' })).cookie);
  const address = email();
  const { id, link, pin } = ok(await owner.post('/admin/staff', { name: 'สมหญิง', role: 'manager', email: address }));
  assert.equal(pin, undefined);
  assert.equal(ok(await owner.get('/admin/staff')).people.find((p) => p.id === id).invited, true);
  refused(await owner.post('/admin/staff', { name: 'ซ้ำ', role: 'manager', email: address.toUpperCase() }), 409);
  for (const bad of [{ email: 'x' }, { name: '' }, { role: 'boss' }, { role: undefined }]) {
    refused(await owner.post('/admin/staff', { name: 'ใคร', role: 'manager', email: email(), ...bad }), 400);
  }

  const her = new Browser();
  assert.deepEqual(ok(await her.post('/staff/link', { token: link })), { name: 'สมหญิง', email: address });
  for (const weak of ['', 'สั้นไป', '1234567890', 'aaaaaaaaaaaa']) refused(await her.post('/staff/link/password', { token: link, password: weak }), 400);
  refused(await her.post('/staff/link/password', { token: 'made-up', password: PASSWORD }), 404);
  const both = await Promise.all([1, 2].map(() => new Browser().post('/staff/link/password', { token: link, password: PASSWORD })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404]);
  refused(await her.post('/staff/link', { token: link }), 404);
  ok(await her.post('/staff/sign-in', { email: address, password: PASSWORD }));

  // Forgotten: the old password works until the new link is used, and then nobody stays signed in.
  const first = ok(await owner.post(`/admin/staff/${id}/secret`)).link;
  const second = ok(await owner.post(`/admin/staff/${id}/secret`)).link;
  refused(await her.post('/staff/link', { token: first }), 404);
  assert.ok(await her.who());
  ok(await new Browser().post('/staff/link/password', { token: second, password: `${PASSWORD}ใหม่` }));
  assert.equal(await her.who(), null);
  refused(await her.post('/staff/sign-in', { email: address, password: PASSWORD }), 401);

  const late = ok(await owner.post(`/admin/staff/${id}/secret`)).link;
  await sql(`UPDATE password_links SET expires_at = now() - INTERVAL '1 second'`);
  refused(await her.post('/staff/link/password', { token: late, password: PASSWORD }), 404);
});

test('a manager decides about cashiers and kitchen staff only', async () => {
  const manager = new Browser((await person({ role: 'manager' })).cookie);
  const [owner, other] = [await person({ role: 'owner' }), await person({ role: 'manager' })];
  for (const role of ['owner', 'manager']) refused(await manager.post('/admin/staff', { name: 'เพื่อน', role, email: email() }), 403);
  for (const { id } of [owner, other]) {
    refused(await manager.post(`/admin/staff/${id}/secret`), 403);
    refused(await manager.send('DELETE', `/admin/staff/${id}`), 403);
  }
  const { id, pin } = ok(await manager.post('/admin/staff', { name: 'น้องใหม่', role: 'cashier' }));
  const tablet = new Browser((await device()).cookie);
  ok(await tablet.post('/staff/pin', { user_id: id, pin }));
  ok(await manager.send('DELETE', `/admin/staff/${id}`));
  assert.equal(await tablet.who(), null, 'signed out at once');
  refused(await tablet.post('/staff/pin', { user_id: id, pin }), 401);
});

test('nobody can remove themselves, and who comes back starts with a new password', async () => {
  const [first, second] = [await person({ role: 'owner' }), await person({ role: 'owner', email: email(), password: PASSWORD })];
  const owner = new Browser(first.cookie);
  refused(await owner.send('DELETE', `/admin/staff/${first.id}`), 409);
  ok(await owner.send('DELETE', `/admin/staff/${second.id}`));
  const [{ email: address }] = await sql('SELECT email FROM users WHERE id = $1', [second.id]);
  refused(await new Browser().post('/staff/sign-in', { email: address, password: PASSWORD }), 401);
  const back = ok(await owner.post('/admin/staff', { name: 'กลับมา', role: 'manager', email: address }));
  assert.equal(back.id, second.id);
  refused(await new Browser().post('/staff/sign-in', { email: address, password: PASSWORD }), 401);

  // Two owners who remove each other at the same moment: one of them stays.
  const [a, b] = [await person({ role: 'owner' }), await person({ role: 'owner' })];
  const answers = await Promise.all([new Browser(a.cookie).send('DELETE', `/admin/staff/${b.id}`), new Browser(b.cookie).send('DELETE', `/admin/staff/${a.id}`)]);
  assert.equal(answers.filter((r) => r.status === 200).length, 1, JSON.stringify(answers));
});

test('a shop cannot reset the password of somebody who also works in another one', async () => {
  const owner = new Browser((await person({ role: 'owner' })).cookie);
  const shared = await person({ role: 'manager', email: email(), password: PASSWORD });
  const [{ id: shopId }] = await sql(`INSERT INTO shops (slug) VALUES ('other') RETURNING id`);
  await sql(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'owner')`, [shopId, shared.id]);
  refused(await owner.post(`/admin/staff/${shared.id}/secret`), 409);
  const admin = await person({ role: 'manager', email: email() });
  await sql('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
  refused(await owner.post(`/admin/staff/${admin.id}/secret`), 409);
});

test('what one shop does with somebody leaves the other shop they work in alone', async () => {
  const [{ id: shopId }] = await sql(`INSERT INTO shops (slug) VALUES ('second') RETURNING id`);
  const manager = await person({ role: 'manager' });
  const cashier = await person({ role: 'cashier', pin: '482913' });
  await sql(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, 'owner')`, [shopId, manager.id]);
  await sql(`INSERT INTO shop_members (shop_id, user_id, role, pin_hash) VALUES ($1, $2, 'cashier', 'theirs')`, [shopId, cashier.id]);
  const there = new Browser(await session({ shopId, userId: cashier.id }));
  const boss = new Browser(manager.cookie);

  ok(await boss.post(`/admin/staff/${cashier.id}/secret`));
  assert.equal(await new Browser(cashier.cookie).who(), null);
  assert.ok(await there.who());
  ok(await boss.send('DELETE', `/admin/staff/${cashier.id}`));
  assert.ok(await there.who());
  assert.deepEqual(await sql('SELECT shop_id, pin_hash FROM shop_members WHERE user_id = $1', [cashier.id]), [{ shop_id: shopId, pin_hash: 'theirs' }]);
  // Manager here and owner there, and each counts in its own shop.
  ok(await new Browser(await session({ shopId, userId: manager.id })).send('DELETE', `/admin/staff/${cashier.id}`));
});

test('changing your own password needs the current one and signs out the other browsers', async () => {
  const address = email();
  await person({ email: address, password: PASSWORD });
  const [here, elsewhere] = [new Browser(), new Browser()];
  for (const browser of [here, elsewhere]) ok(await browser.post('/staff/sign-in', { email: address, password: PASSWORD }));
  refused(await here.post('/staff/password', { current: 'ผิด', password: `${PASSWORD}ใหม่` }), 400);
  refused(await here.post('/staff/password', { current: PASSWORD, password: 'สั้น' }), 400);
  ok(await here.post('/staff/password', { current: PASSWORD, password: `${PASSWORD}ใหม่` }));
  assert.ok(await here.who());
  assert.equal(await elsewhere.who(), null);
  for (let i = 0; i < 5; i++) refused(await here.post('/staff/password', { current: 'ผิด', password: PASSWORD }), 400);
  refused(await here.post('/staff/password', { current: `${PASSWORD}ใหม่`, password: PASSWORD }), 429);
});

test('what is done with accounts is written down, without the secrets', async () => {
  const { id, cookie } = await person({ role: 'owner' });
  const owner = new Browser(cookie);
  const cashier = ok(await owner.post('/admin/staff', { name: 'จดไว้', role: 'cashier' }));
  const manager = ok(await owner.post('/admin/staff', { name: 'จดไว้ด้วย', role: 'manager', email: email() }));
  ok(await owner.send('DELETE', `/admin/staff/${cashier.id}`));
  const log = await sql('SELECT action, detail, shop_id FROM audit_logs WHERE user_id = $1 ORDER BY id', [id]);
  assert.deepEqual(log.map((l) => [l.action, l.detail.user_id, l.shop_id]),
    [['staff.added', cashier.id, 1], ['staff.added', manager.id, 1], ['staff.removed', cashier.id, 1]]);
  assert.ok(!JSON.stringify(log).includes(manager.link) && !JSON.stringify(log).includes(cashier.pin));
});

// ---------- the shared PIN ----------
test('the shared PIN works as before until the owner closes it, but makes no accounts', async () => {
  await setSharedPin(true);
  const withPin = (method, path, pin, body) => new Browser().send(method, path, body, { 'x-admin-pin': pin });
  // A page that was opened before there were accounts sends it every time.
  ok(await withPin('GET', '/admin/live', '1234'));
  refused(await withPin('GET', '/admin/live', '1235'), 401);
  refused(await withPin('GET', '/admin/staff', '1234'), 403);
  refused(await withPin('POST', '/admin/staff', '1234', { name: 'แฝง', role: 'owner', email: email() }), 403);
  refused(await withPin('POST', '/admin/shared-pin/close', '1234', {}), 403);

  const browser = new Browser();
  refused(await browser.post('/staff/shared-pin', { pin: 'x' }), 401);
  refused(await browser.post('/staff/shared-pin', {}), 401);
  ok(await browser.post('/staff/shared-pin', { pin: '1234' }));
  const user = await browser.who();
  assert.deepEqual([user.role, user.id, user.can.includes('staff'), user.can.includes('settings')], ['shared', null, false, true]);

  const owner = new Browser((await person({ role: 'owner' })).cookie);
  assert.equal(ok(await owner.get('/admin/staff')).shared_pin, true);
  ok(await owner.post('/admin/shared-pin/close'));
  assert.equal(await browser.who(), null);
  refused(await withPin('GET', '/admin/live', '1234'), 401);
  refused(await browser.post('/staff/shared-pin', { pin: '1234' }), 401);
  assert.equal((await browser.get('/staff/session')).body.shared_pin, false);
});

test('ADMIN_PIN is the shared PIN when it is set', async () => {
  await setSharedPin(true);
  process.env.ADMIN_PIN = '998877';
  refused(await new Browser().post('/staff/shared-pin', { pin: '1234' }), 401);
  ok(await new Browser().post('/staff/shared-pin', { pin: '998877' }));
  delete process.env.ADMIN_PIN;
  await setSharedPin(false);
});

// ---------- the first owner ----------
test('whoever has the setup code becomes the first owner, once', async () => {
  const me = { code: 'a-long-setup-code', name: 'โย', email: email(), password: PASSWORD };
  const setUp = (body = {}, browser = new Browser()) => browser.post('/staff/setup', { ...me, ...body });
  const open = async () => (await new Browser().get('/staff/session')).body.setup;
  process.env.OWNER_SETUP_CODE = me.code;
  assert.equal(await open(), false);
  refused(await setUp(), 409); // there are owners already
  await sql(`UPDATE shop_members SET role = 'manager' WHERE role = 'owner' AND shop_id = 1`);

  process.env.OWNER_SETUP_CODE = 'short';
  assert.equal(await open(), false);
  refused(await setUp({ code: 'short' }), 409);
  delete process.env.OWNER_SETUP_CODE;
  refused(await setUp({ code: '' }), 409);
  process.env.OWNER_SETUP_CODE = me.code;
  assert.equal(await open(), true);

  refused(await setUp({ code: 'wrong' }), 403);
  refused(await setUp({ password: '1234' }), 400);
  refused(await setUp({ email: 'x' }), 400);
  const browser = new Browser();
  const answers = await Promise.all([setUp({}, browser), setUp({ email: email() })]);
  assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await open(), false);
  assert.equal((await sql(`SELECT 1 FROM shop_members WHERE role = 'owner' AND shop_id = 1`)).length, 1);

  await sql(`UPDATE shop_members SET role = 'manager' WHERE role = 'owner' AND shop_id = 1`);
  for (let i = 0; i < 5; i++) await setUp({ code: `guess ${i}` });
  refused(await setUp(), 429);
  delete process.env.OWNER_SETUP_CODE;
});

// ---------- how often a table can order ----------
test('a table can order 15 times in 5 minutes, also when it is all at once', async () => {
  const [table, other] = [await newTable('โต๊ะรัว'), await newTable('โต๊ะข้างๆ')];
  const [{ id: item }] = await sql(`SELECT id FROM menu_items WHERE name = 'น้ำเปล่า'`);
  const send = (t) => post('/orders', { tableToken: t.token, items: [{ menuItemId: item, qty: 1 }] });
  const answers = await Promise.all(Array.from({ length: 18 }, () => send(table)));
  assert.equal(answers.filter((r) => r.status === 201).length, 15);
  assert.match(answers.find((r) => r.status === 429).body.error, /รอสักครู่/);
  assert.equal((await send(other)).status, 201);
  await sql(`UPDATE orders SET created_at = created_at - INTERVAL '5 minutes' WHERE table_id = $1`, [table.id]);
  assert.equal((await send(table)).status, 201);
});
