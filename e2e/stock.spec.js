import { api, emptyRestaurant, expect, newTable, openAdmin, openTab, order, refresh, test } from './helpers.js';

const row = (page, name) => page.locator('.item-row', { hasText: name });
const dialog = (page) => page.getByRole('dialog');

test.beforeEach(async ({ request }) => {
  await emptyRestaurant(request);
  for (const i of await api(request, 'GET', '/admin/stock')) if (i.stock !== null) await api(request, 'DELETE', `/admin/stock/${i.id}`);
});

test('counting a dish, goods that come in, and what customers order', async ({ page, request }) => {
  await openAdmin(page, '/admin/stock');
  const water = row(page, 'น้ำเปล่า');
  await expect(water).toContainText('ไม่ได้นับ');
  await water.getByRole('button', { name: 'เริ่มนับ' }).click();
  await dialog(page).getByRole('button', { name: 'บันทึก' }).click();
  await expect(dialog(page)).toContainText('ใส่จำนวนที่นับได้');
  await dialog(page).getByLabel('ตอนนี้มีอยู่').fill('6');
  await dialog(page).getByRole('button', { name: 'บันทึก' }).click();
  await expect(water.locator('.stock-left')).toHaveText('เหลือ 6');

  await order(request, await newTable(request, 'โต๊ะสต็อก'), 'น้ำเปล่า', 2);
  await refresh(page);
  await expect(page.locator('.admin-nav').getByRole('link', { name: 'สต็อก' })).toContainText('1');
  await page.reload();
  await expect(water).toContainText('ใกล้หมด');
  await expect(water.locator('.stock-left')).toHaveText('เหลือ 4');

  await water.getByRole('button', { name: 'ปรับสต็อก' }).click();
  await dialog(page).getByLabel('จำนวนที่รับเข้า').fill('24');
  await expect(dialog(page)).toContainText('มีอยู่ 4 เปลี่ยนเป็น 28');
  await dialog(page).getByLabel('หมายเหตุ').fill('ของมาส่ง');
  await dialog(page).getByRole('button', { name: 'บันทึก' }).click();
  await expect(water.locator('.stock-left')).toHaveText('เหลือ 28');

  await water.getByRole('button', { name: 'ประวัติ' }).click();
  await expect(dialog(page).locator('li')).toHaveText([/รับเข้า.*ของมาส่ง.*\+24.*28/, /ลูกค้าสั่ง #\d+.*-2.*4/, /นับใหม่.*6/]);
  await page.keyboard.press('Escape');

  await water.getByRole('button', { name: 'เลิกนับ' }).click();
  await dialog(page).getByRole('button', { name: 'เลิกนับ' }).click();
  await expect(water).toContainText('ไม่ได้นับ');
});

test('only the warning can be changed too', async ({ page, request }) => {
  const { id } = (await api(request, 'GET', '/admin/stock')).find((i) => i.name === 'น้ำเปล่า');
  await api(request, 'POST', `/admin/stock/${id}/moves`, { kind: 'count', qty: 8 });
  await openAdmin(page, '/admin/stock');
  await row(page, 'น้ำเปล่า').getByRole('button', { name: 'ปรับสต็อก' }).click();
  await dialog(page).getByLabel('เตือนเมื่อเหลือ').fill('10');
  await dialog(page).getByRole('button', { name: 'บันทึก' }).click();
  await expect(row(page, 'น้ำเปล่า')).toContainText('เตือนเมื่อเหลือ 10');
  await expect(row(page, 'น้ำเปล่า').locator('.stock-left')).toHaveText('เหลือ 8');
  await openTab(page, 'เมนู');
  await expect(row(page, 'น้ำเปล่า')).toContainText('เหลือ 8');
});

test('customers see how many are left, cannot order more, and see when it is sold out', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะลูกค้า');
  const { id } = (await api(request, 'GET', '/admin/stock')).find((i) => i.name === 'น้ำเปล่า');
  const count = (qty) => api(request, 'POST', `/admin/stock/${id}/moves`, { kind: 'count', qty });
  await count(3);
  await page.goto(`/t/${table.token}`);
  const water = page.locator('.menu-card', { hasText: 'น้ำเปล่า' });
  await expect(water).toContainText('เหลือ 3');
  await water.click();
  for (let i = 0; i < 5; i++) await dialog(page).getByRole('button', { name: 'เพิ่ม', exact: true }).click();
  await expect(dialog(page).locator('.stepper')).toHaveText('3');
  await dialog(page).getByRole('button', { name: /เพิ่มลงตะกร้า/ }).click();
  await water.click();
  await expect(dialog(page).getByRole('button', { name: 'อยู่ในตะกร้าครบแล้ว' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await count(2); // somebody else was faster
  await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
  await expect(dialog(page)).toContainText('เหลือแค่ 2 กรุณาลดจำนวน');
  await expect(dialog(page).getByRole('button', { name: 'ลดจำนวนรายการที่เหลือไม่พอก่อน' })).toBeDisabled();
  await dialog(page).getByRole('button', { name: 'ลด', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'ยืนยันสั่งอาหาร' }).click();
  await expect(page.locator('.order-card')).toBeVisible();

  await page.reload();
  await expect(water).toContainText('หมดชั่วคราว');
  await expect(water).toBeDisabled();
});

test('a cashier sees on the menu what is left, but has no stock page', async ({ page, request }) => {
  const { id } = (await api(request, 'GET', '/admin/stock')).find((i) => i.name === 'น้ำเปล่า');
  await api(request, 'POST', `/admin/stock/${id}/moves`, { kind: 'count', qty: 0 });
  await openAdmin(page, '/admin/menu', 'cashier');
  await expect(row(page, 'น้ำเปล่า')).toContainText('หมดสต็อก');
  await expect(page.locator('.admin-nav').getByRole('link', { name: 'สต็อก' })).toHaveCount(0);
});
