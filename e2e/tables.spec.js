import { api, callStaff, catchPrints, emptyRestaurant, expect, newTable, openAdmin, order, setStatus, test } from './helpers.js';

const card = (page, table) => page.getByRole('article', { name: table.name, exact: true });

test('clearing a table warns about the orders still in the kitchen, then cancels them', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเคลียร์');
  await setStatus(request, await order(request, table, 'น้ำเปล่า'), 'served'); // 15
  const cooking = await order(request, table, 'ผัดไทย', 2); // 140

  await openAdmin(page, '/admin/tables');
  await card(page, table).getByRole('button', { name: 'เคลียร์โต๊ะ' }).click();

  const dialog = page.getByRole('dialog', { name: `เคลียร์${table.name}?` });
  await expect(dialog).toContainText('ค้างในครัว 1 ออเดอร์ รวม ฿140');
  await expect(dialog).toContainText('ทั้งหมด 2 ออเดอร์ รวม ฿155');
  await dialog.getByRole('button', { name: 'เคลียร์โต๊ะ' }).click();
  await expect(card(page, table)).toContainText('ยังไม่มีออเดอร์');

  const kitchen = await api(request, 'GET', '/kitchen/orders');
  expect(kitchen.some((o) => o.id === cooking.id)).toBe(false);
});

test('every table shows its state, amount and time, and the states filter the list', async ({ page, request }) => {
  await emptyRestaurant(request);
  const [free, busy, waiter, bill] = await Promise.all(['สถานะว่าง', 'สถานะสั่งแล้ว', 'สถานะเรียก', 'สถานะเช็คบิล'].map((name) => newTable(request, name)));
  await order(request, busy, 'น้ำเปล่า', 3); // 45
  await callStaff(request, waiter, 'waiter');
  await setStatus(request, await order(request, bill, 'ผัดไทย'), 'served'); // 70
  await callStaff(request, bill, 'bill');

  await openAdmin(page, '/admin/tables');
  await expect(card(page, free)).toContainText('ว่าง');
  await expect(card(page, free).getByRole('button', { name: 'เช็คบิล' })).toBeDisabled();
  await expect(card(page, busy)).toContainText(/มีออเดอร์\s*฿45\s*1 ออเดอร์ · ยังไม่เสิร์ฟ 1\s*นั่งมา \d+ วิ/);
  await expect(card(page, waiter)).toContainText('เรียกพนักงาน');
  await expect(card(page, bill)).toContainText(/ขอเช็คบิล\s*฿70\s*1 ออเดอร์ · เสิร์ฟครบแล้ว/);

  const filter = (name) => page.getByRole('group', { name: 'กรองตามสถานะ' }).getByRole('button', { name });
  await filter('ขอเช็คบิล 1').click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, bill)).toBeVisible();
  await filter('เรียกพนักงาน 1').click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, waiter)).toBeVisible();

  // Seen: the call no longer asks for attention, but the table still waits for its bill.
  await filter('ทั้งหมด').click();
  await card(page, bill).getByRole('button', { name: 'รับทราบ' }).click();
  await expect(card(page, bill)).toContainText('รับทราบแล้ว');
  await expect(card(page, bill)).toContainText('ขอเช็คบิล');
});

test('tables are added, renamed, closed and deleted on the QR page', async ({ page, request }) => {
  await openAdmin(page, '/admin/tables/qr');
  await page.getByLabel('ชื่อโต๊ะใหม่').fill('โต๊ะใหม่เอี่ยม');
  await page.getByRole('button', { name: 'เพิ่มโต๊ะ' }).click();
  const added = card(page, { name: 'โต๊ะใหม่เอี่ยม' });
  await expect(added.getByRole('img', { name: 'QR โต๊ะใหม่เอี่ยม' })).toBeVisible();

  await added.getByRole('button', { name: 'เปลี่ยนชื่อ' }).click();
  const rename = page.getByRole('dialog', { name: 'เปลี่ยนชื่อโต๊ะ' });
  await rename.getByLabel('ชื่อโต๊ะใหม่').fill('โต๊ะริมสวน');
  await rename.getByRole('button', { name: 'บันทึก' }).click();
  const table = card(page, { name: 'โต๊ะริมสวน' });
  await expect(table).toBeVisible();

  const link = await table.getByRole('link').getAttribute('href');
  await table.getByRole('button', { name: 'สร้าง QR ใหม่' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'สร้าง QR ใหม่' }).click();
  await expect(table.getByRole('link')).not.toHaveAttribute('href', link);
  expect((await request.get(`/api${link.replace('/t/', '/tables/')}`)).status(), 'the old QR no longer works').toBe(404);

  await table.getByRole('button', { name: 'ปิดโต๊ะ' }).click();
  await expect(table).toContainText('ปิดโต๊ะอยู่');
  await table.getByRole('button', { name: 'ลบ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ลบโต๊ะ' }).click();
  await expect(table).toBeHidden();
});

test('prints the QR of one table, or of all open tables', async ({ page, request }) => {
  const one = await newTable(request, 'พิมพ์ใบเดียว');
  const closed = await newTable(request, 'พิมพ์ไม่ได้');
  await api(request, 'PUT', `/admin/tables/${closed.id}`, { name: closed.name, active: false });
  await catchPrints(page);
  await openAdmin(page, '/admin/tables/qr');
  await expect(card(page, one).getByRole('img')).toBeVisible();
  const onPaper = () => page.locator('.qr-card:visible').count();
  const all = await onPaper();

  await card(page, one).getByRole('button', { name: 'พิมพ์' }).click();
  await expect.poll(() => page.evaluate(() => window.prints)).toEqual(['print-one-qr']);
  await page.emulateMedia({ media: 'print' });
  await expect(card(page, one)).toBeVisible();
  expect(await onPaper()).toBe(1);

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'พิมพ์ QR ทั้งหมด' }).click();
  await expect.poll(() => page.evaluate(() => window.prints)).toEqual(['print-one-qr', '']);
  await page.emulateMedia({ media: 'print' });
  expect(await onPaper()).toBe(all - 1);
});
