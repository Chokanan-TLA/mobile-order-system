import { emptyRestaurant, expect, openAdmin, openTab, test } from './helpers.js';

// The title counts what is still waiting, also from other tests.
test.beforeEach(({ request }) => emptyRestaurant(request));

const TABS = [['เมนู', 'menu'], ['หมวดหมู่', 'categories'], ['โต๊ะ', 'tables'], ['ยอดขาย', 'sales'], ['ตั้งค่า', 'settings']];

test('every tab has its own address, also after a reload and with the back button', async ({ page }) => {
  await openAdmin(page);
  await expect(page).toHaveURL(/\/admin\/menu$/);
  for (const [name, path] of TABS) {
    await openTab(page, name);
    await expect(page).toHaveURL(new RegExp(`/admin/${path}$`));
    await expect(page.locator('.admin-nav [aria-current="page"]')).toHaveText(name);
    await expect(page).toHaveTitle(`${name} · หลังร้าน`);
  }
  await page.reload();
  await expect(page.getByLabel('ชื่อร้าน')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/sales$/);
  await expect(page.getByText('ยอดค้างชำระ')).toBeVisible();
});

test('the pages under a tab have an address too, and keep that tab selected', async ({ page }) => {
  await openAdmin(page, '/admin/tables');
  await page.getByRole('link', { name: 'จัดการ QR' }).click();
  await expect(page).toHaveURL(/\/admin\/tables\/qr$/);
  await expect(page.locator('.admin-nav [aria-current="page"]')).toHaveText('โต๊ะ');
  await openAdmin(page, '/admin/sales');
  await page.getByRole('navigation', { name: 'มุมมองยอดขาย' }).getByRole('link', { name: 'ประวัติบิล' }).click();
  await expect(page).toHaveURL(/\/admin\/sales\/bills$/);
  await expect(page.locator('.admin-nav [aria-current="page"]')).toHaveText('ยอดขาย');
});

test('the kitchen links back to the back office', async ({ page }) => {
  await openAdmin(page, '/admin/tables');
  await page.getByRole('link', { name: 'จอครัว' }).click();
  await expect(page.getByRole('heading', { name: 'ครัว' })).toBeVisible();
  await page.getByRole('link', { name: 'กลับหลังร้าน' }).click();
  await expect(page).toHaveURL(/\/admin\/menu$/);
});
