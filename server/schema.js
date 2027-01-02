import { addSampleMenu } from './sampleMenu.js';
import { KEEP_DAYS } from '../shared/application.js';

// The tables as first released. Every statement is safe to run again, so this
// also works on databases created before the migrations list below existed.
const BASE = [
  `CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  // options: [{ name, required, max, choices: [{ id, name, price }] }]
  `CREATE TABLE IF NOT EXISTS menu_items (
    id SERIAL PRIMARY KEY,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL DEFAULT 0,
    image_url TEXT NOT NULL DEFAULT '',
    available BOOLEAN NOT NULL DEFAULT TRUE,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS tables (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    session_started_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'new',
    note TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS orders_table_idx ON orders(table_id, created_at)`,
  // options: [{ group, choice, price }]
  `CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    unit_price INTEGER NOT NULL,
    qty INTEGER NOT NULL,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    note TEXT NOT NULL DEFAULT '',
    line_total INTEGER NOT NULL
  )`,
  // Customer calls from the table: type 'waiter' | 'bill', status 'open' | 'done'
  `CREATE TABLE IF NOT EXISTS service_requests (
    id SERIAL PRIMARY KEY,
    table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    handled_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS service_requests_open_idx ON service_requests(status, created_at)`,
  // A closed (paid) bill. items: [{ name, qty, unit_price, options, line_total }]
  `CREATE TABLE IF NOT EXISTS bills (
    id SERIAL PRIMARY KEY,
    table_id INTEGER REFERENCES tables(id) ON DELETE SET NULL,
    table_name TEXT NOT NULL,
    order_count INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    opened_at TIMESTAMPTZ NOT NULL,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS bills_paid_idx ON bills(paid_at)`,
  // 'cash' | 'promptpay'
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'cash'`,
  // Shop settings, one JSON value per key: 'shop', 'shop_logo', 'payment', 'payment_qr_image'
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
];

// ---------- several shops (005 and 006) ----------
// Everything that was saved before there were shops belongs to this one.
export const FIRST_SHOP = 1;

// images too: a picture that no menu item uses any more is deleted, and a shop
// must never delete one of another shop.
const SHOP_TABLES = ['categories', 'menu_items', 'tables', 'orders', 'order_items', 'service_requests', 'bills', 'settings', 'images'];

// Counts the rows of a table per shop, 1, 2, 3 ..., for the number that people
// see. The database does it itself, in the transaction that saves the row: no
// number is given out twice or lost, and the version before gets them as well.
// Rows from before that keep the number they were known by, their id.
const countPerShop = (table, column, last) => [
  `ALTER TABLE ${table} ADD COLUMN ${column} INTEGER`,
  `UPDATE ${table} SET ${column} = id`,
  `UPDATE shops SET ${last} = (SELECT COALESCE(MAX(${column}), 0) FROM ${table})`,
  `CREATE UNIQUE INDEX ${table}_no_idx ON ${table}(shop_id, ${column})`,
  `CREATE FUNCTION next_${column}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE shops SET ${last} = ${last} + 1 WHERE id = NEW.shop_id RETURNING ${last} INTO NEW.${column};
    RETURN NEW;
  END $$`,
  `CREATE TRIGGER ${table}_no BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION next_${column}()`,
];

// A row can only point to a row of its own shop. The database checks that
// without row security, so the shop has to be part of the reference.
// whenDeleted: what happens to the row when the other one is deleted.
const withinShop = (table, column, other, whenDeleted) => [
  `ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${table}_${column}_fkey`,
  `ALTER TABLE ${table} ADD CONSTRAINT ${table}_${column}_fkey FOREIGN KEY (shop_id, ${column}) REFERENCES ${other}(shop_id, id) ON DELETE ${whenDeleted}`,
];

// inShop() in db.js works with this role instead of the owner of the tables:
// owners, and on Neon every role that Neon makes, may skip row security.
export const SHOP_ROLE = 'mobile_order_shop';
const CURRENT_SHOP = `NULLIF(current_setting('app.shop_id', true), '')::int`;

const rowSecurity = (table) => [
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${table} TO ${SHOP_ROLE}`,
  `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`,
  // Without a shop it sees nothing.
  `CREATE POLICY own_shop ON ${table} TO ${SHOP_ROLE} USING (shop_id = ${CURRENT_SHOP}) WITH CHECK (shop_id = ${CURRENT_SHOP})`,
  // For query() in db.js, the migrations, and the version before.
  `CREATE POLICY every_shop ON ${table} TO CURRENT_USER USING (true) WITH CHECK (true)`,
];

// Changes to the database, each applied once and in order, on the first request
// to a new version. The version before must keep working after them (pages that
// are still open, going back to it): add columns and tables, never rename or
// drop. Previews on Vercel have a database of their own.
// `busy` names the tables a change touches that customers use all the time, new
// references to them included. Without it every table is locked.
export const MIGRATIONS = [
  { id: '001-base', sql: BASE },
  {
    // The bill an order was paid on. NULL = not paid yet.
    id: '002-order-bill',
    sql: [
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS bill_id INTEGER REFERENCES bills(id) ON DELETE SET NULL`,
      `CREATE INDEX IF NOT EXISTS orders_bill_idx ON orders(bill_id)`,
    ],
  },
  {
    id: '003-back-office',
    sql: [
      // When the back office acknowledged a new order. NULL = still an alert.
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS acked_at TIMESTAMPTZ`,
      // Cash the customer handed over. NULL = paid another way or not entered.
      `ALTER TABLE bills ADD COLUMN IF NOT EXISTS cash_received DOUBLE PRECISION`,
      // A cancelled bill stays in the history with its reason, but is no sale.
      `ALTER TABLE bills ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ`,
      `ALTER TABLE bills ADD COLUMN IF NOT EXISTS void_reason TEXT`,
      // Uploaded menu pictures (images.js). id = hash of the picture.
      `CREATE TABLE IF NOT EXISTS images (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    ],
  },
  {
    // Prices with satang. DOUBLE PRECISION and not NUMERIC, because NUMERIC
    // reaches the program as text, and the version that is live would then
    // glue amounts together instead of adding them. money.js rounds them.
    id: '004-decimal-prices',
    sql: [
      'ALTER TABLE menu_items ALTER COLUMN price TYPE DOUBLE PRECISION',
      'ALTER TABLE orders ALTER COLUMN total TYPE DOUBLE PRECISION',
      'ALTER TABLE order_items ALTER COLUMN unit_price TYPE DOUBLE PRECISION, ALTER COLUMN line_total TYPE DOUBLE PRECISION',
      'ALTER TABLE bills ALTER COLUMN total TYPE DOUBLE PRECISION',
    ],
  },
  {
    id: '005-shops',
    sql: [
      // slug: its name in addresses. status: 'active' | 'suspended'.
      // last_order_no, last_bill_no: the last numbers it gave out.
      `CREATE TABLE shops (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'active',
        last_order_no INTEGER NOT NULL DEFAULT 0,
        last_bill_no INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `INSERT INTO shops (slug) VALUES ('main')`,
      // The default fills the rows that are there, and those that the version
      // before adds. It has to go before a second shop opens: a row that was
      // saved without its shop would end up in the first one.
      ...SHOP_TABLES.map((table) => `ALTER TABLE ${table} ADD COLUMN shop_id INTEGER DEFAULT ${FIRST_SHOP} REFERENCES shops(id)`),
      ...countPerShop('orders', 'order_no', 'last_order_no'),
      ...countPerShop('bills', 'bill_no', 'last_bill_no'),
      // The primary key since 007.
      'CREATE UNIQUE INDEX settings_shop_key_idx ON settings(shop_id, key)',

      // People and what they may do, for signing in with an account of one's
      // own instead of the shared PIN (accounts.js).
      `CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        password_hash TEXT,
        is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      'CREATE UNIQUE INDEX users_email_idx ON users(lower(email))',
      `CREATE TABLE shop_members (
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        user_id INTEGER NOT NULL REFERENCES users(id),
        role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier', 'kitchen')),
        pin_hash TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (shop_id, user_id)
      )`,
      // Who did what. shop_id NULL = something on the platform, not in one shop.
      `CREATE TABLE audit_logs (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER REFERENCES shops(id),
        user_id INTEGER REFERENCES users(id),
        action TEXT NOT NULL,
        detail JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      'CREATE INDEX audit_logs_shop_idx ON audit_logs(shop_id, created_at)',
    ],
  },
  {
    // Every row has its shop and its number by now, so from here on it must.
    id: '006-shop-required',
    sql: [
      ...SHOP_TABLES.map((table) => `ALTER TABLE ${table} ALTER COLUMN shop_id SET NOT NULL`),
      'ALTER TABLE orders ALTER COLUMN order_no SET NOT NULL',
      'ALTER TABLE bills ALTER COLUMN bill_no SET NOT NULL',
    ],
  },
  {
    id: '007-within-shop',
    sql: [
      'ALTER TABLE settings DROP CONSTRAINT settings_pkey',
      'ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY USING INDEX settings_shop_key_idx',
      ...['categories', 'menu_items', 'tables', 'orders', 'bills'].map((table) => `CREATE UNIQUE INDEX ${table}_shop_idx ON ${table}(shop_id, id)`),
      ...withinShop('menu_items', 'category_id', 'categories', 'SET NULL (category_id)'),
      ...withinShop('orders', 'table_id', 'tables', 'CASCADE'),
      ...withinShop('orders', 'bill_id', 'bills', 'SET NULL (bill_id)'),
      ...withinShop('order_items', 'order_id', 'orders', 'CASCADE'),
      ...withinShop('order_items', 'menu_item_id', 'menu_items', 'SET NULL (menu_item_id)'),
      ...withinShop('service_requests', 'table_id', 'tables', 'CASCADE'),
      ...withinShop('bills', 'table_id', 'tables', 'SET NULL (table_id)'),
      // For what the pages ask for all the time.
      'CREATE INDEX orders_shop_status_idx ON orders(shop_id, status)',
      'CREATE INDEX service_requests_shop_status_idx ON service_requests(shop_id, status)',
      'CREATE INDEX bills_shop_paid_idx ON bills(shop_id, paid_at)',
    ],
  },
  {
    // The second lock on the door, for a query that forgets to name its shop.
    id: '008-row-security',
    sql: [
      // Roles belong to the whole server: another database may have made it.
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${SHOP_ROLE}') THEN CREATE ROLE ${SHOP_ROLE} NOLOGIN; END IF;
      END $$`,
      `GRANT ${SHOP_ROLE} TO CURRENT_USER`,
      `GRANT USAGE ON SCHEMA public TO ${SHOP_ROLE}`,
      ...SHOP_TABLES.flatMap(rowSecurity),
      ...['categories', 'menu_items', 'tables', 'orders', 'order_items', 'service_requests', 'bills'].map((table) => `GRANT USAGE ON SEQUENCE ${table}_id_seq TO ${SHOP_ROLE}`),
      // The role has no rights on the shops themselves, only these two count there.
      ...['next_order_no', 'next_bill_no'].map((name) => `ALTER FUNCTION ${name}() SECURITY DEFINER SET search_path = public, pg_temp`),
    ],
  },
  {
    // Signing in with an account of one's own (accounts.js). The shop role gets no
    // rights on any of these: only the hashes of secrets are kept, but still.
    id: '009-accounts',
    busy: ['shops'],
    sql: [
      // When the owner closed the PIN that everybody shared. Nothing reads it since that
      // PIN is gone, but the version before still does: a shop without it would open again.
      'ALTER TABLE shops ADD COLUMN shared_pin_closed_at TIMESTAMPTZ',
      // Computers and tablets of a shop, where people sign in with their PIN.
      `CREATE TABLE devices (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at TIMESTAMPTZ,
        UNIQUE (shop_id, id)
      )`,
      // id = hash of the secret in the cookie. user_id NULL = the old shared PIN, signs nobody in.
      // Whoever leaves the shop is signed out with it, and a device as well.
      `CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        user_id INTEGER,
        device_id INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (shop_id, user_id) REFERENCES shop_members(shop_id, user_id) ON DELETE CASCADE,
        FOREIGN KEY (shop_id, device_id) REFERENCES devices(shop_id, id) ON DELETE CASCADE
      )`,
      'CREATE INDEX sessions_member_idx ON sessions(shop_id, user_id)',
      // Works once, for choosing a password. id = hash of the secret in the link.
      `CREATE TABLE password_links (
        id TEXT PRIMARY KEY,
        shop_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (shop_id, user_id) REFERENCES shop_members(shop_id, user_id) ON DELETE CASCADE
      )`,
      // Wrong passwords and PINs (tries.js). name = hash of what was tried.
      'CREATE TABLE sign_in_tries (name TEXT PRIMARY KEY, tries INTEGER NOT NULL, until TIMESTAMPTZ NOT NULL)',
    ],
  },
  {
    // More than one shop. From here on every row has to say whose it is: with the
    // default of 005 it would end up in the first shop when that is forgotten.
    id: '010-platform',
    busy: [...SHOP_TABLES, 'shops', 'sessions'],
    sql: [
      ...SHOP_TABLES.map((table) => `ALTER TABLE ${table} ALTER COLUMN shop_id DROP DEFAULT`),
      // The shop of somebody else that a platform admin is looking at (platform.js).
      'ALTER TABLE sessions ADD COLUMN viewing_shop_id INTEGER REFERENCES shops(id), ADD COLUMN viewing_until TIMESTAMPTZ',
    ],
  },
  {
    // What a shop has in stock and what dishes take from it (stock.js). The version
    // before knows nothing of it: while that one runs, orders take nothing.
    id: '011-stock-items',
    busy: ['shops', 'menu_items', 'orders'],
    sql: [
      // qty and low_at are in `unit`; 1 pack_name = pack_size of them. low_at: warn
      // when this much or less is left. stops_sale: at 0, what uses it is sold out.
      `CREATE TABLE stock_items (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit TEXT NOT NULL,
        pack_name TEXT NOT NULL DEFAULT '',
        pack_size NUMERIC(12,3),
        qty NUMERIC(12,3) NOT NULL DEFAULT 0,
        low_at NUMERIC(12,3) NOT NULL DEFAULT 0,
        stops_sale BOOLEAN NOT NULL DEFAULT TRUE,
        UNIQUE (shop_id, id)
      )`,
      // How much one plate takes: always, or ('option_group' filled in) only with
      // this choice. By name, like the options of a dish and of an order.
      `CREATE TABLE stock_uses (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        stock_item_id INTEGER NOT NULL,
        menu_item_id INTEGER NOT NULL,
        option_group TEXT NOT NULL DEFAULT '',
        option_choice TEXT NOT NULL DEFAULT '',
        qty NUMERIC(12,3) NOT NULL CHECK (qty > 0),
        UNIQUE (shop_id, stock_item_id, menu_item_id, option_group, option_choice),
        FOREIGN KEY (shop_id, stock_item_id) REFERENCES stock_items(shop_id, id) ON DELETE CASCADE,
        FOREIGN KEY (shop_id, menu_item_id) REFERENCES menu_items(shop_id, id) ON DELETE CASCADE
      )`,
      'CREATE INDEX stock_uses_dish_idx ON stock_uses(shop_id, menu_item_id)',
      // Every change. kind: 'in' | 'out' | 'count' by hand, 'order' | 'return' by an order.
      `CREATE TABLE stock_changes (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id),
        stock_item_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        change NUMERIC(12,3) NOT NULL,
        left_after NUMERIC(12,3) NOT NULL,
        order_id INTEGER,
        by_name TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        FOREIGN KEY (shop_id, stock_item_id) REFERENCES stock_items(shop_id, id) ON DELETE CASCADE,
        FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE CASCADE
      )`,
      'CREATE INDEX stock_changes_item_idx ON stock_changes(shop_id, stock_item_id, id)',
      'CREATE INDEX stock_changes_order_idx ON stock_changes(shop_id, order_id)',
      ...['stock_items', 'stock_uses', 'stock_changes'].flatMap((table) => [...rowSecurity(table), `GRANT USAGE ON SEQUENCE ${table}_id_seq TO ${SHOP_ROLE}`]),
    ],
  },
  {
    // The history of the stock stays true: every line keeps the units of its moment,
    // and things are retired instead of deleted. Goes live together with 011, so no
    // version before it writes to these tables.
    id: '012-stock-history',
    busy: ['stock_items', 'stock_changes'],
    sql: [
      // unit_estimated: from before this, when only the units of today were known.
      // details: what was edited, see changesOf in stock.js. More kinds: 'edit' | 'retire' | 'restore'.
      `ALTER TABLE stock_changes ADD COLUMN unit TEXT, ADD COLUMN pack_name TEXT NOT NULL DEFAULT '', ADD COLUMN pack_size NUMERIC(12,3),
        ADD COLUMN unit_estimated BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN details JSONB`,
      `UPDATE stock_changes c SET unit = s.unit, pack_name = s.pack_name, pack_size = s.pack_size, unit_estimated = TRUE
       FROM stock_items s WHERE s.shop_id = c.shop_id AND s.id = c.stock_item_id`,
      'ALTER TABLE stock_changes ALTER COLUMN unit SET NOT NULL',
      'ALTER TABLE stock_items ADD COLUMN retired_at TIMESTAMPTZ',
      // Two people could save the same name at the same moment.
      `UPDATE stock_items s SET name = s.name || ' (' || s.id || ')' WHERE EXISTS (
         SELECT 1 FROM stock_items first WHERE first.shop_id = s.shop_id AND lower(first.name) = lower(s.name) AND first.id < s.id)`,
      'CREATE UNIQUE INDEX stock_items_name_idx ON stock_items(shop_id, lower(name)) WHERE retired_at IS NULL',
    ],
  },
  {
    id: '013-stock-reasons',
    busy: ['stock_changes'],
    sql: [
      // One of OUT_REASONS in shared/stock.js, for 'out' only. NULL: from before it was asked.
      'ALTER TABLE stock_changes ADD COLUMN reason TEXT',
      // What there was when the thing was added, always its first line, is a kind of its own.
      `UPDATE stock_changes c SET kind = 'start' WHERE kind = 'count'
       AND NOT EXISTS (SELECT 1 FROM stock_changes b WHERE b.shop_id = c.shop_id AND b.stock_item_id = c.stock_item_id AND b.id < c.id)`,
    ],
  },
  {
    // What a choice takes from the stock hangs on an id, and no longer on its
    // name: see choices.js. The version before ignores the ids, and a dish that it
    // saves loses them.
    id: '014-choice-ids',
    busy: ['menu_items', 'stock_uses'],
    sql: [
      `UPDATE menu_items SET options = (
         SELECT jsonb_agg(g.value || jsonb_build_object('choices', (
           SELECT COALESCE(jsonb_agg(c.value || jsonb_build_object('id', gen_random_uuid()) ORDER BY c.n), '[]')
           FROM jsonb_array_elements(g.value->'choices') WITH ORDINALITY c(value, n))) ORDER BY g.n)
         FROM jsonb_array_elements(options) WITH ORDINALITY g(value, n))
       WHERE options <> '[]'`,
      // '' = every time. The names stay, to say which choice it was once that is gone.
      `ALTER TABLE stock_uses ADD COLUMN option_choice_id TEXT NOT NULL DEFAULT ''`,
      // A choice that had been renamed already gets an id that nothing has: the
      // stock page says that it is gone.
      `UPDATE stock_uses u SET option_choice_id = COALESCE((
         SELECT c->>'id' FROM menu_items i, jsonb_array_elements(i.options) g, jsonb_array_elements(g->'choices') c
         WHERE i.shop_id = u.shop_id AND i.id = u.menu_item_id AND g->>'name' = u.option_group AND c->>'name' = u.option_choice LIMIT 1
       ), gen_random_uuid()::text) WHERE option_group <> ''`,
      // Unique by name until now.
      `DO $$ DECLARE rule TEXT; BEGIN
         SELECT conname INTO STRICT rule FROM pg_constraint WHERE conrelid = 'stock_uses'::regclass AND contype = 'u';
         EXECUTE format('ALTER TABLE stock_uses DROP CONSTRAINT %I', rule);
       END $$`,
      'CREATE UNIQUE INDEX stock_uses_choice_idx ON stock_uses(shop_id, stock_item_id, menu_item_id, option_choice_id)',
    ],
  },
  // 011 to 014 are the stock.
  {
    // People who ask for a shop (applications.js). The shop role gets no rights on it.
    id: '015-shop-applications',
    busy: ['shops'],
    sql: [
      // token_hash: of the secret that the applicant got. status: 'pending' | 'approved' | 'rejected'.
      // What came of it: opened_shop_id, its owner (user_id), and whether that account was made for it.
      `CREATE TABLE shop_applications (
        id SERIAL PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        shop_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        province TEXT NOT NULL,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT NOT NULL,
        line_id TEXT NOT NULL DEFAULT '',
        table_count TEXT NOT NULL DEFAULT '',
        page_url TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        consent_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        reason TEXT NOT NULL DEFAULT '',
        decided_at TIMESTAMPTZ,
        decided_by INTEGER REFERENCES users(id),
        opened_shop_id INTEGER REFERENCES shops(id),
        user_id INTEGER REFERENCES users(id),
        new_account BOOLEAN NOT NULL DEFAULT FALSE
      )`,
      'CREATE INDEX shop_applications_status_idx ON shop_applications(status)',
    ],
  },
];

const isEmpty = async (db) =>
  !(await db.query('SELECT 1 FROM categories UNION ALL SELECT 1 FROM tables LIMIT 1')).rows.length;

const appliedMigrations = async (db) => new Set((await db.query('SELECT id FROM schema_migrations')).rows.map((r) => r.id));

// Takes all tables (or only `busy` ones) before the first one is changed. Customers may be ordering at
// this moment: an order that is being saved holds some tables and waits for the
// next, which this may hold already. Then the order goes first: this lets go of
// every table and tries again.
async function lockTables(db, busy) {
  const { rows: [{ tables }] } = await db.query(
    `SELECT string_agg(quote_ident(tablename), ', ') AS tables FROM pg_tables
     WHERE schemaname = 'public' AND pg_has_role(tableowner, 'USAGE') AND ($1::text[] IS NULL OR tablename = ANY($1))`, [busy]);
  await db.query(`SET LOCAL lock_timeout = '100ms'`);
  for (let tries = 1; ; tries++) {
    await db.query('SAVEPOINT nothing_locked');
    try {
      return await db.query(`LOCK TABLE ${tables} IN ACCESS EXCLUSIVE MODE`);
    } catch (err) {
      const waitedTooLong = err.code === '55P03';
      if (!waitedTooLong || tries === 50) throw err;
      await db.query('ROLLBACK TO SAVEPOINT nothing_locked');
    }
  }
}

export async function migrate(client) {
  // Usually everything is applied already and this one query is all it takes.
  const applied = await appliedMigrations(client).catch(() => new Set());
  if (MIGRATIONS.every((m) => applied.has(m.id))) return;

  await client.tx(async (db) => {
    // Several servers can start at the same moment; only one may migrate.
    await db.query('SELECT pg_advisory_xact_lock(727274)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const done = await appliedMigrations(db);
    const pending = MIGRATIONS.filter((m) => !done.has(m.id));
    if (!pending.length) return;
    await lockTables(db, pending.every((m) => m.busy) ? [...new Set(pending.flatMap((m) => m.busy))] : null);
    for (const m of pending) {
      for (const stmt of m.sql) await db.query(stmt);
      await db.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
      console.log(`Database migration applied: ${m.id}`);
    }
    // Only a new installation, never a shop that has emptied its menu.
    if (!done.size && await isEmpty(db)) {
      await addSampleMenu(db, FIRST_SHOP);
      // For the version before, see shared_pin_closed_at above.
      await db.query('UPDATE shops SET shared_pin_closed_at = now()');
    }
  });
}

// Versions before 002-order-bill saved a bill without marking its orders. One of
// them can run again after this one (when going back to it), so this repairs
// their bills at every start: an order placed while the bill was open belongs
// to that bill.
export const linkOldBills = (db) =>
  db.query(`
    UPDATE orders o SET bill_id = b.id FROM bills b
    WHERE o.bill_id IS NULL AND o.status <> 'cancelled' AND o.table_id = b.table_id
      AND o.created_at >= b.opened_at AND o.created_at <= b.paid_at
      AND NOT EXISTS (SELECT 1 FROM orders linked WHERE linked.bill_id = b.id)`);

// What /apply promises: an application that was turned down is not kept for good.
// At every start, which is many times a day.
export const forgetOldApplications = (db) =>
  db.query(`DELETE FROM shop_applications WHERE status = 'rejected' AND decided_at < now() - $1 * INTERVAL '1 day'`, [KEEP_DAYS]);
