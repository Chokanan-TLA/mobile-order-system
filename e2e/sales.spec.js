import { api, emptyRestaurant, expect, newTable, openAdmin, order, pay, test } from './helpers.js';

const baht = (n) => `฿${n.toLocaleString('en-US')}`;
const stat = (page, label) => page.locator('.stat').filter({ hasText: label });

test('a sale counts when it is paid; unpaid orders are shown apart', async ({ page, request }) => {
  await emptyRestaurant(request);
  const before = (await api(request, 'GET', '/admin/reports/sales')).quick.today;
  const table = await newTable(request, 'โต๊ะค้างจ่าย');
  await order(request, table, 'น้ำเปล่า', 3); // 45
  await openAdmin(page, '/admin/sales');
  await expect(stat(page, 'ยอดค้างชำระ')).toContainText('฿45');
  await expect(stat(page, 'วันนี้')).toContainText(baht(before));

  await pay(request, table);
  await page.reload();
  await expect(stat(page, 'วันนี้')).toContainText(baht(before + 45));
  await expect(stat(page, 'ยอดค้างชำระ')).toContainText('฿0');
});

test.describe('chart', () => {
  let today;
  test.beforeAll(async ({ request }) => {
    const table = await newTable(request, 'โต๊ะกราฟ');
    await order(request, table, 'ผัดไทย', 20); // 1,400
    await pay(request, table);
    today = baht((await api(request, 'GET', '/admin/reports/sales')).quick.today);
  });
  const tip = (page) => page.locator('.chart-tip');

  test('has an axis with round amounts, and shows the amount of the bar you point at', async ({ page }) => {
    await openAdmin(page, '/admin/sales');
    await expect(page.locator('.chart-axis span').first()).toHaveText('0');
    for (const amount of await page.locator('.chart-axis span').allTextContents()) expect(amount).toMatch(/^(0|[\d,]+00)$/);
    await expect(tip(page)).toBeHidden();
    await page.locator('.bar-col.today').hover();
    await expect(tip(page).locator('strong')).toHaveText(today);
    await expect(tip(page)).toContainText(/บิล$/);
    await page.getByRole('heading', { level: 1 }).hover();
    await expect(tip(page)).toBeHidden();

    // The arrow keys start at today, then go on to its neighbours.
    await page.locator('.bars').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tip(page).locator('strong')).toHaveText(today);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true });
    test('shows the amount of the bar you tap', async ({ page }) => {
      await openAdmin(page, '/admin/sales');
      await page.locator('.bar-col.today').tap();
      await expect(tip(page).locator('strong')).toHaveText(today);
      const box = await tip(page).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    });
  });
});
