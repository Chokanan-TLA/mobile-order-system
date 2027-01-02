import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { migrate, MIGRATIONS } from './schema.js';

const SHOP_TABLES = ['bills', 'categories', 'images', 'menu_items', 'order_items', 'orders', 'service_requests', 'settings', 'tables'];

async function database() {
  const pg = new PGlite();
  const rows = async (text, params) => (await pg.query(text, params)).rows;
  return { rows, client: { query: (text, params) => pg.query(text, params), tx: (fn) => pg.transaction(fn) } };
}

// A database with the tables of the version before there were shops.
async function databaseBeforeShops() {
  const db = await database();
  await db.rows('CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const { id, sql } of MIGRATIONS.slice(0, MIGRATIONS.findIndex((m) => m.id === '005-shops'))) {
    for (const statement of sql) await db.rows(statement);
    await db.rows('INSERT INTO schema_migrations (id) VALUES ($1)', [id]);
  }
  return db;
}

// What the versions before run when a customer orders and when a table pays. The
// one before there were shops did not say whose the row is.
const add = async (db, table, row) => (await db.rows(
  `INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)}) RETURNING id`, Object.values(row)))[0].id;
const ORDER = { table_id: 1, note: '', total: 15 };
const BILL = { table_id: 1, table_name: 'โต๊ะ 1', order_count: 1, total: 15, opened_at: new Date(), payment_method: 'cash' };
const orderBeforeShops = (db) => add(db, 'orders', ORDER);
const billBeforeShops = (db) => add(db, 'bills', BILL);
const orderAsBefore = (db) => add(db, 'orders', { shop_id: 1, ...ORDER });
const billAsBefore = (db) => add(db, 'bills', { shop_id: 1, ...BILL });

const numbers = async (db, table, column) => Object.fromEntries((await db.rows(`SELECT id, ${column} FROM ${table} ORDER BY id`)).map((r) => [r.id, r[column]]));

// One row in every table, and ids with gaps, as in a shop that has been open for a while.
async function shopInUse() {
  const db = await databaseBeforeShops();
  await db.rows(`INSERT INTO categories (name) VALUES ('อาหารจานเดียว')`);
  await db.rows(`INSERT INTO menu_items (category_id, name, price) VALUES (1, 'ผัดไทย', 70)`);
  await db.rows(`INSERT INTO tables (name, token) VALUES ('โต๊ะ 1', 'qr-on-paper')`);
  await db.rows(`SELECT setval('orders_id_seq', 40), setval('bills_id_seq', 7)`);
  await orderBeforeShops(db);
  await db.rows(`SELECT setval('orders_id_seq', 73)`);
  await db.rows(`INSERT INTO order_items (order_id, name, unit_price, qty, line_total) VALUES ($1, 'น้ำเปล่า', 15, 1, 15)`, [await orderBeforeShops(db)]);
  await billBeforeShops(db);
  await db.rows(`INSERT INTO service_requests (table_id, type) VALUES (1, 'bill')`);
  await db.rows(`INSERT INTO images (id, mime, data) VALUES ('abc', 'image/png', '\\x00')`);
  await db.rows(`INSERT INTO settings (key, value) VALUES ('shop', '{"name": "ครัวบ้านสวน"}')`);
  return db;
}

const everything = async (db) => Object.fromEntries(await Promise.all(
  SHOP_TABLES.map(async (table) => [table, await db.rows(`SELECT * FROM ${table} ORDER BY 1`)])));

test('everything saved before there were shops belongs to the first shop, and is otherwise the same', async () => {
  const db = await shopInUse();
  const before = await everything(db);
  await migrate(db.client);
  const after = await everything(db);

  assert.deepEqual(await db.rows('SELECT id, slug, status FROM shops'), [{ id: 1, slug: 'main', status: 'active' }]);
  for (const table of SHOP_TABLES) {
    assert.ok(after[table].length, table);
    assert.deepEqual(after[table].map((r) => r.shop_id), after[table].map(() => 1), table);
    const { shop_id, order_no, bill_no, ...same } = after[table][0];
    assert.deepEqual(same, before[table][0], table);
  }
  // The numbers that people wrote down or printed stay what they were.
  assert.deepEqual(await numbers(db, 'orders', 'order_no'), { 41: 41, 74: 74 });
  assert.deepEqual(await numbers(db, 'bills', 'bill_no'), { 8: 8 });
});

