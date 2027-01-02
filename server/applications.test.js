// Asking for a shop, and what the platform admin does with it.
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from './db.js';
import { forgetOldApplications } from './schema.js';
import { person } from './testAccounts.js';
import { base, sql } from './testing.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';
async function send(cookie, method, path, body) {
  const res = await fetch(base() + path, { method, headers: { 'content-type': 'application/json', cookie }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  const session = res.headers.getSetCookie().find((c) => c.startsWith('mo_session='))?.split(';')[0];
  return { status: res.status, body: await res.json(), session };
}
const ok = ({ status, body }) => { assert.ok(status < 300, `${status} ${body.error}`); return body; };
const refused = ({ status, body }, expected) => { assert.equal(status, expected, JSON.stringify(body)); return body.error; };

let admin;
let count = 0;
const email = () => `applicant${++count}@example.com`;
const form = (more) => ({ shop_name: 'ครัวป้าแดง', kind: 'อาหารตามสั่ง', province: 'เชียงใหม่', name: 'แดง', phone: `08${String(10000000 + ++count)}`, email: email(), consent: true, ...more });
const post = (path, body) => send('', 'POST', `/applications${path}`, body);
// Sends one: { id, token, ...what was filled in }.
async function applied(more) {
  const filled = form(more);
  const { token } = ok(await post('', filled));
  const [{ id }] = await sql('SELECT MAX(id) AS id FROM shop_applications');
  return { ...filled, id, token };
}
const mine = async ({ token }) => ok(await post('/mine', { token }));
const asAdmin = (method, path, body) => send(admin.cookie, method, `/platform/applications${path}`, body);
const approve = (a, more) => asAdmin('POST', `/${a.id}/approve`, { shop_name: a.shop_name, slug: `applied-${++count}`, name: a.name, email: a.email, ...more });
const listed = async ({ id }) => ok(await asAdmin('GET', '')).find((a) => a.id === id);

before(async () => {
  admin = await person({ name: 'โย', email: email(), password: PASSWORD });
  await sql('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
});
beforeEach(() => sql('DELETE FROM sign_in_tries'));

test('from applying to the own back office, without a link from anybody', async () => {
  const a = await applied({ phone: '+66 81-234 5678', page_url: 'facebook.com/padaeng', line_id: '@padaeng', email: `  Daeng${++count}@Example.com ` });
  const seen = await listed(a);
  assert.deepEqual([seen.status, seen.phone, seen.page_url, seen.email, seen.twins, seen.has_account], ['pending', '0812345678', 'https://facebook.com/padaeng', a.email.trim().toLowerCase(), 0, false]);
  assert.ok(!JSON.stringify(seen).includes('token'));
  const waiting = await mine(a);
  assert.deepEqual([waiting.status, waiting.choose_password, waiting.slug], ['pending', false, null]);
  refused(await post('/password', { token: a.token }), 409);

  const { slug, link } = ok(await approve(a));
  assert.ok(link);
  assert.deepEqual(await mine(a).then((m) => [m.status, m.slug, m.choose_password]), ['approved', slug, true]);
  const own = ok(await post('/password', { token: a.token })).link;
  refused(await send('', 'POST', '/staff/link', { token: link }), 404); // the newest link is the one that works
  const { session, status } = await send('', 'POST', '/staff/link/password', { token: own, password: PASSWORD });
  assert.equal(status, 200);
  const { user, shop } = ok(await send(session, 'GET', '/staff/session'));
  assert.deepEqual([user.role, user.platform, shop.slug, shop.name], ['owner', false, slug, 'ครัวป้าแดง']);

  // From here on the application opens nothing any more.
  const after = await mine(a);
  assert.deepEqual([after.choose_password, after.no_password], [false, false]);
  refused(await post('/password', { token: a.token }), 409);
  refused(await post('/withdraw', { token: a.token }), 409);
  refused(await approve(a), 409);
});

test('an email address that has an account gets the shop, but whoever typed it gets nothing', async () => {
  const address = email();
  for (const password of [PASSWORD, undefined]) { // undefined: invited, no password yet
    const owner = await person({ email: password ? address : email(), password });
    const [{ email: theirs }] = await sql('SELECT email FROM users WHERE id = $1', [owner.id]);
    const a = await applied({ email: theirs });
    assert.equal((await listed(a)).has_account, true);
    const opened = ok(await approve(a));
    assert.equal(Boolean(opened.link), !password);
    assert.equal((await mine(a)).choose_password, false);
    refused(await post('/password', { token: a.token }), 409);
    assert.equal((await sql(`SELECT 1 FROM shop_members WHERE user_id = $1 AND role = 'owner'`, [owner.id])).length, 2);
  }
});

test('the applicant has a month to choose a password, and not when somebody else became the owner', async () => {
  const a = await applied();
  const { id } = ok(await approve(a));
  await sql(`UPDATE shop_applications SET decided_at = now() - INTERVAL '31 days' WHERE id = $1`, [a.id]);
  assert.equal((await mine(a)).choose_password, false);
  refused(await post('/password', { token: a.token }), 409);
  await sql('UPDATE shop_applications SET decided_at = now() WHERE id = $1', [a.id]);
  assert.equal((await mine(a)).choose_password, true);
  await sql('DELETE FROM shop_members WHERE shop_id = $1', [id]);
  assert.equal((await mine(a)).choose_password, false);
  refused(await post('/password', { token: a.token }), 409);
});

test('turned down with a reason, thought over again, and deleted after 90 days', async () => {
  const a = await applied();
  ok(await asAdmin('POST', `/${a.id}/reject`, { reason: 'ยังไม่เปิดรับในจังหวัดนี้' }));
  assert.deepEqual(await mine(a).then((m) => [m.status, m.reason]), ['rejected', 'ยังไม่เปิดรับในจังหวัดนี้']);
  refused(await asAdmin('POST', `/${a.id}/reject`), 409);
  refused(await approve(a), 409);
  ok(await asAdmin('POST', `/${a.id}/reopen`));
  assert.deepEqual(await mine(a).then((m) => [m.status, m.reason, m.decided_at]), ['pending', '', null]);
  refused(await asAdmin('DELETE', `/${a.id}`), 409); // first an answer
  ok(await asAdmin('POST', `/${a.id}/reject`));

  const waiting = await applied();
  const age = (days) => sql(`UPDATE shop_applications SET created_at = now() - $1 * INTERVAL '1 day', decided_at = decided_at - $1 * INTERVAL '1 day'`, [days]);
  await age(89);
  await forgetOldApplications(await getDb());
  assert.equal((await mine(a)).status, 'rejected');
  await age(2);
  await forgetOldApplications(await getDb());
  refused(await post('/mine', { token: a.token }), 404);
  assert.equal((await mine(waiting)).status, 'pending');
});

test('the applicant takes it back, or the admin deletes it, and nothing personal is left', async () => {
  const [a, b] = [await applied({ name: 'ชื่อที่ต้องหาย' }), await applied({ name: 'ชื่อที่ต้องหาย' })];
  ok(await post('/withdraw', { token: a.token }));
  ok(await asAdmin('POST', `/${b.id}/reject`, { reason: 'ชื่อที่ต้องหาย' }));
  ok(await asAdmin('DELETE', `/${b.id}`));
  for (const { token } of [a, b]) refused(await post('/mine', { token }), 404);
  for (const table of ['shop_applications', 'audit_logs']) {
    const rows = JSON.stringify(await sql(`SELECT * FROM ${table}`));
    for (const secret of ['ชื่อที่ต้องหาย', a.email, b.phone, a.token]) assert.ok(!rows.includes(secret), `${table}: ${secret}`);
  }
});

test('a shop that cannot be opened leaves the application waiting', async () => {
  const a = await applied();
  const shops = async () => (await sql('SELECT COUNT(*)::int AS n FROM shops'))[0].n;
  const before_ = await shops();
  refused(await approve(a, { slug: 'main' }), 409);
  refused(await approve(a, { slug: 'ครัว' }), 400);
  refused(await approve(a, { email: 'x' }), 400);
  assert.equal(await shops(), before_);
  assert.equal((await mine(a)).status, 'pending');
  const answers = await Promise.all([approve(a), approve(a)]);
  assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await shops(), before_ + 1);
  for (const nobody of [0, 'x', 99999, 2 ** 40]) refused(await asAdmin('POST', `/${nobody}/reject`), 404);
});

test('what is wrong is refused, and a stranger does not learn who applied before', async () => {
  for (const bad of [{ shop_name: ' ' }, { kind: 'x' }, { province: '' }, { name: '' }, { phone: '123' }, { email: 'x' }, { consent: false }, { page_url: 'javascript:alert(1)' }, { message: 'ก'.repeat(501) }, { fax: '1' }]) {
    refused(await post('', form(bad)), 400);
  }
  const first = await applied();
  const again = await applied({ email: first.email.toUpperCase() });
  assert.deepEqual([(await listed(first)).twins, (await listed(again)).twins], [1, 1]);
  for (const token of [undefined, '', 'x', first.id, null, { a: 1 }]) refused(await post('/mine', { token }), 404);
});

test('nobody fills the list with a program', async () => {
  for (let i = 0; i < 10; i++) ok(await post('', form()));
  assert.match(refused(await post('', form()), 429), /ส่งใบสมัครถี่เกินไป/);
  await sql('DELETE FROM sign_in_tries');
  await sql(`INSERT INTO shop_applications (token_hash, shop_name, kind, province, name, phone, email, consent_at) SELECT 'many' || n, 'x', 'x', 'x', 'x', 'x', 'x', now() FROM generate_series(1, 300) n`);
  refused(await post('', form()), 429);
  await sql(`DELETE FROM shop_applications WHERE token_hash LIKE 'many%'`);
  ok(await post('', form()));
});

test('how many are waiting is told to the platform admin only', async () => {
  await sql('DELETE FROM shop_applications');
  await applied();
  const waiting = async (cookie) => ok(await send(cookie, 'GET', '/staff/session')).applications;
  assert.deepEqual([await waiting(admin.cookie), await waiting((await person()).cookie), await waiting('')], [1, 0, 0]);
});
