// Several shops: the page for all of them, the shop in the address, looking at one
// without changing anything, and what a suspended shop still shows.
import { expect, offStandard, openAdmin, order, api, pageOverflow, smallTargets, newTable, test, useCookie } from './helpers.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';
let count = 0;

// Somebody who looks after all shops, signed in on this page.
async function openPlatform(page, site) {
  const admin = await site.person({ name: 'โย', email: `yo${++count}@example.com`, password: PASSWORD });
  await site.query('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
  await useCookie(page, admin.cookie);
  await page.goto('/platform');
  return admin;
}
// Another shop with an owner: { id, slug, owner }.
async function shopWith(site, { name = 'ครัวบ้านสวน', items = true } = {}) {
  const slug = `garden-${++count}`;
  const { rows: [{ id }] } = await site.query('INSERT INTO shops (slug, shared_pin_closed_at) VALUES ($1, now()) RETURNING id', [slug]);
  await site.query(`INSERT INTO settings (shop_id, key, value) VALUES ($1, 'shop', $2)`, [id, JSON.stringify({ name })]);
  await site.query(`INSERT INTO tables (shop_id, name, token) VALUES ($1, 'โต๊ะสวน', $2)`, [id, `qr-${slug}`]);
  if (items) await site.query(`INSERT INTO menu_items (shop_id, name, price) VALUES ($1, 'ส้มตำ', 50)`, [id]);
  return { id, slug, name, owner: await site.person({ shopId: id, name: 'สมใจ', email: `${slug}@example.com` }) };
}
const card = (page, slug) => page.locator('.shop-card', { hasText: `/s/${slug} ` });

test('from opening a shop to its owner in their own back office', async ({ page, site, browser }) => {
  await openPlatform(page, site);
  await page.getByRole('button', { name: 'เปิดร้านใหม่' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'เปิดร้าน' }).click();
  await expect(dialog.getByText('ใส่ชื่อร้าน')).toBeVisible();
  await dialog.getByLabel(/^ชื่อร้าน \(/).fill('ก๋วยเตี๋ยวเรือ');
  await dialog.getByLabel(/^ชื่อร้านในที่อยู่เว็บ/).fill('ก๋วยเตี๋ยว');
  await expect(dialog.getByText(/ใช้ได้เฉพาะ a-z/)).toBeVisible();
  await dialog.getByLabel(/^ชื่อร้านในที่อยู่เว็บ/).fill('Boat-Noodles');
  await expect(dialog.getByText(/\/s\/boat-noodles\/admin$/)).toBeVisible();
  await dialog.getByLabel(/^ชื่อเจ้าของร้าน/).fill('ป้าแดง');
  await dialog.getByLabel(/^อีเมล/).fill('daeng@example.com');
  await dialog.getByLabel(/^ใส่เมนูตัวอย่าง/).check();
  await dialog.getByRole('button', { name: 'เปิดร้าน' }).click();
  await expect(dialog.getByText(/ภายใน 7 วัน/)).toBeVisible();
  const link = await dialog.getByLabel('ลิงก์ตั้งรหัสผ่าน').inputValue();
  await page.keyboard.press('Escape');
  await expect(card(page, 'boat-noodles')).toContainText('ยังไม่ตั้งรหัสผ่าน');

  const hers = await (await browser.newContext()).newPage();
  await hers.goto(link);
  await hers.getByLabel(/^รหัสผ่านใหม่/).fill(PASSWORD);
  await hers.getByRole('button', { name: 'บันทึกและเข้าสู่ระบบ' }).click();
  await expect(hers).toHaveURL(/\/s\/boat-noodles\/admin\/menu$/);
  await expect(hers.locator('.item-row')).toHaveCount(8);
  await expect(hers.locator('.shop-strip')).toHaveCount(0); // she has one shop
  await hers.goto('/platform');
  await expect(hers.getByRole('heading', { name: 'บัญชีนี้ไม่ใช่แอดมินกลาง' })).toBeVisible();
  await hers.context().close();
});

test('the old addresses go on to the shop of who is signed in, to the same page', async ({ page, site }) => {
  const shop = await shopWith(site);
  await useCookie(page, shop.owner.cookie);
  for (const [from, to] of [['/admin/sales/bills', 'admin/sales/bills'], ['/admin', 'admin/menu'], ['/kitchen', 'kitchen']]) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}/${to}$`));
  }
  await page.getByRole('link', { name: 'กลับหลังร้าน' }).click();
  await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}/admin/menu$`));
  await expect(page.getByText('ส้มตำ')).toBeVisible();

  await page.goto('/s/main/admin');
  await expect(page.getByRole('heading', { name: 'บัญชีนี้ไม่ได้อยู่ในร้านนี้' })).toBeVisible();
  await page.goto('/s/no-such-shop/kitchen');
  await expect(page.getByRole('heading', { name: 'ไม่พบร้านนี้' })).toBeVisible();
  await page.getByRole('link', { name: 'ไปร้านของคุณ' }).click();
  await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}/kitchen$`));
});

test('an owner of two shops goes from one to the other, and two windows do not mix them up', async ({ page, site, context }) => {
  const shop = await shopWith(site);
  await site.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES (1, $1, 'owner')`, [shop.owner.id]);
  await useCookie(page, shop.owner.cookie);
  await page.goto('/admin');
  await expect(page.getByText('ส้มตำ')).toBeVisible();
  await page.getByLabel('ร้านที่กำลังดู').selectOption('main');
  await expect(page).toHaveURL(/\/s\/main\/admin\/menu$/);
  await expect(page.getByText('ชาไทยเย็น')).toBeVisible();
  await expect(page.getByText('ส้มตำ')).toHaveCount(0);

  const other = await context.newPage();
  await other.goto(`/s/${shop.slug}/admin/categories`);
  await other.getByPlaceholder(/หมวดหมู่/).fill('ยำ');
  await other.getByRole('button', { name: /เพิ่ม/ }).click();
  await expect(other.locator('.cat-row')).toHaveCount(1);
  await page.locator('.admin-nav').getByRole('link', { name: 'หมวดหมู่' }).click();
  await expect(page.locator('.cat-row').first()).toBeVisible();
  expect((await site.query(`SELECT shop_id FROM categories WHERE name = 'ยำ'`)).rows).toEqual([{ shop_id: shop.id }]);
});