test('the version before keeps working on the new tables, so it is possible to go back to it', async () => {
  const db = await shopInUse();
  await migrate(db.client);
  await db.rows(`SELECT setval('orders_id_seq', 106), setval('bills_id_seq', 40)`); // Postgres skips ids now and then
  const [order, bill] = [await orderAsBefore(db), await billAsBefore(db)];
  assert.equal((await numbers(db, 'orders', 'order_no'))[order], 75, 'the next number, also when an id was skipped');
  assert.equal((await numbers(db, 'bills', 'bill_no'))[bill], 9);
});

// The database during a change: `before` runs before each of its statements.
const during = (db, before) => ({
  ...db.client,
  tx: (fn) => db.client.tx((run) => fn({ query: async (text, params) => { await before(text, run); return run.query(text, params); } })),
});

test('customers who order and pay while the tables are being changed do not mix up the numbers', async () => {
  const db = await shopInUse();
  let last;
  await migrate(during(db, async (text, run) => {
    // The last moment for the version before: right before its tables are locked.
    if (last || !/^(LOCK|ALTER) TABLE .*\borders\b/.test(text)) return;
    const same = { rows: async (...query) => (await run.query(...query)).rows };
    last = { order: await orderBeforeShops(same), bill: await billBeforeShops(same) };
  }));
  assert.deepEqual(last, { order: 75, bill: 9 });
  assert.deepEqual(await numbers(db, 'orders', 'order_no'), { 41: 41, 74: 74, 75: 75 });

  // Otherwise nobody could order any more: the next number would be taken.
  const [order, bill] = [await orderAsBefore(db), await billAsBefore(db)];
  assert.equal((await numbers(db, 'orders', 'order_no'))[order], 76);
  assert.equal((await numbers(db, 'bills', 'bill_no'))[bill], 10);
});

test('the change waits for customers who are ordering, and is made completely or not at all', async () => {
  const db = await shopInUse();
  const refuse = (code) => { throw Object.assign(new Error('LOCK TABLE refused'), { code }); };
  const made = async () => (await db.rows(`SELECT to_regclass('shops') IS NOT NULL AS made`))[0].made;

  await assert.rejects(migrate(during(db, (text) => { if (text.includes('audit_logs')) refuse('57014'); })), /refused/);
  assert.equal(await made(), false);

  let tries = 0;
  await migrate(during(db, (text) => { if (text.startsWith('LOCK TABLE') && ++tries < 3) refuse('55P03'); }));
  assert.equal(tries, 3);
  assert.equal(await made(), true);
});

test('a change that says which tables it touches leaves the others to the customers', async () => {
  const db = await database();
  await migrate(db.client);
  await db.rows('DROP TABLE sessions, password_links, devices, sign_in_tries');
  await db.rows('ALTER TABLE shops DROP COLUMN shared_pin_closed_at');
  await db.rows(`DELETE FROM schema_migrations WHERE id = '009-accounts'`);
  const locked = [];
  await migrate(during(db, (text) => { if (text.startsWith('LOCK TABLE')) locked.push(text); }));
  assert.deepEqual(locked, ['LOCK TABLE shops IN ACCESS EXCLUSIVE MODE']);
  // What customers use and nobody announced: a lock on one of them could end in a deadlock.
  for (const { id, busy, sql } of MIGRATIONS.filter((m) => m.busy)) {
    const touched = [...SHOP_TABLES, 'shops'].filter((t) => sql.some((text) => new RegExp(`(ALTER TABLE|ON|REFERENCES) ${t}\\b`).test(text)));
    assert.deepEqual(touched.filter((t) => !busy.includes(t)), [], id);
  }
});

