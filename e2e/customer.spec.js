import { api, emptyRestaurant, expect, newTable, refresh, test } from './helpers.js';

// Other files may use the same site next.
test.afterEach(({ request }) => emptyRestaurant(request));

const add = (page) => page.getByRole('dialog').getByRole('button', { name: /เพิ่มลงตะกร้า/ });
const item = async (request, name) => (await api(request, 'GET', '/menu')).items.find((i) => i.name === name);

test('options open in a window with the add button always in view', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะตัวเลือก');
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto(`/t/${table.token}`);
  await page.getByRole('button', { name: /ข้าวกะเพรา/ }).click();
  await expect(page.getByRole('dialog', { name: 'ข้าวกะเพรา' })).toBeVisible();
  await expect(add(page)).toBeInViewport({ ratio: 1 });
  const sizes = await page.locator('.tag').evaluateAll((tags) => tags.map((t) => t.getBoundingClientRect().height));
  expect(new Set(sizes.map(Math.round)).size, '"ต้องเลือก" is as big as "ไม่บังคับ"').toBe(1);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /ข้าวกะเพรา/ }).click();
  await page.getByRole('button', { name: 'ปิด' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a dish that sold out is marked in the cart and must be removed first', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะของหมด');
  const water = await item(request, 'น้ำเปล่า');
  await page.goto(`/t/${table.token}`);
  for (const name of [/น้ำเปล่า/, /ชาไทยเย็น/]) {
    await page.getByRole('button', { name }).click();
    await add(page).click();
  }
  await api(request, 'PATCH', `/admin/items/${water.id}/available`, { available: false });
  await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
  await expect(page.getByText('หมดแล้ว')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ลบรายการที่สั่งไม่ได้ออกก่อน' })).toBeDisabled();
  await page.getByRole('button', { name: 'ลบ น้ำเปล่า ออกจากตะกร้า' }).click();
  await page.getByRole('button', { name: 'ยืนยันสั่งอาหาร' }).click();
  await expect(page.locator('.order-card')).toContainText('ชาไทยเย็น');
  await api(request, 'PATCH', `/admin/items/${water.id}/available`, { available: true });
});

test('a dish that is deleted while its options are open does not break the page', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะของเลิกขาย');
  const special = await api(request, 'POST', '/admin/items', { name: 'เมนูพิเศษวันนี้', price: 99.5 });
  await page.goto(`/t/${table.token}`);
  await page.getByRole('button', { name: /เมนูพิเศษวันนี้/ }).click();
  await api(request, 'DELETE', `/admin/items/${special.id}`);
  await refresh(page);
  await expect(page.locator('.menu-card', { hasText: 'เมนูพิเศษวันนี้' })).toHaveCount(0);
  await add(page).click();
  await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
  await expect(page.locator('.cart-line')).toContainText('เมนูพิเศษวันนี้');
  await expect(page.getByText('ไม่มีเมนูนี้แล้ว')).toBeVisible();
});

test('"my orders" shows the note the customer typed', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะหมายเหตุ');
  await page.goto(`/t/${table.token}`);
  await page.getByRole('button', { name: /น้ำเปล่า/ }).click();
  await page.getByLabel('หมายเหตุถึงครัว').fill('ไม่ใส่น้ำแข็ง');
  await add(page).click();
  await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
  await page.getByRole('button', { name: 'ยืนยันสั่งอาหาร' }).click();
  await expect(page.locator('.order-card')).toContainText('หมายเหตุ: ไม่ใส่น้ำแข็ง');
});

for (const [width, columns] of [[375, 1], [768, 2], [1440, 2]]) {
  test(`${width}px: the menu has ${columns} column(s), picture left and + right`, async ({ page, request }) => {
    const table = await newTable(request, `โต๊ะจอ ${width}`);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/t/${table.token}`);
    const cards = page.locator('.menu-grid').first().locator('.menu-card');
    const [first, second] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
    expect(first.y === second.y ? 2 : 1).toBe(columns);
    const [picture, text, plus] = await Promise.all(['.img-ph', '.menu-info', '.add-btn'].map((part) => cards.nth(0).locator(part).boundingBox()));
    expect(picture.x < text.x && text.x < plus.x).toBe(true);
  });
}
