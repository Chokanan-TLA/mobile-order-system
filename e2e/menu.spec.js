import { api, emptyRestaurant, expect, newTable, openAdmin, test } from './helpers.js';

const row = (page, name) => page.locator('.item-row').filter({ has: page.getByText(name, { exact: true }) });
const names = (page) => page.locator('.item-row strong');
const handle = (page, name) => page.getByRole('button', { name: `เปลี่ยนลำดับ ${name}` });

// Three items in a category of their own, so a test can move them around.
async function newCategory(request, name, itemNames) {
  const category = await api(request, 'POST', '/admin/categories', { name });
  for (const item of itemNames) await api(request, 'POST', '/admin/items', { name: item, price: 50, category_id: category.id });
  return category;
}

test('items are found by name, category and state', async ({ page, request }) => {
  await newCategory(request, 'ของหวาน', ['บัวลอย', 'ลอดช่อง', 'ไอศกรีมกะทิ']);
  await openAdmin(page);
  await page.getByLabel('ค้นหาเมนู').fill('ลอ');
  await expect(names(page)).toHaveText(['บัวลอย', 'ลอดช่อง']);
  await expect(page.getByText('จึงจะลากเรียงลำดับได้')).toBeVisible();

  await page.getByLabel('ค้นหาเมนู').fill('');
  await page.getByLabel('หมวดหมู่').selectOption('ของหวาน');
  await expect(names(page)).toHaveCount(3);
  await page.getByRole('switch', { name: 'เปิดขาย ลอดช่อง' }).click();
  await page.getByLabel('สถานะ').selectOption('หมด');
  await expect(names(page)).toHaveText(['ลอดช่อง']);
  await page.getByLabel('ค้นหาเมนู').fill('ไม่มีเมนูนี้');
  await expect(names(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'ล้างตัวกรอง' }).click();
  await expect(names(page).getByText('บัวลอย')).toBeVisible();
});

test('the switch takes an item off sale right away, also for the customer', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะของหมด');
  await openAdmin(page);
  const onSale = page.getByRole('switch', { name: 'เปิดขาย ชาไทยเย็น' });
  await expect(onSale).toBeChecked();
  await onSale.click();
  await expect(onSale).not.toBeChecked();
  await expect(onSale).toHaveText('หมด');
  await expect.poll(async () => (await api(request, 'GET', '/admin/menu')).items.find((i) => i.name === 'ชาไทยเย็น').available).toBe(false);
  await page.goto(`/t/${table.token}`);
  await expect(page.getByRole('button', { name: /ชาไทยเย็น.*หมดชั่วคราว/ })).toBeDisabled();

  await page.goto('/admin/menu');
  await onSale.click();
  await expect(onSale).toBeChecked();
});

test('a switch that could not be saved goes back, and says why', async ({ page }) => {
  await openAdmin(page);
  await page.route('**/available', (route) => route.abort());
  const onSale = page.getByRole('switch', { name: 'เปิดขาย ข้าวผัด' });
  await onSale.click();
  await expect(page.getByRole('dialog', { name: 'บันทึกไม่สำเร็จ' })).toContainText('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
  await expect(onSale).toBeChecked();
});

test('edit and delete stand apart from each other', async ({ page }) => {
  for (const width of [360, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await openAdmin(page);
    const edit = await page.getByRole('button', { name: 'แก้ไข ข้าวผัด' }).boundingBox();
    const remove = await page.getByRole('button', { name: 'ลบ ข้าวผัด' }).boundingBox();
    expect(remove.x - (edit.x + edit.width), `${width}px`).toBeGreaterThanOrEqual(12);
  }
});

test('an item is moved by dragging, and customers see the new order', async ({ page, request }) => {
  const category = await newCategory(request, 'ลากด้วยเมาส์', ['ก', 'ข', 'ค']);
  const table = await newTable(request, 'โต๊ะลำดับ');
  await openAdmin(page);
  await page.getByLabel('หมวดหมู่').selectOption(String(category.id));
  await handle(page, 'ก').hover();
  await page.mouse.down();
  const target = await row(page, 'ค').boundingBox();
  await page.mouse.move(target.x + 30, target.y + target.height, { steps: 6 });
  await expect(page.locator('.dragged')).toContainText('ก');
  await page.mouse.up();
  await expect(names(page)).toHaveText(['ข', 'ค', 'ก']);

  await expect.poll(async () => (await api(request, 'GET', '/admin/menu')).items.filter((i) => i.category_id === category.id).map((i) => i.name)).toEqual(['ข', 'ค', 'ก']);
  await page.goto(`/t/${table.token}`);
  await expect(page.locator('section').filter({ hasText: 'ลากด้วยเมาส์' }).locator('.menu-name')).toHaveText(['ข', 'ค', 'ก']);
});

test('an item is moved with the arrow keys, and Esc cancels a drag', async ({ page, request }) => {
  const category = await newCategory(request, 'เรียงด้วยปุ่ม', ['ก', 'ข', 'ค']);
  await openAdmin(page);
  await page.getByLabel('หมวดหมู่').selectOption(String(category.id));
  await handle(page, 'ค').focus();
  await page.keyboard.press('ArrowUp');
  await expect(names(page)).toHaveText(['ก', 'ค', 'ข']);
  await expect(handle(page, 'ค')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(names(page)).toHaveText(['ค', 'ก', 'ข']);
  await expect(page.getByText('ค อยู่ลำดับที่ 1 จาก 3')).toBeAttached();

  await handle(page, 'ค').hover();
  await page.mouse.down();
  await page.mouse.move(100, 700, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.reload();
  await page.getByLabel('หมวดหมู่').selectOption(String(category.id));
  await expect(names(page)).toHaveText(['ค', 'ก', 'ข']);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('an item is dragged with a finger without scrolling the page', async ({ page, context, request }) => {
    await emptyRestaurant(request); // alerts would push the rows off the screen
    const category = await newCategory(request, 'ลากด้วยนิ้ว', ['ก', 'ข', 'ค']);
    await openAdmin(page);
    await page.getByLabel('หมวดหมู่').selectOption(String(category.id));
    const from = await handle(page, 'ค').boundingBox();
    const to = await row(page, 'ก').boundingBox();
    const finger = await context.newCDPSession(page);
    const touch = (type, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + 20, y }] });
    const start = from.y + from.height / 2;
    await touch('touchStart', start);
    for (let step = 1; step <= 6; step++) await touch('touchMove', start + ((to.y + 10 - start) * step) / 6);
    await expect(page.locator('.dragged')).toContainText('ค');
    await touch('touchEnd');
    await expect(names(page)).toHaveText(['ค', 'ก', 'ข']);
  });
});