test('the history from before it kept units gets those of today, marked as a guess, and nothing is lost', async () => {
  const db = await database();
  await db.rows('CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const { id, sql } of MIGRATIONS.slice(0, MIGRATIONS.findIndex((m) => m.id === '012-stock-history'))) {
    for (const statement of sql) await db.rows(statement);
    await db.rows('INSERT INTO schema_migrations (id) VALUES ($1)', [id]);
  }
  const thing = (shop_id, name) => add(db, 'stock_items', { shop_id, name, category: 'ของสด', unit: 'ขวด', pack_name: 'ลัง', pack_size: 12, qty: 5 });
  await db.rows(`INSERT INTO shops (slug) VALUES ('second')`);
  const ids = [await thing(1, 'Cola'), await thing(1, 'cola'), await thing(2, 'Cola')];
  for (const [i, id] of ids.entries()) await add(db, 'stock_changes', { shop_id: i < 2 ? 1 : 2, stock_item_id: id, kind: 'count', change: 5, left_after: 5 });
  await add(db, 'stock_changes', { shop_id: 1, stock_item_id: ids[0], kind: 'count', change: 0, left_after: 5 });
  await migrate(db.client);

  assert.deepEqual(await db.rows('SELECT stock_item_id, unit, pack_name, pack_size::float8, unit_estimated, change::float8 FROM stock_changes ORDER BY id'),
    [...ids, ids[0]].map((id, i) => ({ stock_item_id: id, unit: 'ขวด', pack_name: 'ลัง', pack_size: 12, unit_estimated: true, change: i < 3 ? 5 : 0 })));
  assert.deepEqual((await db.rows('SELECT kind FROM stock_changes ORDER BY id')).map((c) => c.kind), ['start', 'start', 'start', 'count'], 'only the first line of each');
  // Two of the same name could not both stay; the other shop has nothing to do with it.
  assert.deepEqual(await db.rows('SELECT name, qty::float8, retired_at FROM stock_items ORDER BY id'),
    ['Cola', `cola (${ids[1]})`, 'Cola'].map((name) => ({ name, qty: 5, retired_at: null })));
});

test('what a choice takes from the stock moves from its name to its id, and what matches nothing is kept', async () => {
  const db = await database();
  await db.rows('CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const { id, sql } of MIGRATIONS.slice(0, MIGRATIONS.findIndex((m) => m.id === '014-choice-ids'))) {
    for (const statement of sql) await db.rows(statement);
    await db.rows('INSERT INTO schema_migrations (id) VALUES ($1)', [id]);
  }
  const options = [{ name: 'เนื้อ', required: true, max: 1, choices: [{ name: 'หมู', price: 0 }, { name: 'กุ้ง', price: 20.5 }] }, { name: 'ขนาด', required: false, max: 2, choices: [{ name: 'กุ้ง', price: 1 }] }];
  const dish = await add(db, 'menu_items', { shop_id: 1, name: 'ผัดไทย', price: 70, options: JSON.stringify(options) });
  const plain = await add(db, 'menu_items', { shop_id: 1, name: 'น้ำเปล่า', price: 15 });
  const thing = await add(db, 'stock_items', { shop_id: 1, name: 'กุ้ง', category: 'ของสด', unit: 'ตัว' });
  const use = (menu_item_id, option_group, option_choice) => add(db, 'stock_uses', { shop_id: 1, stock_item_id: thing, menu_item_id, option_group, option_choice, qty: 1 });
  await use(dish, 'เนื้อ', 'กุ้ง'); await use(dish, 'ขนาด', 'กุ้ง'); await use(dish, 'เนื้อ', 'ปู'); await use(plain, '', '');
  await migrate(db.client);

  const [now, water] = await db.rows('SELECT options FROM menu_items WHERE id = ANY($1) ORDER BY id', [[dish, plain]]);
  assert.deepEqual(now.options.map((g) => ({ ...g, choices: g.choices.map(({ id, ...c }) => c) })), options);
  assert.deepEqual(water.options, []);
  const ids = now.options.flatMap((g) => g.choices.map((c) => c.id));
  assert.equal(new Set(ids).size, 3);
  const uses = await db.rows('SELECT option_choice_id AS id, option_choice AS name FROM stock_uses ORDER BY stock_uses.id');
  assert.deepEqual([uses[0].id, uses[1].id, uses[3]], [ids[1], ids[2], { id: '', name: '' }]);
  assert.ok(uses[2].name === 'ปู' && uses[2].id && !ids.includes(uses[2].id));
});

test('a row that does not say whose it is cannot be saved', async () => {
  const db = await shopInUse();
  await migrate(db.client);
  await assert.rejects(orderBeforeShops(db), /shop_id/);
  await assert.rejects(billBeforeShops(db), /shop_id/);
});

