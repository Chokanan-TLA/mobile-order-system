import { api, expect, newTable, openAdmin, openTab, order, pageOverflow, smallTargets, test } from './helpers.js';

const SIZES = [[360, 740], [375, 812], [768, 1024], [1024, 768], [1440, 900]];
// A tab of the back office and something on it that is there once it is loaded.
const TABS = [['เมนู', 'ข้าวกะเพรา'], ['หมวดหมู่', 'ชื่อหมวดหมู่'], ['โต๊ะ', 'พิมพ์ QR ทั้งหมด'], ['ยอดขาย', 'ยอดค้างชำระ'], ['ตั้งค่า', 'ตัวอย่างบนบิล']];

let table;
test.beforeAll(async ({ request }) => {
  // Long names and something in every state, so nothing on a page is hidden.
  table = await newTable(request, 'โต๊ะริมหน้าต่างชั้นสอง (โซน VIP ปรับอากาศ)');
  for (const status of ['new', 'preparing', 'ready']) {
    const o = await order(request, table, 'ข้าวกะเพรา', 2, { note: 'ไม่ใส่ผักชี ขอน้ำปลาพริกแยกถ้วยมาด้วยนะครับ' });
    await api(request, 'PATCH', `/orders/${o.id}/status`, { status });
  }
  await api(request, 'POST', `/tables/${table.token}/requests`, { type: 'bill' });
  await api(request, 'POST', `/tables/${table.token}/requests`, { type: 'waiter' });
});
test.afterAll(({ request }) => api(request, 'POST', `/admin/tables/${table.id}/clear`));

for (const [width, height] of SIZES) {
  test(`${width}px: no page scrolls sideways and everything to press is at least 44px high`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const check = async (where) => {
      expect(await pageOverflow(page), `sideways scroll: ${where}`).toBe(0);
      expect(await smallTargets(page), `small buttons: ${where}`).toEqual([]);
    };
    await openAdmin(page);
    for (const [tab, content] of TABS) {
      await openTab(page, tab);
      await expect(page.locator('main').getByText(content).or(page.getByLabel(content)).locator('visible=true').first()).toBeVisible();
      await check(tab);
    }
    await page.goto('/kitchen');
    await expect(page.locator('.kds-call')).toHaveCount(2);
    await check('จอครัว');
    await page.goto(`/t/${table.token}`);
    await expect(page.getByText('ข้าวกะเพรา')).toBeVisible();
    await check('หน้าลูกค้า');
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('five tabs with icons stay at the bottom, with a badge for bill requests', async ({ page }) => {
    await openAdmin(page);
    const nav = page.locator('.admin-nav');
    await expect(nav.getByRole('button')).toHaveCount(5);
    await expect(nav.locator('svg:visible')).toHaveCount(5);
    await expect(nav.getByRole('button', { name: 'โต๊ะ' })).toContainText('1');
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
    await expect(page.locator('.bar-col.today')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.bar-col').first()).not.toBeInViewport();
  });
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 768, height: 600 } });

  test('item names stay on one line and the header stays in view', async ({ page, request }) => {
    const { categories } = await api(request, 'GET', '/menu');
    const long = await api(request, 'POST', '/admin/items', { name: 'ข้าวกะเพราหมูกรอบไข่ดาวพิเศษราดน้ำจิ้มซีฟู้ดสูตรคุณยาย', price: 120, category_id: categories[0].id });
    await openAdmin(page);
    const nameHeight = async (name) => (await page.locator('main strong:visible').getByText(name, { exact: true }).boundingBox()).height;
    expect(await nameHeight(long.name)).toBe(await nameHeight('ข้าวผัด'));
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect((await page.locator('.admin-header').boundingBox()).y).toBe(0);
    await api(request, 'DELETE', `/admin/items/${long.id}`);
  });

  test('the kitchen shows the three statuses side by side', async ({ page }) => {
    await openAdmin(page, '/kitchen');
    const boxes = await Promise.all((await page.locator('.kds-col').all()).map((c) => c.boundingBox()));
    expect(boxes).toHaveLength(3);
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
