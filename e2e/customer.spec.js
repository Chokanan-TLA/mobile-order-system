import { api, emptyRestaurant, expect, newTable, openAdmin, picture, refresh, test } from './helpers.js';

// Other files may use the same site next.
test.afterEach(({ request }) => emptyRestaurant(request));

const add = (page) => page.getByRole('dialog').getByRole('button', { name: /เพิ่มลงตะกร้า/ });
const item = async (request, name) => (await api(request, 'GET', '/admin/menu')).items.find((i) => i.name === name);

test('the header shows the logo and the name of the shop, which is also the title, and the table', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะริมน้ำ');
  await openAdmin(page, '/admin/settings');
  await page.getByLabel('ชื่อร้าน (').fill('ครัวบ้านสวน');
  await page.getByRole('group', { name: 'โลโก้ร้าน' }).locator('input').setInputFiles(await picture(page, 'โลโก้.png', 900, 900));
  await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
  await expect(page.locator('.toast')).toHaveText('บันทึกการตั้งค่าแล้ว');

  await page.goto(`/t/${table.token}`);
  await expect(page).toHaveTitle('ครัวบ้านสวน');
  const header = page.locator('.c-header');
  await expect(header.getByRole('heading')).toHaveText('ครัวบ้านสวน');
  await expect(header).toContainText('โต๊ะริมน้ำ');
  await expect.poll(() => header.locator('img').evaluate((img) => img.naturalWidth)).toBe(256); // made smaller

  await api(request, 'PUT', '/admin/settings', { shop_name: '', logo: null });
  await page.reload();
  await expect(page).toHaveTitle('สั่งอาหาร');
  await expect(header.locator('svg')).toBeVisible(); // a shop without a logo
});

test('the header and the categories stay in view, and the category on the screen is marked', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเลื่อนดู');
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto(`/t/${table.token}`);
  const bar = page.getByRole('navigation', { name: 'หมวดหมู่' });
  const marked = bar.locator('[aria-current]');
  const heading = (name) => page.getByRole('heading', { name, exact: true });
  const topOf = async (locator) => (await locator.boundingBox()).y;
  const bottomOf = async (locator) => (await topOf(locator)) + (await locator.boundingBox()).height;
  await expect(marked).toHaveText('อาหารจานเดียว');

  // Scrolled by hand, until the next category arrives under the bar.
  await page.mouse.wheel(0, (await topOf(heading('ก๋วยเตี๋ยว'))) - 150);
  await expect(marked).toHaveText('ก๋วยเตี๋ยว');
  expect(await topOf(page.locator('.c-header'))).toBe(0);
  expect(await topOf(bar)).toBeCloseTo(await bottomOf(page.locator('.c-header')), 1);

  // The last one is marked too, though the page may end before it reaches the bar.
  const last = bar.getByRole('button').last();
  await page.mouse.wheel(0, 5000);
  await expect(marked).toHaveText(await last.textContent());

  // Tapped: the page goes there.
  await bar.getByRole('button', { name: 'อาหารจานเดียว' }).click();
  await expect(marked).toHaveText('อาหารจานเดียว');
  await expect.poll(async () => Math.round((await topOf(heading('อาหารจานเดียว'))) - (await bottomOf(bar)))).toBe(8);
  await last.click();
  await expect(marked).toHaveText(await last.textContent());
});

test('gray shapes hold the place of the menu until it arrives', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเน็ตช้า');
  let answer;
  await page.route('**/api/tables/*/menu', async (route) => {
    await new Promise((resolve) => { answer = resolve; });
    await route.continue();
  });
  await page.goto(`/t/${table.token}`);
  await expect(page.getByRole('status', { name: 'กำลังโหลด' })).toBeVisible();
  await expect(page.locator('.skeleton.menu-grid > *')).toHaveCount(8);
  answer();
  await expect(page.getByRole('button', { name: /ข้าวกะเพรา/ })).toBeVisible();
  await expect(page.locator('.skeleton')).toHaveCount(0);
});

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
  const openCart = page.getByRole('button', { name: /ดูตะกร้า/ });
  await openCart.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openCart.click();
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

test('"my orders" shows the number of the order and the note the customer typed', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะหมายเหตุ');
  await page.goto(`/t/${table.token}`);
  await page.getByRole('button', { name: /น้ำเปล่า/ }).click();
  await page.getByLabel('หมายเหตุถึงครัว').fill('ไม่ใส่น้ำแข็ง');
  await add(page).click();
  await page.getByRole('button', { name: /ดูตะกร้า/ }).click();
  await page.getByRole('button', { name: 'ยืนยันสั่งอาหาร' }).click();
  await expect(page.locator('.order-card')).toContainText('หมายเหตุ: ไม่ใส่น้ำแข็ง');
  const { orders: [saved] } = await api(request, 'GET', `/tables/${table.token}/live`);
  await expect(page.locator('.order-card')).toContainText(`ออเดอร์ #${saved.order_no}`);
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
