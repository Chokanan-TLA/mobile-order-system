// Signing in, adding people and devices, and what the pages show to every role.
import { emptyRestaurant, expect, newTable, offStandard, openAdmin, order, pageOverflow, setStatus, smallTargets, test, useCookie } from './helpers.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';
const signIn = (page) => page.getByRole('button', { name: 'เข้าสู่ระบบ' });
const signOut = (page) => page.getByRole('button', { name: 'ออกจากระบบ' }).click();
const tabs = (page) => page.locator('.admin-nav').getByRole('link');

test('an owner signs in with email and password, and signs out', async ({ page, site }) => {
  await site.person({ email: 'yo@example.com', password: PASSWORD });
  await page.goto('/admin/sales');
  await page.getByLabel('อีเมล').fill('yo@example.com');
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill('ผิดแน่นอน');
  await signIn(page).click();
  await expect(page.getByRole('alert')).toHaveText('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(PASSWORD);
  await page.getByLabel('แสดงรหัสผ่าน').check();
  await expect(page.getByLabel('รหัสผ่าน', { exact: true })).toHaveAttribute('type', 'text');
  await signIn(page).click();
  await expect(page.getByText('ยอดค้างชำระ')).toBeVisible(); // the page that was asked for
  await page.reload();
  await expect(page.getByText('ยอดค้างชำระ')).toBeVisible();
  expect(await page.evaluate(() => [document.cookie, localStorage.length])).toEqual(['', 0]);
  await signOut(page);
  await expect(signIn(page)).toBeVisible();
  await page.goto('/kitchen');
  await expect(signIn(page)).toBeVisible();
});

test('from a new cashier to a tablet where they sign in with their own PIN', async ({ page, context }) => {
  await openAdmin(page, '/admin/staff');
  await page.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  await expect(dialog.getByText('ใส่ชื่อ')).toBeVisible();
  await dialog.getByLabel(/^ชื่อ/).fill('น้องก้อย');
  await dialog.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('PIN ของน้องก้อย');
  const pin = await dialog.locator('.new-pin').textContent();
  expect(pin).toMatch(/^\d{6}$/);
  await dialog.getByRole('button', { name: 'ปิด', exact: true }).last().click();
  await expect(page.locator('.staff-row', { hasText: 'น้องก้อย' })).toContainText('แคชเชียร์');

  await page.getByRole('button', { name: 'ผูกเครื่องนี้' }).click();
  await dialog.getByRole('textbox').fill('แท็บเล็ตหน้าร้าน');
  await dialog.getByRole('button', { name: 'ผูกเครื่องนี้' }).click();
  await dialog.getByRole('button', { name: 'ตกลง' }).click();
  await expect(page.locator('.device-list li')).toContainText(['เครื่องนี้']);
  await signOut(page);

  await page.locator('.people-pick').getByRole('button', { name: /น้องก้อย/ }).click();
  await page.getByLabel('PIN ของ น้องก้อย').fill('000000');
  await signIn(page).click();
  await expect(page.getByRole('alert')).toHaveText('PIN ไม่ถูกต้อง');
  await expect(page.getByLabel('PIN ของ น้องก้อย')).toHaveValue('');
  await page.getByLabel('PIN ของ น้องก้อย').fill(pin);
  await signIn(page).click();
  await expect(tabs(page)).toHaveText(['เมนู', 'โต๊ะ', 'ยอดขาย']);

  // Taking the device back signs the cashier out within moments.
  const owner = await context.browser().newPage();
  await openAdmin(owner, new URL('/admin/staff', page.url()).href);
  await owner.getByRole('button', { name: 'เลิกผูก แท็บเล็ตหน้าร้าน' }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'เลิกผูก' }).click();
  await expect(owner.locator('.device-list')).toHaveCount(0);
  await owner.close();
  await expect(page.getByRole('alert')).toHaveText('หมดเวลาเข้าใช้งานแล้ว กรุณาเข้าสู่ระบบอีกครั้ง', { timeout: 8000 });
});

