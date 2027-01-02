import { api, callStaff, emptyRestaurant, expect, newTable, offStandard, openAdmin, openTab, order, pageOverflow, pay, setStatus, smallTargets, test } from './helpers.js';

const SIZES = [[360, 740], [375, 812], [768, 1024], [1024, 768], [1440, 900]];
// The staff pages, and something on each that is there once it is loaded.
const PAGES = [
  ['/admin/menu', '.item-row'], ['/admin/categories', '.cat-row'], ['/admin/stock', '.stock-left strong'], ['/admin/tables', '.table-card'], ['/admin/tables/qr', '.qr-card img'],
  ['/admin/sales', '.bars'], ['/admin/sales/bills', '.bill-row'], ['/admin/staff', '.staff-row'], ['/admin/settings', '.settings-preview'], ['/kitchen', '.kds-call'],
];

test.describe.configure({ mode: 'parallel' }); // these tests only look
let table;
test.beforeAll(async ({ request }) => {
  // Long names and something in every state, so nothing on a page is hidden.
  await emptyRestaurant(request);
  table = await newTable(request, 'โต๊ะริมหน้าต่างชั้นสอง (โซน VIP ปรับอากาศ)');
  await setStatus(request, await order(request, table, 'ข้าวกะเพรา', 25), 'served');
  await pay(request, table);
  for (const status of ['new', 'preparing', 'ready']) {
    const o = await order(request, table, 'ข้าวกะเพรา', 2, { note: 'ไม่ใส่ผักชี ขอน้ำปลาพริกแยกถ้วยมาด้วยนะครับ' });
    await setStatus(request, o, status);
  }
  const [dish] = (await api(request, 'GET', '/admin/menu')).items;
  const uses = ['หมู', 'กุ้ง'].map((choice) => ({ menu_item_id: dish.id, option_group: 'เลือกเนื้อสัตว์', option_choice: choice, qty: 0.125 }));
  // A worker may come here more than once, and no two things have the same name.
  const beer = { name: `เบียร์ขวดใหญ่ตราช้างสามเชือก (ฝากขายจากร้านข้างๆ) ${Date.now()}`, unit: 'ขวด', pack_name: 'ลัง', pack_size: 12, qty: 1_234_567, low_at: 2_000_000, uses };
  await api(request, 'POST', '/admin/stock', beer);
  await callStaff(request, table, 'bill');
  await callStaff(request, table, 'waiter');
});
test.afterAll(({ request }) => api(request, 'POST', `/admin/tables/${table.id}/clear`));

