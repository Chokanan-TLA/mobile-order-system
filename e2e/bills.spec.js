import { api, catchPrints, expect, newTable, openAdmin, order, pay, test } from './helpers.js';

const openBill = async (page, table) => {
  await openAdmin(page, '/admin/tables');
  await page.getByRole('article', { name: table.name, exact: true }).getByRole('button', { name: 'เช็คบิล' }).click();
  return page.getByRole('dialog', { name: `เช็คบิล · ${table.name}` });
};
// How the customer pays, then the button that says what it is going to do.
const payBy = async (bill, method, action) => {
  await bill.getByRole('radio', { name: method }).check();
  await bill.getByRole('button', { name: action }).click();
};
const today = async (request) => (await api(request, 'GET', '/admin/reports/sales')).quick.today;

test('how the customer pays is chosen first, then one button confirms it', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะโอน');
  await order(request, table, 'ผัดไทย'); // 70
  const bill = await openBill(page, table);
  await expect(bill.getByRole('button', { name: 'เลือกวิธีชำระเงินก่อน' })).toBeDisabled();
  await bill.getByRole('radio', { name: 'เงินสด' }).check();
  await expect(bill.getByRole('button', { name: 'รับเงินสด ฿70' })).toBeEnabled(); // changed their mind
  await payBy(bill, 'พร้อมเพย์ / โอน', 'ยืนยันรับโอน ฿70');
  await expect(page.getByRole('dialog', { name: 'รับชำระแล้ว' })).toContainText('พร้อมเพย์ / โอน');
  const { bills: [saved] } = await api(request, 'GET', '/admin/bills');
  expect(saved).toMatchObject({ table_name: table.name, total: 70, payment_method: 'promptpay' });
});

test('cash: the change is worked out, and too little money cannot be confirmed', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเงินสด');
  await order(request, table, 'ผัดไทย', 5); // 350
  const bill = await openBill(page, table);
  await payBy(bill, 'เงินสด', 'รับเงินสด');

  const cash = page.getByRole('dialog', { name: 'รับเงินสด' });
  const received = cash.getByLabel('รับเงินมา (บาท)');
  const confirm = cash.getByRole('button', { name: 'ยืนยันรับเงิน' });
  const change = cash.getByRole('status');
  await expect(confirm).toBeDisabled();
  await cash.getByRole('button', { name: '+100' }).click();
  await expect(change).toHaveText('ยังขาดอีก ฿250');
  await expect(confirm).toBeDisabled();
  await cash.getByRole('button', { name: '+500' }).click(); // notes add up
  await expect(received).toHaveValue('600');
  await expect(change).toHaveText('เงินทอน ฿250');
  await cash.getByRole('button', { name: 'พอดี' }).click();
  await expect(change).toHaveText('เงินทอน ฿0');
  await cash.getByRole('button', { name: 'ล้าง' }).click();
  await cash.getByRole('button', { name: '+1,000' }).click();
  await expect(change).toHaveText('เงินทอน ฿650');
  await received.fill('สองร้อย');
  await expect(change).toContainText('ใส่จำนวนเงินเป็นตัวเลข');
  await expect(confirm).toBeDisabled();
  await received.fill('400.50');
  await confirm.click();

  const receipt = page.getByRole('dialog', { name: 'รับชำระแล้ว' });
  await expect(receipt).toContainText('เงินทอน ฿50.50');
  await expect(receipt).toContainText('รับเงินสด฿400.50');
  await receipt.getByRole('button', { name: 'เสร็จสิ้น' }).click();
  await expect(page.getByRole('article', { name: table.name })).toContainText('ยังไม่มีออเดอร์');
  const { bills: [saved] } = await api(request, 'GET', '/admin/bills');
  expect(saved).toMatchObject({ table_name: table.name, total: 350, payment_method: 'cash', cash_received: 400.5 });
});

test('a bill that changed while taking cash is shown again before it is paid', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะสั่งเพิ่ม');
  await order(request, table, 'น้ำเปล่า', 2); // 30
  const bill = await openBill(page, table);
  await expect(bill).toContainText('รวมทั้งหมด฿30');
  await order(request, table, 'น้ำเปล่า', 1);
  await payBy(bill, 'เงินสด', 'รับเงินสด');
  await page.getByRole('button', { name: 'พอดี' }).click();
  await page.getByRole('button', { name: 'ยืนยันรับเงิน' }).click();
  await page.getByRole('dialog', { name: 'แจ้งเตือน' }).getByRole('button', { name: 'ตกลง' }).click();
  await expect(page.getByRole('dialog', { name: 'รับเงินสด' })).toBeHidden();
  await expect(bill).toContainText('รวมทั้งหมด฿45');
});