test('a platform admin looks at a shop and cannot press anything that changes it', async ({ page, site }) => {
  const shop = await shopWith(site);
  await openPlatform(page, site);
  await page.goto(`/s/${shop.slug}/admin`);
  await expect(page.getByRole('heading', { name: 'บัญชีนี้ไม่ได้อยู่ในร้านนี้' })).toBeVisible();
  await page.getByRole('link', { name: 'ไปหน้าแอดมินกลาง' }).click();
  await page.getByRole('button', { name: `ดูหลังร้าน ${shop.name}` }).first().click();
  await expect(page).toHaveURL(/\/admin\/menu$/);
  await expect(page.locator('.shop-strip')).toContainText('แบบอ่านอย่างเดียว');
  for (const name of ['menu', 'categories', 'tables', 'tables/qr', 'staff', 'settings']) {
    await page.goto(page.url().replace(/admin.*/, `admin/${name}`));
    await expect(page.locator('.admin-main .loading')).toHaveCount(0);
    await expect(page.locator('.admin-main :is(button, input, select)').first()).toBeAttached();
    await expect(page.locator('.admin-main :is(button, input, select):enabled')).toHaveCount(0);
  }
  await page.goto(page.url().replace(/admin.*/, 'admin/sales'));
  await expect(page.getByRole('button', { name: 'ดาวน์โหลด CSV' })).toBeEnabled();
  await page.getByRole('link', { name: 'จอครัว' }).click();
  await expect(page.locator('.kds-cols :is(button):enabled')).toHaveCount(0);
  await page.getByRole('link', { name: 'กลับแอดมินกลาง' }).click();
  await expect(page.getByRole('list', { name: 'บันทึกการทำงาน' }).getByRole('listitem').first()).toContainText('เข้าดูหลังร้าน');
});