for (const [width, height] of SIZES) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height } });
    const check = async (page, where) => {
      expect(await pageOverflow(page), `sideways scroll: ${where}`).toBe(0);
      expect(await smallTargets(page), `small buttons: ${where}`).toEqual([]);
      expect(await offStandard(page), `not the standard: ${where}`).toEqual([]);
    };

    test('no page scrolls sideways and everything to press is at least 44px high', async ({ page }) => {
      for (const [path, content] of PAGES) {
        await openAdmin(page, path);
        await expect(page.locator(content).first()).toBeVisible();
        await check(page, path);
      }
    });

    test('neither do the windows over a page', async ({ page }) => {
      await openAdmin(page, '/admin/menu');
      await page.getByRole('button', { name: 'แก้ไข ข้าวกะเพรา' }).click();
      await check(page, 'item editor');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'ดูอีก 2 รายการ' }).click();
      await check(page, 'all alerts');
      await page.getByRole('region', { name: 'แจ้งเตือน' }).getByRole('button', { name: 'เช็คบิล' }).click();
      await expect(page.locator('.receipt')).toBeVisible();
      await check(page, 'bill');
      await page.getByRole('radio', { name: 'เงินสด' }).check();
      await check(page, 'bill, way to pay chosen');
      await page.getByRole('button', { name: 'รับเงินสด' }).click();
      await page.getByRole('button', { name: '+1,000' }).click();
      await check(page, 'cash');

      await page.goto('/admin/stock');
      await page.getByRole('button', { name: 'แก้ไข' }).first().click();
      await check(page, 'something in stock');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'ปรับสต็อก' }).first().click();
      await check(page, 'changing the stock');
      await page.getByRole('button', { name: 'ตัดออก' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'บันทึก' }).click();
      await check(page, 'taking out of the stock, with what is missing');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'ประวัติ' }).first().click();
      await expect(page.locator('.stock-moves li').first()).toBeVisible();
      await check(page, 'history of the stock');

      await page.goto('/admin/sales/bills');
      await page.locator('.bill-row').first().click();
      await check(page, 'bill from the history');
      await page.getByRole('button', { name: 'ยกเลิกบิล' }).click();
      await check(page, 'cancelling a bill');
    });

    test('nor does what a customer sees', async ({ page }) => {
      await page.goto(`/t/${table.token}`);
      await page.getByRole('button', { name: /ข้าวกะเพรา/ }).click();
      await check(page, 'options of a dish');
      await page.getByRole('dialog').getByRole('button', { name: /เพิ่มลงตะกร้า/ }).click();
      await check(page, 'menu, with the cart button');
      await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
      await check(page, 'cart');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /ออเดอร์ของฉัน/ }).click();
      await expect(page.locator('.order-card').first()).toBeVisible();
      await check(page, 'my orders');
      await page.getByRole('button', { name: /เช็คบิล/ }).click();
      await expect(page.locator('.bill-lines')).toBeVisible();
      await check(page, 'bill of the customer');
    });
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the tabs with icons stay at the bottom, with the number of tables that call', async ({ page }) => {
    await openAdmin(page);
    const nav = page.locator('.admin-nav');
    await expect(nav.getByRole('link')).toHaveCount(7);
    await expect(nav.locator('svg:visible')).toHaveCount(7);
    await expect(nav.getByRole('link', { name: 'โต๊ะ' })).toContainText('1'); // one table, two calls
    await page.mouse.wheel(0, 600);
    const box = await nav.boundingBox();
    expect(box.y + box.height).toBe(812);
  });

  test('categories are cards with the name on its own line', async ({ page }) => {
    await openAdmin(page);
    await openTab(page, 'หมวดหมู่');
    const card = page.locator('.cat-row').first();
    const [name, number] = [await card.getByLabel('ชื่อหมวดหมู่').boundingBox(), await card.getByLabel('ลำดับ').boundingBox()];
    expect(name.width).toBeGreaterThan(300);
    expect(number.y).toBeGreaterThanOrEqual(name.y + name.height);
  });

  test('the kitchen shows one status at a time, with the number of orders on each tab', async ({ page }) => {
    await openAdmin(page, '/kitchen');
    const tabs = page.locator('.kds-tabs');
    await expect(tabs.getByRole('button')).toHaveText([/ออเดอร์ใหม่\s*1/, /กำลังทำ\s*1/, /พร้อมเสิร์ฟ\s*1/]);
    await expect(page.getByRole('button', { name: 'เริ่มทำ' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'เสิร์ฟแล้ว' })).toBeHidden();
    await tabs.getByRole('button', { name: 'พร้อมเสิร์ฟ' }).click();
    await expect(page.getByRole('button', { name: 'เสิร์ฟแล้ว' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'เริ่มทำ' })).toBeHidden();
  });

  test('the daily chart opens at today', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00+07:00')); // the end of a month is off-screen to the right
    await openAdmin(page);
    await openTab(page, 'ยอดขาย');
    await page.locator('.chart').scrollIntoViewIfNeeded();
    // At the end of a month a fraction of a pixel can be outside.
    await expect(page.locator('.bar-col.today')).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.bar-col').first()).not.toBeInViewport();
  });
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 768, height: 600 } });

  test('item names stay on one line and the header stays in view', async ({ page, request }) => {
    const { categories } = await api(request, 'GET', '/admin/menu');
    const long = await api(request, 'POST', '/admin/items', { name: 'ข้าวกะเพราหมูกรอบไข่ดาวพิเศษราดน้ำจิ้มซีฟู้ดสูตรคุณยาย', price: 120, category_id: categories[0].id });
    await openAdmin(page);
    const nameHeight = async (name) => (await page.locator('.item-row').getByText(name, { exact: true }).boundingBox()).height;
    expect(await nameHeight(long.name)).toBe(await nameHeight('ข้าวผัด'));
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect((await page.locator('.admin-header').boundingBox()).y).toBe(0);
    await api(request, 'DELETE', `/admin/items/${long.id}`);
  });

  test('the kitchen shows the three statuses side by side', async ({ page }) => {
    await openAdmin(page, '/kitchen');
    await expect(page.locator('.kds-col')).toHaveCount(3);
    const boxes = await Promise.all((await page.locator('.kds-col').all()).map((c) => c.boundingBox()));
    expect(new Set(boxes.map((b) => b.y)).size).toBe(1);
    await expect(page.locator('.kds-tabs')).toBeHidden();
  });
});

test('desktop: the header and the page have the same edges, and settings fill both columns', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page);
  const head = await page.locator('.page-head').boundingBox();
  const title = await page.getByRole('heading', { level: 1 }).boundingBox();
  const logout = await page.getByRole('button', { name: 'ออกจากระบบ' }).boundingBox();
  expect(title.x).toBe(head.x);
  expect(logout.x + logout.width).toBe(head.x + head.width);

  await openTab(page, 'ตั้งค่า');
  const form = await page.locator('.settings-card').first().boundingBox();
  const preview = await page.locator('.settings-preview').boundingBox();
  expect(form.x).toBe(head.x);
  expect(preview.x + preview.width).toBe(head.x + head.width);
  expect(preview.y).toBe(form.y);
});
