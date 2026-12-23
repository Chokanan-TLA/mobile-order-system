import { api, expect, newTable, openAdmin, openTab, order, test } from './helpers.js';

test('clearing a table warns about the orders still in the kitchen, then cancels them', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเคลียร์');
  const served = await order(request, table, 'น้ำเปล่า'); // 15
  await api(request, 'PATCH', `/orders/${served.id}/status`, { status: 'served' });
  const cooking = await order(request, table, 'ผัดไทย', 2); // 140

  await openAdmin(page);
  await openTab(page, 'โต๊ะ');
  const card = page.locator('.qr-card').filter({ hasText: table.name });
  await card.getByRole('button', { name: 'เคลียร์โต๊ะ' }).click();

  const dialog = page.getByRole('dialog', { name: `เคลียร์${table.name}?` });
  await expect(dialog).toContainText('ค้างในครัว 1 ออเดอร์ รวม ฿140');
  await expect(dialog).toContainText('ทั้งหมด 2 ออเดอร์ รวม ฿155');
  await dialog.getByRole('button', { name: 'เคลียร์โต๊ะ' }).click();
  await expect(card).toContainText('0 ออเดอร์');

  const kitchen = await api(request, 'GET', '/kitchen/orders');
  expect(kitchen.some((o) => o.id === cooking.id)).toBe(false);
});

test('the sales page counts a sale when it is paid and shows unpaid orders apart', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะค้างจ่าย');
  await order(request, table, 'น้ำเปล่า', 3); // 45

  await openAdmin(page);
  await openTab(page, 'ยอดขาย');
  const unpaid = page.locator('.stat').filter({ hasText: 'ยอดค้างชำระ' });
  const today = page.locator('.stat').filter({ hasText: 'วันนี้' });
  await expect(unpaid).toContainText('฿45');
  await expect(today).toContainText('฿0');

  await api(request, 'POST', `/admin/tables/${table.id}/checkout`, { method: 'cash' });
  await page.reload();
  await openTab(page, 'ยอดขาย');
  await expect(today).toContainText('฿45');
  await expect(unpaid).toContainText('฿0');
});