test.describe('history', () => {
  let bills;
  test.beforeAll(async ({ request }) => {
    bills = [];
    for (const [name, item, method] of [['ประวัติเอ', 'ข้าวผัด', 'cash'], ['ประวัติบี', 'ชาไทยเย็น', 'promptpay']]) {
      const table = await newTable(request, name);
      await order(request, table, item, 2);
      bills.push(await pay(request, table, { method }));
    }
  });
  const number = (bill) => `#${String(bill.bill_no).padStart(5, '0')}`;
  const rows = (page) => page.locator('.bill-row');
  const search = (page) => page.getByLabel('ค้นหาบิล');

  test('bills are found by number, table, dish and day', async ({ page }) => {
    await openAdmin(page, '/admin/sales/bills');
    await expect(rows(page).first()).toContainText('ประวัติบี'); // the newest first
    await search(page).fill(number(bills[0]));
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('ประวัติเอ');
    await search(page).fill('ประวัติบี');
    await expect(rows(page)).toHaveText([new RegExp(number(bills[1]))]);
    await search(page).fill('ข้าวผัด');
    await expect(rows(page).first()).toContainText('ประวัติเอ');

    await search(page).fill('ประวัติ');
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole('button', { name: 'เมื่อวาน' }).click();
    await expect(page.getByText('ไม่พบบิลที่ตรงกับที่ค้นหา')).toBeVisible();
    await page.getByRole('button', { name: 'วันนี้' }).click();
    await expect(rows(page)).toHaveCount(2);
  });

  test('an old bill is printed again, marked as a copy', async ({ page }) => {
    await catchPrints(page);
    await openAdmin(page, '/admin/sales/bills');
    await rows(page).filter({ hasText: 'ประวัติเอ' }).click();
    const detail = page.getByRole('dialog', { name: `บิล ${number(bills[0])}` });
    await expect(detail).toContainText('ใบเสร็จรับเงิน (สำเนา)');
    await expect(detail).toContainText(`เลขที่บิล ${number(bills[0])}`);
    await expect(detail).toContainText('ข้าวผัด');
    await detail.getByRole('button', { name: 'พิมพ์ซ้ำ' }).click();
    await expect.poll(() => page.evaluate(() => window.prints)).toEqual(['print-bill']);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.receipt')).toBeVisible();
    await expect(page.locator('.bill-list')).toBeHidden(); // only the receipt goes on paper
  });

  test('a cancelled bill needs a reason, stays in the history and no longer counts as a sale', async ({ page, request }) => {
    const before = await today(request);
    await openAdmin(page, '/admin/sales/bills');
    await rows(page).filter({ hasText: 'ประวัติบี' }).click();
    const detail = page.getByRole('dialog', { name: `บิล ${number(bills[1])}`, exact: true });
    await detail.getByRole('button', { name: 'ยกเลิกบิล' }).click();
    const dialog = page.getByRole('dialog', { name: `ยกเลิกบิล ${number(bills[1])}?` });
    const confirm = dialog.getByRole('button', { name: 'ยืนยันยกเลิกบิล' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('button', { name: 'ผิดโต๊ะ' }).click();
    await expect(dialog.getByLabel('เหตุผลที่ยกเลิก')).toHaveValue('ผิดโต๊ะ');
    await dialog.getByLabel(/ยกเลิก 1 ออเดอร์ของบิลนี้ที่ยังอยู่ในครัว/).check();
    await confirm.click();

    await expect(detail).toContainText('ยกเลิกบิลแล้ว');
    await expect(detail).toContainText('ผิดโต๊ะ');
    await expect(detail.getByRole('button', { name: 'ยกเลิกบิล' })).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(rows(page).filter({ hasText: 'ประวัติบี' })).toContainText('ยกเลิกแล้ว');
    expect(await today(request)).toBe(before - bills[1].total);
    const kitchen = await api(request, 'GET', '/kitchen/orders');
    expect(kitchen.some((o) => o.table_name === 'ประวัติบี')).toBe(false);
  });
});