test('a new manager chooses a password with the link from the owner', async ({ page, context }) => {
  await openAdmin(page, '/admin/staff');
  await page.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^ชื่อ/).fill('มานี');
  await dialog.getByLabel('หน้าที่').selectOption('ผู้จัดการ');
  await dialog.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  await expect(dialog.getByText('อีเมลไม่ถูกต้อง')).toBeVisible();
  await dialog.getByLabel(/^อีเมล/).fill('manee@example.com');
  await dialog.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
  const link = await dialog.getByLabel('ลิงก์ตั้งรหัสผ่าน').inputValue();
  await page.keyboard.press('Escape');
  await expect(page.locator('.staff-row', { hasText: 'มานี' })).toContainText('ยังไม่ตั้งรหัสผ่าน');

  const hers = await (await context.browser().newContext()).newPage();
  await hers.goto(link);
  await expect(hers.getByText('สวัสดี มานี')).toBeVisible();
  expect(hers.url()).toMatch(/\/set-password$/); // the secret is not left in the address bar
  await hers.getByLabel(/^รหัสผ่านใหม่/).fill('1234567890');
  await hers.getByRole('button', { name: 'บันทึกและเข้าสู่ระบบ' }).click();
  await expect(hers.getByText('รหัสผ่านต้องไม่ใช่ตัวเลขล้วน')).toBeVisible();
  await hers.getByLabel(/^รหัสผ่านใหม่/).fill(PASSWORD);
  await hers.getByRole('button', { name: 'บันทึกและเข้าสู่ระบบ' }).click();
  await expect(tabs(hers)).toHaveText(['เมนู', 'หมวดหมู่', 'โต๊ะ', 'ยอดขาย', 'พนักงาน']);

  await hers.goto('/admin/staff');
  await expect(hers.locator('.staff-row', { hasText: 'เจ้าของร้าน' }).first().getByRole('button')).toHaveCount(0);
  await hers.locator('.staff-row', { hasText: 'คุณ' }).getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }).click();
  await hers.getByLabel('รหัสผ่านปัจจุบัน').fill(PASSWORD);
  await hers.getByLabel(/^รหัสผ่านใหม่/).fill(`${PASSWORD}ใหม่`);
  await hers.getByRole('dialog').getByRole('button', { name: 'บันทึก' }).click();
  await expect(hers.getByText(/เปลี่ยนรหัสผ่านแล้ว/)).toBeVisible();

  await hers.goto('about:blank');
  await hers.goto(link);
  await expect(hers.getByRole('alert')).toContainText('หมดอายุหรือถูกใช้ไปแล้ว');
  await hers.context().close();
});

test('a cashier sees only what a cashier may do', async ({ page, request }) => {
  await emptyRestaurant(request);
  const [busy, empty] = [await newTable(request, 'โต๊ะค้างจ่าย'), await newTable(request, 'โต๊ะไม่มีออเดอร์')];
  await order(request, busy, 'น้ำเปล่า');
  await openAdmin(page, '/admin', 'cashier');
  await expect(page.getByLabel('เปิดขาย น้ำเปล่า')).toBeVisible();
  await expect(page.getByRole('button', { name: /^(แก้ไข|ลบ|เพิ่มเมนู)/ })).toHaveCount(0);
  await expect(page.locator('.drag-handle')).toHaveCount(0);

  await page.goto('/admin/tables');
  await expect(page.getByRole('article', { name: empty.name }).getByRole('button', { name: 'เคลียร์โต๊ะ' })).toBeVisible();
  await expect(page.getByRole('article', { name: busy.name }).getByRole('button', { name: 'เคลียร์โต๊ะ' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'จัดการ QR' })).toHaveCount(0);
  await page.getByRole('article', { name: busy.name }).getByRole('button', { name: 'เช็คบิล' }).click();
  await page.getByRole('radio', { name: /พร้อมเพย์/ }).check();
  await page.getByRole('button', { name: /^ยืนยัน/ }).click();
  await page.keyboard.press('Escape');

  await page.goto('/admin/sales'); // goes on to what is allowed
  await expect(page).toHaveURL(/\/admin\/menu$/);
  await page.locator('.admin-nav').getByRole('link', { name: 'ยอดขาย' }).click();
  await expect(page).toHaveURL(/\/admin\/sales\/bills$/);
  await expect(page.locator('.bill-summary')).toHaveText(/^\d+ บิล$/);
  await page.locator('.bill-row').first().click();
  await expect(page.getByRole('button', { name: 'พิมพ์ซ้ำ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'ยกเลิกบิล' })).toHaveCount(0);
});

test('the kitchen staff have the kitchen screen and nothing else', async ({ page, request }) => {
  await emptyRestaurant(request);
  const table = await newTable(request, 'โต๊ะครัว');
  const [first] = [await order(request, table, 'น้ำเปล่า'), await order(request, table, 'ชาไทยเย็น')];
  await openAdmin(page, '/admin/settings', 'kitchen');
  await expect(page).toHaveURL(/\/kitchen$/);
  await expect(page.locator('.ticket')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'กลับหลังร้าน' })).toHaveCount(0);
  await setStatus(request, first, 'served');
  await page.locator('.ticket', { hasText: 'ชาไทยเย็น' }).getByRole('button', { name: 'ยกเลิก' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ยกเลิกออเดอร์' }).click();
  await expect(page.locator('.ticket', { hasText: 'ชาไทยเย็น' })).toHaveCount(0);
});

test.describe('while the shared PIN is open', () => {
  test.beforeEach(({ site }) => site.query('UPDATE shops SET shared_pin_closed_at = NULL'));
  test.afterEach(({ site }) => site.query('UPDATE shops SET shared_pin_closed_at = now()'));

  test('a device that remembers the PIN stays signed in, but no longer keeps the PIN', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('staff-pin', '1234'));
    await page.goto('/admin');
    await expect(tabs(page)).toHaveText(['เมนู', 'หมวดหมู่', 'โต๊ะ', 'ยอดขาย', 'ตั้งค่า']);
    expect(await page.evaluate(() => localStorage.getItem('staff-pin'))).toBeNull();
    await page.reload();
    await expect(tabs(page)).toHaveCount(5);
  });

  test('people sign in with it until the owner closes it', async ({ page, context }) => {
    await page.goto('/kitchen');
    await page.getByLabel('PIN พนักงาน').fill('1234');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'ครัว' })).toBeVisible();

    const owner = await context.browser().newPage();
    await openAdmin(owner, new URL('/admin/staff', page.url()).href);
    await owner.getByRole('button', { name: 'ปิด PIN เดิม' }).click();
    await owner.getByRole('dialog').getByRole('button', { name: 'ปิด PIN เดิม' }).click();
    await expect(owner.getByRole('button', { name: 'ปิด PIN เดิม' })).toHaveCount(0);
    await owner.close();
    await expect(page.getByLabel('อีเมล')).toBeVisible({ timeout: 8000 });
    await expect(page.getByLabel('PIN พนักงาน')).toHaveCount(0);
  });
});

