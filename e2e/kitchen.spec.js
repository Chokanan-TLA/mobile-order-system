import { emptyRestaurant, expect, newTable, openAdmin, order, refresh, test } from './helpers.js';

test.beforeEach(({ request }) => emptyRestaurant(request));

const column = (page, title) => page.locator('.kds-col').filter({ has: page.getByRole('heading', { name: title }) });

test('an order moves on right away, without waiting for the server', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะครัวทันใจ');
  const { order_no: number } = await order(request, table, 'ผัดไทย');
  let answer;
  await page.route('**/status', async (route) => {
    await new Promise((resolve) => { answer = resolve; });
    await route.continue();
  });
  await openAdmin(page, '/kitchen');
  await expect(column(page, 'ออเดอร์ใหม่')).toContainText(`#${number} ·`);
  await column(page, 'ออเดอร์ใหม่').getByRole('button', { name: 'เริ่มทำ' }).click();
  await expect(column(page, 'กำลังทำ')).toContainText(table.name);
  await expect(column(page, 'ออเดอร์ใหม่')).toContainText('ไม่มีออเดอร์ใหม่');
  await expect(page.locator('.toast')).toHaveCount(0); // not saved yet

  answer();
  await expect(page.locator('.toast')).toHaveText(`ออเดอร์ #${number} ${table.name}: กำลังทำ`);
  await expect(column(page, 'กำลังทำ')).toContainText(table.name);
});

test('an order goes back when its new state could not be saved, and the kitchen is told', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะครัวเน็ตหลุด');
  await order(request, table, 'ผัดไทย');
  await page.route('**/status', (route) => route.abort());
  await openAdmin(page, '/kitchen');
  await column(page, 'ออเดอร์ใหม่').getByRole('button', { name: 'เริ่มทำ' }).click();
  await expect(page.getByRole('dialog', { name: 'บันทึกไม่สำเร็จ' })).toContainText('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
  await expect(column(page, 'ออเดอร์ใหม่')).toContainText(table.name);
  await expect(column(page, 'กำลังทำ')).not.toContainText(table.name);
});

test('the screen asks for news once every 3 seconds, also after coming back to it while it was asking', async ({ page }) => {
  let asked = 0;
  await page.route('**/kitchen/live', async (route) => {
    asked++;
    await new Promise((resolve) => { setTimeout(resolve, 200); }); // a slow connection
    await route.continue();
  });
  await page.clock.install();
  await openAdmin(page, '/kitchen');
  await expect.poll(() => asked).toBe(1);
  for (let i = 0; i < 3; i++) await refresh(page);
  await expect(column(page, 'ออเดอร์ใหม่')).toBeVisible();

  asked = 0;
  const answer = page.waitForResponse('**/kitchen/live');
  await page.clock.runFor(3000);
  await answer;
  expect(asked).toBe(1);
});