test('a suspended shop: customers read why, the owner has the sales, and it goes on afterwards', async ({ page, site, browser }) => {
  const shop = await shopWith(site, { name: 'ร้านพักเตา' });
  const customer = await (await browser.newContext()).newPage();
  await customer.goto(`/t/qr-${shop.slug}`);
  await expect(customer.getByText('ส้มตำ')).toBeVisible();

  await openPlatform(page, site);
  await page.getByRole('button', { name: 'ระงับ ร้านพักเตา' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ระงับร้าน' }).click();
  await expect(card(page, shop.slug)).toContainText('ระงับอยู่');
  await expect(customer.getByText(/ปิดรับออเดอร์ผ่านหน้านี้ชั่วคราว/)).toBeVisible({ timeout: 8000 });

  const owner = await (await browser.newContext()).newPage();
  await useCookie(owner, shop.owner.cookie);
  await owner.goto('/admin');
  await expect(owner.locator('.shop-strip')).toContainText('ร้านนี้ถูกระงับชั่วคราว');
  await expect(owner.locator('.admin-nav a')).toHaveText(['โต๊ะ', 'ยอดขาย']);
  await owner.goto('/admin/sales');
  const download = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'ดาวน์โหลด CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^sales-day/);
  await owner.goto('/kitchen');
  await expect(owner).toHaveURL(/\/admin\/tables$/);

  const cook = await (await browser.newContext()).newPage();
  await useCookie(cook, (await site.person({ shopId: shop.id, role: 'kitchen' })).cookie);
  await cook.goto('/kitchen');
  await expect(cook.getByRole('heading', { name: 'ร้านนี้ถูกระงับการใช้งานชั่วคราว' })).toBeVisible();

  await page.getByRole('button', { name: 'เปิด ร้านพักเตา อีกครั้ง' }).click();
  await expect(card(page, shop.slug)).toContainText('เปิดอยู่');
  await expect(customer.getByText('ส้มตำ')).toBeVisible({ timeout: 40_000 });
  await cook.getByRole('button', { name: 'ลองอีกครั้ง' }).click();
  await expect(cook.getByRole('heading', { name: 'ออเดอร์ใหม่' })).toBeVisible();
  for (const p of [customer, owner, cook]) await p.context().close();
});

test('the address of a shop changes, and the owner is still at home', async ({ page, site }) => {
  const admin = await openPlatform(page, site);
  await page.getByRole('button', { name: /^เปลี่ยนที่อยู่/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('yo-kitchen');
  await dialog.getByRole('button', { name: 'บันทึก' }).click();
  await expect(card(page, 'yo-kitchen')).toBeVisible();
  await page.getByRole('link', { name: 'หลังร้านของฉัน' }).click();
  await expect(page).toHaveURL(/\/s\/yo-kitchen\/admin\/menu$/);
  await expect(page.locator('.shop-strip').getByRole('link', { name: 'แอดมินกลาง' })).toBeVisible();
  await site.query(`UPDATE shops SET slug = 'main' WHERE id = 1`);
  expect(admin.id).toBeTruthy();
});

test('the first platform admin comes from the owner of the first shop, with the setup code', async ({ page, site }) => {
  await site.query('UPDATE users SET is_platform_admin = FALSE');
  process.env.OWNER_SETUP_CODE = 'a-long-setup-code';
  await openAdmin(page, '/platform');
  await page.getByLabel(/^รหัสตั้งต้น/).fill('wrong');
  await page.getByRole('button', { name: 'เปิดใช้' }).click();
  await expect(page.getByRole('alert')).toHaveText('รหัสตั้งต้นไม่ถูกต้อง');
  await page.getByLabel(/^รหัสตั้งต้น/).fill('a-long-setup-code');
  await page.getByRole('button', { name: 'เปิดใช้' }).click();
  await expect(page.getByRole('heading', { name: /^ร้านทั้งหมด/ })).toBeVisible();
  delete process.env.OWNER_SETUP_CODE;
  await site.query('UPDATE users SET is_platform_admin = FALSE');
});

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`everything of the platform fits and can be pressed at ${width}px`, async ({ page, site, request }) => {
    await page.setViewportSize({ width, height: 800 });
    const shop = await shopWith(site, { name: 'ร้านข้าวมันไก่ชื่อยาวมากสาขาถนนสุขุมวิทซอยหนึ่งร้อยเอ็ด' });
    await order(request, await newTable(request, `โต๊ะ ${width}`), 'น้ำเปล่า');
    expect(await api(request, 'GET', '/admin/tables')).toBeTruthy();
    const check = async (what) => {
      expect(await pageOverflow(page), `${what} is too wide`).toBeLessThanOrEqual(0);
      expect(await smallTargets(page), what).toEqual([]);
      expect(await offStandard(page), what).toEqual([]);
    };
    await openPlatform(page, site);
    await expect(card(page, shop.slug)).toBeVisible();
    await check('the shops');
    await page.getByRole('button', { name: 'เปิดร้านใหม่' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'เปิดร้าน' }).click();
    await check('opening a shop');
    await page.keyboard.press('Escape');
    await card(page, shop.slug).getByRole('button', { name: /^ดูหลังร้าน/ }).click();
    await expect(page.locator('.shop-strip')).toBeVisible();
    await check('looking at a shop');
    await page.goto(`/s/main/admin/tables`);
    await expect(page.locator('.shop-strip')).toBeVisible();
    await check('the own shop');
  });
}
