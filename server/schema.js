// The tables as first released. Every statement is safe to run again, so this
// also works on databases created before the migrations list below existed.
const BASE = [
  `CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  // options: [{ name, required, max, choices: [{ name, price }] }]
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

// Changes to the database, each applied once and in order, on the first request
// to a new version. The version before must keep working after them (pages that
// are still open, going back to it): add columns and tables, never rename or
// drop. Previews on Vercel have a database of their own.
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
];

const appliedMigrations = async (db) => new Set((await db.query('SELECT id FROM schema_migrations')).rows.map((r) => r.id));

export async function migrate(client) {
  // Usually everything is applied already and this one query is all it takes.
  const applied = await appliedMigrations(client).catch(() => new Set());
  if (MIGRATIONS.every((m) => applied.has(m.id))) return;

  await client.tx(async (db) => {
    // Several servers can start at the same moment; only one may migrate.
    await db.query('SELECT pg_advisory_xact_lock(727274)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const done = await appliedMigrations(db);
    for (const m of MIGRATIONS.filter((x) => !done.has(x.id))) {
      for (const stmt of m.sql) await db.query(stmt);
      await db.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
      console.log(`Database migration applied: ${m.id}`);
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

export function newToken() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export async function seed(db) {
  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM categories');
  if (rows[0].n > 0) return;

  const cat = async (name, sort) =>
    (await db.query('INSERT INTO categories (name, sort_order) VALUES ($1,$2) RETURNING id', [name, sort])).rows[0].id;
  const main = await cat('อาหารจานเดียว', 1);
  const noodle = await cat('ก๋วยเตี๋ยว', 2);
  const drink = await cat('เครื่องดื่ม', 3);

  const spicy = { name: 'ระดับความเผ็ด', required: true, max: 1, choices: [
    { name: 'ไม่เผ็ด', price: 0 }, { name: 'เผ็ดน้อย', price: 0 }, { name: 'เผ็ดกลาง', price: 0 }, { name: 'เผ็ดมาก', price: 0 } ] };
  const protein = { name: 'เลือกเนื้อสัตว์', required: true, max: 1, choices: [
    { name: 'หมู', price: 0 }, { name: 'ไก่', price: 0 }, { name: 'กุ้ง', price: 20 }, { name: 'ทะเลรวม', price: 30 } ] };
  const extras = { name: 'เพิ่มเติม', required: false, max: 3, choices: [
    { name: 'ไข่ดาว', price: 10 }, { name: 'ไข่เจียว', price: 15 }, { name: 'พิเศษ (เพิ่มปริมาณ)', price: 20 } ] };
  const size = { name: 'ขนาด', required: true, max: 1, choices: [ { name: 'ธรรมดา', price: 0 }, { name: 'ใหญ่', price: 10 } ] };
  const sweet = { name: 'ความหวาน', required: true, max: 1, choices: [
    { name: 'หวานน้อย', price: 0 }, { name: 'หวานปกติ', price: 0 }, { name: 'ไม่หวาน', price: 0 } ] };
  const noodleType = { name: 'เส้น', required: true, max: 1, choices: [
    { name: 'เส้นเล็ก', price: 0 }, { name: 'เส้นใหญ่', price: 0 }, { name: 'บะหมี่', price: 0 }, { name: 'วุ้นเส้น', price: 0 } ] };

  const items = [
    [main, 'ข้าวกะเพรา', 'ผัดกะเพราใบสด หอมกลิ่นพริกกระเทียม', 60, [protein, spicy, extras]],
    [main, 'ข้าวผัด', 'ข้าวผัดหอมกระทะ เสิร์ฟพร้อมมะนาว', 60, [protein, extras]],
    [main, 'ผัดไทย', 'เส้นจันท์ผัดซอสมะขาม ถั่วงอก กุยช่าย', 70, [protein, extras]],
    [noodle, 'ก๋วยเตี๋ยวต้มยำ', 'น้ำซุปต้มยำรสจัดจ้าน', 60, [noodleType, spicy, size]],
    [noodle, 'ก๋วยเตี๋ยวน้ำใส', 'น้ำซุปกระดูกหมูตุ๋น', 55, [noodleType, size]],
    [drink, 'ชาไทยเย็น', 'ชาไทยเข้มข้น', 45, [sweet, size]],
    [drink, 'กาแฟเย็น', 'กาแฟโรบัสต้าคั่วเข้ม', 50, [sweet, size]],
    [drink, 'น้ำเปล่า', '', 15, []],
  ];
  let i = 0;
  for (const [c, name, desc, price, opts] of items) {
    await db.query(
      'INSERT INTO menu_items (category_id, name, description, price, options, sort_order) VALUES ($1,$2,$3,$4,$5,$6)',
      [c, name, desc, price, JSON.stringify(opts), i++],
    );
  }
  for (let t = 1; t <= 5; t++) {
    await db.query('INSERT INTO tables (name, token) VALUES ($1,$2)', [`โต๊ะ ${t}`, newToken()]);
  }
}