test('every shop counts its orders and bills from 1, and a number is only used up by what was saved', async () => {
  const db = await shopInUse();
  await migrate(db.client);
  const [{ id: shop }] = await db.rows(`INSERT INTO shops (slug) VALUES ('second') RETURNING id`);
  const [{ id: table }] = await db.rows(`INSERT INTO tables (shop_id, name, token) VALUES ($1, 'โต๊ะ 1', 'another-qr') RETURNING id`, [shop]);
  const order = (run) => run.query('INSERT INTO orders (shop_id, table_id) VALUES ($1, $2) RETURNING order_no', [shop, table]).then((r) => r.rows[0].order_no);
  const bill = () => db.rows(`INSERT INTO bills (shop_id, table_id, table_name, opened_at) VALUES ($1, $2, 'โต๊ะ 1', now()) RETURNING bill_no`, [shop, table]);

  assert.equal(await order(db.client), 1);
  await assert.rejects(db.client.tx(async (run) => { assert.equal(await order(run), 2); throw new Error('the kitchen caught fire'); }), /fire/);
  assert.equal(await order(db.client), 2);
  assert.deepEqual(await bill(), [{ bill_no: 1 }]);

  await orderAsBefore(db);
  assert.deepEqual(await db.rows('SELECT slug, last_order_no, last_bill_no FROM shops ORDER BY id'), [
    { slug: 'main', last_order_no: 75, last_bill_no: 8 }, { slug: 'second', last_order_no: 2, last_bill_no: 1 },
  ]);
  await assert.rejects(db.rows('UPDATE orders SET order_no = 1 WHERE shop_id = $1', [shop]), /orders_no_idx/);
});

test('only a new installation starts with the sample menu, not another shop or one that deleted its menu', async () => {
  const count = (db) => db.rows('SELECT (SELECT COUNT(*)::int FROM categories) AS categories, (SELECT COUNT(*)::int FROM menu_items) AS items, (SELECT COUNT(*)::int FROM tables) AS tables');

  const fresh = await database();
  await migrate(fresh.client);
  await fresh.rows(`INSERT INTO shops (slug) VALUES ('second')`);
  assert.deepEqual(await count(fresh), [{ categories: 3, items: 8, tables: 5 }]);
  assert.deepEqual(await fresh.rows('SELECT DISTINCT shop_id FROM (SELECT shop_id FROM categories UNION ALL SELECT shop_id FROM menu_items UNION ALL SELECT shop_id FROM tables) x'), [{ shop_id: 1 }]);

  // Nothing in the menu, no table: this shop is just not using them right now.
  const emptied = await databaseBeforeShops();
  await migrate(emptied.client);
  assert.deepEqual(await count(emptied), [{ categories: 0, items: 0, tables: 0 }]);

  // In use since before the list of migrations was kept.
  const oldest = await shopInUse();
  await oldest.rows('DROP TABLE schema_migrations');
  await migrate(oldest.client);
  assert.deepEqual(await count(oldest), [{ categories: 1, items: 1, tables: 1 }]);

  // The version before still lets the shared PIN in where it was not closed, but not in a new installation.
  const sharedPin = async (db) => (await db.rows('SELECT shared_pin_closed_at IS NULL AS open FROM shops WHERE id = 1'))[0].open;
  assert.deepEqual([await sharedPin(fresh), await sharedPin(emptied), await sharedPin(oldest)], [false, true, true]);
});

test('every table with data of a shop says whose it is', async () => {
  const db = await database();
  await migrate(db.client);
  const tables = await db.rows(`
    SELECT t.table_name AS name, c.is_nullable FROM information_schema.tables t
    LEFT JOIN information_schema.columns c ON c.table_schema = t.table_schema AND c.table_name = t.table_name AND c.column_name = 'shop_id'
    WHERE t.table_schema = 'public' ORDER BY 1`);
  assert.deepEqual(tables.filter((t) => t.is_nullable === 'NO').map((t) => t.name), [...SHOP_TABLES, 'devices', 'password_links', 'sessions', 'shop_members', 'stock_changes', 'stock_items', 'stock_uses'].sort());
  // Not of one shop: the shops themselves, people (who can work in several) and what was done on the platform,
  // and people who ask for a shop.
  assert.deepEqual(tables.filter((t) => t.is_nullable !== 'NO').map((t) => t.name), ['audit_logs', 'schema_migrations', 'shop_applications', 'shops', 'sign_in_tries', 'users']);
});