test('the first owner makes an account with the setup code', async ({ page, site }) => {
  await page.goto('/setup');
  await expect(page.getByText('ตั้งบัญชีเจ้าของร้านไม่ได้ในตอนนี้')).toBeVisible(); // there is one
  await site.query(`UPDATE shop_members SET role = 'manager' WHERE role = 'owner'`);
  process.env.OWNER_SETUP_CODE = 'a-long-setup-code';
  try {
    await page.goto('/admin');
    await page.getByRole('link', { name: 'ตั้งบัญชีเจ้าของร้าน' }).click();
    await page.getByRole('button', { name: 'สร้างบัญชี' }).click();
    await expect(page.locator('.field-error')).toHaveCount(4);
    await page.getByLabel(/^รหัสตั้งต้น/).fill('a-long-setup-code');
    await page.getByLabel('ชื่อของคุณ').fill('โย');
    await page.getByLabel(/^อีเมล/).fill('first@example.com');
    await page.getByLabel(/^รหัสผ่านใหม่/).fill(PASSWORD);
    await page.getByRole('button', { name: 'สร้างบัญชี' }).click();
    await expect(page).toHaveURL(/\/admin\/staff$/);
    await expect(page.locator('.staff-row', { hasText: 'first@example.com' })).toContainText('คุณ');
  } finally {
    delete process.env.OWNER_SETUP_CODE;
    await site.query(`UPDATE shop_members SET role = 'owner' WHERE role = 'manager'`);
  }
});

for (const [width, height] of [[360, 740], [375, 812], [768, 1024], [1024, 768], [1440, 900]]) {
  test(`${width}px: signing in and the staff windows fit and are easy to press`, async ({ page, site }) => {
    await page.setViewportSize({ width, height });
    const check = async (where) => {
      expect(await pageOverflow(page), `sideways scroll: ${where}`).toBe(0);
      expect(await smallTargets(page), `small buttons: ${where}`).toEqual([]);
      expect(await offStandard(page), `not the standard: ${where}`).toEqual([]);
    };
    const long = 'สมชาย นามสกุลยาวมากจนเกินหนึ่งบรรทัดบนมือถือ';
    await site.person({ role: 'cashier', name: long, pin: '111222' });
    await page.goto('/admin');
    await expect(signIn(page)).toBeVisible();
    await check('email');
    const tablet = await site.device({ name: 'แท็บเล็ตหน้าร้านโซนริมน้ำชั้นสอง' });
    await useCookie(page, tablet.cookie);
    await page.reload();
    await expect(page.getByText('แตะชื่อของคุณ')).toBeVisible();
    await check('names');
    await page.getByRole('button', { name: new RegExp(long) }).first().click();
    await check('PIN');

    await openAdmin(page, '/admin/staff');
    await expect(page.locator('.device-list')).toBeVisible();
    await check('staff');
    await page.getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
    await page.getByLabel('หน้าที่').selectOption('ผู้จัดการ');
    await check('add a person');
    await page.getByLabel(/^ชื่อ/).fill('มานะ');
    await page.getByLabel(/^อีเมล/).fill(`mana${width}@example.com`);
    await page.getByRole('dialog').getByRole('button', { name: 'เพิ่มพนักงาน' }).click();
    const link = await page.getByLabel('ลิงก์ตั้งรหัสผ่าน', { exact: true }).inputValue();
    await check('link');
    await page.goto(link);
    await expect(page.getByText('สวัสดี มานะ')).toBeVisible();
    await check('choose a password');
    await site.query('DELETE FROM devices');
  });
}
