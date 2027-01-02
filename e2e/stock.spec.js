import { api, emptyRestaurant, expect, newTable, openAdmin, openTab, order, refresh, test } from './helpers.js';

const row = (page, name) => page.locator('.item-row', { hasText: name });
const dialog = (page) => page.getByRole('dialog');
const save = (page) => dialog(page).getByRole('button', { name: 'บันทึก' }).click();

async function emptyStock(request) {
  for (const { id } of await api(request, 'GET', '/admin/stock')) await api(request, 'DELETE', `/admin/stock/${id}`);
}
test.beforeEach(async ({ request }) => {
  await emptyRestaurant(request);
  await emptyStock(request);
});
// The other files order these dishes too.
test.afterEach(({ request }) => emptyStock(request));

// Puts something in stock that a dish uses.
async function stock(request, name, qty, dish, use = {}) {
  const { items } = await api(request, 'GET', '/admin/menu');
  return api(request, 'POST', '/admin/stock', { name, unit: 'ขวด', qty, uses: [{ menu_item_id: items.find((i) => i.name === dish).id, qty: 1, ...use }] });
}

test('beer by the case: added, sold by the bottle, bought again, and retired', async ({ page, request }) => {
  await openAdmin(page, '/admin/stock');
  await expect(page.locator('.empty')).toContainText('ยังไม่มีของในสต็อก');
  await page.getByRole('button', { name: 'เพิ่มของ' }).click();
  await save(page);
  await expect(dialog(page)).toContainText('ใส่ชื่อ');
  await dialog(page).getByLabel('ชื่อ *').fill('เบียร์');
  await dialog(page).getByLabel('กลุ่ม').selectOption('เครื่องดื่ม');
  await dialog(page).getByLabel('นับเป็น').fill('ขวด');
  await dialog(page).getByLabel('ชื่อหน่วยใหญ่').fill('ลัง');
  await dialog(page).getByLabel('หน่วยใหญ่มีกี่หน่วย').fill('12');
  await dialog(page).getByLabel('ตอนนี้มีอยู่ (ลัง)').fill('1');
  await dialog(page).getByLabel('ตอนนี้มีอยู่ (ขวด)').fill('12'); // the same case again, in bottles
  await expect(dialog(page)).toContainText('สองช่องนี้บวกกัน รวมเป็น 24 ขวด (2 ลัง) ถ้ามีแค่ 1 ลัง ให้เว้นช่องขวดว่างไว้');
  await dialog(page).getByLabel('ตอนนี้มีอยู่ (ขวด)').fill('3');
  await expect(dialog(page).getByRole('status')).toHaveText('รวม 15 ขวด');
  await dialog(page).getByLabel('เตือนเมื่อเหลือ').fill('12');
  await dialog(page).getByRole('button', { name: 'เพิ่มเมนูที่ใช้' }).click();
  await save(page);
  await expect(dialog(page)).toContainText('เลือกเมนู หรือลบแถวนี้');
  await dialog(page).getByLabel('เมนู', { exact: true }).selectOption({ label: 'น้ำเปล่า' });
  await save(page);
  const beer = row(page, 'เบียร์');
  await expect(beer.locator('.stock-left')).toHaveText('เหลือ 1 ลัง 3 ขวดรวม 15 ขวด');
  await expect(beer).toContainText('ใช้ใน น้ำเปล่า');

  await order(request, await newTable(request, 'โต๊ะสต็อก'), 'น้ำเปล่า', 5);
  await refresh(page);
  await expect(page.locator('.admin-nav').getByRole('link', { name: 'สต็อก' })).toContainText('1');
  await page.reload();
  await expect(beer).toContainText('ใกล้หมด');
  await expect(beer.locator('.stock-left')).toHaveText('เหลือ 10 ขวด');

  await beer.getByRole('button', { name: 'แก้ไข' }).click();
  await expect(dialog(page).locator('.stock-now')).toContainText('10 ขวด');
  await dialog(page).getByRole('button', { name: 'ปรับสต็อก' }).click(); // from the one window to the other
  await dialog(page).getByLabel('ซื้อมาเท่าไร (ลัง)').fill('5');
  await expect(dialog(page)).toContainText('ตอนนี้เหลือ 10 ขวด เปลี่ยนเป็น 5 ลัง 10 ขวด');
  await dialog(page).getByLabel('หมายเหตุ').fill('ของมาส่ง');
  await save(page);
  await expect(beer.locator('.stock-left')).toContainText('5 ลัง 10 ขวด');
  await expect(beer).toContainText('รับเข้าล่าสุด 5 ลัง');

  await beer.getByRole('button', { name: 'ประวัติ' }).click();
  await expect(dialog(page).locator('li')).toHaveText([/รับเข้า.*ของมาส่ง.*\+5 ลัง.*5 ลัง 10 ขวด/, /ลูกค้าสั่ง #\d+.*-5 ขวด.*10 ขวด/, /ยอดเริ่มต้น.*1 ลัง 3 ขวด/]);
  await page.keyboard.press('Escape');

  await beer.getByRole('button', { name: 'แก้ไข' }).click();
  await expect(dialog(page).getByLabel('นับเป็น')).toBeDisabled();
  await expect(dialog(page)).toContainText('เปลี่ยนหน่วย "ขวด" ไม่ได้');
  await dialog(page).getByLabel('หน่วยใหญ่มีกี่หน่วย').fill('35');
  await expect(dialog(page)).toContainText('70 ขวด: จาก 5 ลัง 10 ขวด เป็น 2 ลัง');
  await save(page);
  await expect(beer.locator('.stock-left')).toContainText('2 ลัง');
  await expect(beer).toContainText('รับเข้าล่าสุด 5 ลัง');

  await beer.getByRole('button', { name: 'แก้ไข' }).click();
  await dialog(page).getByRole('button', { name: 'เลิกใช้', exact: true }).click();
  await dialog(page).last().getByRole('button', { name: 'เลิกใช้', exact: true }).click();
  await expect(page.locator('.empty')).toBeVisible();

  await page.getByLabel('กลุ่ม').selectOption('retired');
  const old = beer.first(); // the newest is not known, others were retired by other tests
  await old.getByRole('button', { name: 'ประวัติ' }).click();
  await expect(dialog(page).locator('li')).toHaveText([/เลิกใช้/, /แก้ไขรายการหน่วยใหญ่: จาก 1 ลัง = 12 ขวด เป็น 1 ลัง = 35 ขวด/, /\+5 ลัง/, /-5 ขวด/, /ยอดเริ่มต้น/]);
  await page.keyboard.press('Escape');
  await old.getByRole('button', { name: 'นำ เบียร์ กลับมาใช้' }).click();
  await page.getByLabel('กลุ่ม').selectOption('all');
  await expect(beer.locator('.stock-left')).toContainText('2 ลัง');
});

test('taking out says at once when it is too much, and asks why', async ({ page, request }) => {
  await stock(request, 'น้ำขวด', 3, 'น้ำเปล่า');
  await openAdmin(page, '/admin/stock');
  await row(page, 'น้ำขวด').getByRole('button', { name: 'ปรับสต็อก' }).click();
  await dialog(page).getByRole('button', { name: 'ตัดออก' }).click();
  const amount = dialog(page).getByLabel('เสีย หาย หรือใช้ไปเท่าไร (ขวด)');
  await amount.fill('4');
  await expect(dialog(page).getByRole('alert')).toContainText('มีอยู่แค่ 3 ขวด');
  await amount.fill('2');
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await save(page);
  await expect(dialog(page)).toContainText('เลือกเหตุผลที่ตัดออก');
  await dialog(page).getByLabel('เหตุผล').selectOption('อื่นๆ');
  await save(page);
  await expect(dialog(page)).toContainText('ใส่หมายเหตุว่าตัดออกเพราะอะไร');
  await dialog(page).getByLabel('หมายเหตุ').fill('แจกลูกค้า');
  await save(page);
  await expect(row(page, 'น้ำขวด').locator('.stock-left')).toHaveText('เหลือ 1 ขวด');
  await row(page, 'น้ำขวด').getByRole('button', { name: 'ประวัติ' }).click();
  await expect(dialog(page).locator('li').first()).toHaveText(/ตัดออก: อื่นๆ.*แจกลูกค้า.*-2 ขวด/);
});

test('an order while somebody counts: the form says so and asks to confirm', async ({ page, request }) => {
  await stock(request, 'น้ำขวด', 10, 'น้ำเปล่า');
  await openAdmin(page, '/admin/stock');
  await row(page, 'น้ำขวด').getByRole('button', { name: 'ปรับสต็อก' }).click();
  await dialog(page).getByRole('button', { name: 'นับใหม่' }).click();
  await dialog(page).getByLabel('นับได้จริงเท่าไร (ขวด)').fill('9');
  await order(request, await newTable(request, 'โต๊ะสั่งตอนนับ'), 'น้ำเปล่า', 3);
  await save(page);
  await expect(dialog(page).getByRole('alert')).toContainText('ยอดเปลี่ยนจาก 10 ขวด เป็น 7 ขวด');
  await expect(dialog(page)).toContainText('ตอนนี้เหลือ 7 ขวด เปลี่ยนเป็น 9 ขวด');
  await dialog(page).getByLabel('นับได้จริงเท่าไร (ขวด)').fill('6');
  await save(page);
  await expect(row(page, 'น้ำขวด').locator('.stock-left')).toHaveText('เหลือ 6 ขวด');
});

test('a plate takes from the stock only with the choice that uses it', async ({ page, request }) => {
  await stock(request, 'กุ้งแม่น้ำ', 4, 'ผัดไทย');
  await openAdmin(page, '/admin/stock');
  await row(page, 'กุ้งแม่น้ำ').getByRole('button', { name: 'แก้ไข' }).click();
  await dialog(page).getByLabel('ใช้เมื่อไร').selectOption({ label: 'เมื่อเลือก กุ้ง' });
  await dialog(page).getByLabel('ใช้ต่อ 1 ที่').fill('5');
  await save(page);
  await expect(row(page, 'กุ้งแม่น้ำ')).toContainText('ใช้ใน ผัดไทย (กุ้ง)');

  const table = await newTable(request, 'โต๊ะกุ้ง');
  await page.goto(`/t/${table.token}`);
  await page.locator('.menu-card', { hasText: 'ผัดไทย' }).click();
  await expect(dialog(page).getByRole('radio', { name: /^กุ้ง/ })).toBeDisabled();
  await dialog(page).getByRole('button', { name: /เพิ่มลงตะกร้า/ }).click();
  await expect(page.getByRole('button', { name: /ดูตะกร้า/ })).toBeVisible();
});

test('customers see how many are left, cannot order more, and see when it is sold out', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะลูกค้า');
  const { id } = await stock(request, 'น้ำขวด', 3, 'น้ำเปล่า');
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

  await api(request, 'POST', `/admin/stock/${id}/moves`, { kind: 'count', qty: 2, seen: 3 }); // somebody else was faster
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

test('a cashier sees on the menu what is sold out, but has no stock page', async ({ page, request }) => {
  await stock(request, 'น้ำขวด', 0, 'น้ำเปล่า');
  await openAdmin(page, '/admin/menu', 'cashier');
  await expect(row(page, 'น้ำเปล่า')).toContainText('ของหมด');
  await expect(page.locator('.admin-nav').getByRole('link', { name: 'สต็อก' })).toHaveCount(0);
  await openTab(page, 'เมนู');
});