test('people can work in several shops, with one role in each', async () => {
  const db = await database();
  await migrate(db.client);
  await db.rows(`INSERT INTO shops (slug) VALUES ('second')`);
  const [{ id }] = await db.rows(`INSERT INTO users (name, email) VALUES ('สมชาย', 'Somchai@example.com') RETURNING id`);
  const join = (shop, role) => db.rows('INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1, $2, $3)', [shop, id, role]);
  await join(1, 'owner');
  await join(2, 'cashier');
  await assert.rejects(join(1, 'kitchen'), /shop_members_pkey/);
  await assert.rejects(db.rows(`UPDATE shop_members SET role = 'boss'`), /role/);
  await assert.rejects(db.rows(`INSERT INTO users (name, email) VALUES ('อีกคน', 'somchai@EXAMPLE.com')`), /users_email_idx/);
});

test('a row can only belong to rows of its own shop, and deleting still leaves the past alone', async () => {
  const db = await shopInUse();
  await migrate(db.client);
  await db.rows(`INSERT INTO shops (slug) VALUES ('second')`);
  for (const table of ['menu_items', 'orders', 'order_items', 'service_requests', 'bills']) {
    await assert.rejects(db.rows(`UPDATE ${table} SET shop_id = 2`), /foreign key/, table);
  }
  const constraints = await db.rows(`SELECT conrelid::regclass::text || ' ' || pg_get_constraintdef(oid) AS rule FROM pg_constraint
    WHERE contype = 'f' AND confrelid NOT IN ('shops'::regclass, 'users'::regclass) ORDER BY 1`);
  assert.deepEqual(constraints.map((c) => c.rule), [
    'bills FOREIGN KEY (shop_id, table_id) REFERENCES tables(shop_id, id) ON DELETE SET NULL (table_id)',
    'menu_items FOREIGN KEY (shop_id, category_id) REFERENCES categories(shop_id, id) ON DELETE SET NULL (category_id)',
    'order_items FOREIGN KEY (shop_id, menu_item_id) REFERENCES menu_items(shop_id, id) ON DELETE SET NULL (menu_item_id)',
    'order_items FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE CASCADE',
    'orders FOREIGN KEY (shop_id, bill_id) REFERENCES bills(shop_id, id) ON DELETE SET NULL (bill_id)',
    'orders FOREIGN KEY (shop_id, table_id) REFERENCES tables(shop_id, id) ON DELETE CASCADE',
    'password_links FOREIGN KEY (shop_id, user_id) REFERENCES shop_members(shop_id, user_id) ON DELETE CASCADE',
    'service_requests FOREIGN KEY (shop_id, table_id) REFERENCES tables(shop_id, id) ON DELETE CASCADE',
    'sessions FOREIGN KEY (shop_id, device_id) REFERENCES devices(shop_id, id) ON DELETE CASCADE',
    'sessions FOREIGN KEY (shop_id, user_id) REFERENCES shop_members(shop_id, user_id) ON DELETE CASCADE',
    'stock_changes FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE CASCADE',
    'stock_changes FOREIGN KEY (shop_id, stock_item_id) REFERENCES stock_items(shop_id, id) ON DELETE CASCADE',
    'stock_uses FOREIGN KEY (shop_id, menu_item_id) REFERENCES menu_items(shop_id, id) ON DELETE CASCADE',
    'stock_uses FOREIGN KEY (shop_id, stock_item_id) REFERENCES stock_items(shop_id, id) ON DELETE CASCADE',
  ]);

  await db.rows('UPDATE order_items SET menu_item_id = 1');
  await db.rows('DELETE FROM categories');
  assert.deepEqual(await db.rows('SELECT shop_id, category_id FROM menu_items'), [{ shop_id: 1, category_id: null }]);
  await db.rows('DELETE FROM menu_items');
  assert.deepEqual(await db.rows('SELECT shop_id, menu_item_id, name FROM order_items'), [{ shop_id: 1, menu_item_id: null, name: 'น้ำเปล่า' }]);
});
