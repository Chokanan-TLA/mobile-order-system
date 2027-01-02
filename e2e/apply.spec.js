// Asking for a shop: the form, the page that shows what became of it, and the
// platform admin who decides.
import { expect, offStandard, pageOverflow, smallTargets, test, useCookie } from './helpers.js';

const PASSWORD = 'ข้าวผัดกุ้ง-9';
let count = 0;
async function openApplications(page, site) {
  const admin = await site.person({ name: 'โย', email: `yo-apply${++count}@example.com`, password: PASSWORD });
  await site.query('UPDATE users SET is_platform_admin = TRUE WHERE id = $1', [admin.id]);
  await useCookie(page, admin.cookie);
  await page.goto('/platform/applications');
}
async function fill(page, { shop, name = 'ป้าแดง', email = `apply${++count}@example.com`, phone = '081-234 5678' }) {
  await page.goto('/apply');
  await page.getByLabel(/^ชื่อร้าน/).fill(shop);
  await page.getByLabel('ประเภทร้าน').selectOption('อีสาน / ส้มตำ');
  await page.getByLabel('จังหวัด').selectOption('ขอนแก่น');
  await page.getByLabel(/^ชื่อเจ้าของร้าน/).fill(name);
  await page.getByLabel('เบอร์โทร').fill(phone);
  await page.getByLabel(/^อีเมล/).fill(email);
  await page.getByLabel(/^ยินยอม/).check();
}
const sendIt = (page) => page.getByRole('button', { name: 'ส่งใบสมัคร' }).click();
const card = (page, shop) => page.locator('.shop-card', { hasText: shop });
test.beforeEach(({ site }) => site.query('DELETE FROM sign_in_tries'));

test('from the form to the own back office', async ({ page, site, browser }) => {
  const hers = await (await browser.newContext()).newPage();
  await hers.goto('/');
  await hers.getByRole('link', { name: 'สมัครเปิดร้าน' }).click();
  await sendIt(hers);
  await expect(hers.locator('.field-error')).toHaveCount(7);
  await expect(hers.getByLabel(/^ชื่อร้าน/)).toBeFocused();
  await fill(hers, { shop: 'Somtam ป้าแดง' });
  await hers.getByLabel(/^เพจร้าน/).fill('facebook.com/padaeng');
  await sendIt(hers);
  await expect(hers.getByRole('heading', { name: 'ได้รับใบสมัครแล้ว' })).toBeVisible();
  await expect(hers).toHaveURL(/\/apply\/status#.{40,}$/);

  await openApplications(page, site);
  await expect(page.getByRole('link', { name: /^ใบสมัคร/ })).toContainText('1');
  await expect(card(page, 'Somtam')).toContainText('0812345678');
  await expect(card(page, 'Somtam').getByRole('link', { name: 'https://facebook.com/padaeng' })).toHaveAttribute('rel', /noopener/);
  await page.getByRole('button', { name: 'อนุมัติ Somtam ป้าแดง', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/^ชื่อร้านในที่อยู่เว็บ/)).toHaveValue('somtam');
  await expect(dialog.getByLabel(/^ชื่อเจ้าของร้าน/)).toHaveValue('ป้าแดง');
  await dialog.getByRole('button', { name: 'เปิดร้าน' }).click();
  await expect(dialog.getByRole('textbox', { name: 'ลิงก์ตั้งรหัสผ่าน' })).toHaveValue(/set-password#/);
  await page.keyboard.press('Escape');
  await expect(page.getByText('ไม่มีใบสมัครที่รอตรวจ')).toBeVisible();
  await page.getByRole('button', { name: /^อนุมัติแล้ว 1/ }).click();
  await expect(card(page, 'Somtam')).toContainText('/s/somtam');

  // Later, on the same phone, without the link.
  await hers.goto('/apply');
  await hers.getByRole('link', { name: 'ดูสถานะใบสมัคร' }).click();
  await hers.getByRole('button', { name: 'ตั้งรหัสผ่านและเข้าหลังร้าน' }).click();
  await hers.getByLabel(/^รหัสผ่านใหม่/).fill(PASSWORD);
  await hers.getByRole('button', { name: 'บันทึกและเข้าสู่ระบบ' }).click();
  await expect(hers).toHaveURL(/\/s\/somtam\/admin\/menu$/);
  await hers.context().close();
});

test('turned down with a reason, thought over again, and taken back by the applicant', async ({ page, site, browser }) => {
  const his = await (await browser.newContext()).newPage();
  await fill(his, { shop: 'ครัวลุงดำ' });
  await sendIt(his);
  await expect(his.getByRole('heading', { name: 'ได้รับใบสมัครแล้ว' })).toBeVisible();
  await openApplications(page, site);
  await page.getByRole('button', { name: 'ไม่อนุมัติ ครัวลุงดำ' }).click();
  await page.getByRole('dialog').getByLabel(/^เหตุผล/).fill('ขอเบอร์ที่ติดต่อได้');
  await page.getByRole('dialog').getByRole('button', { name: 'ไม่อนุมัติ' }).click();
  await expect(card(page, 'ครัวลุงดำ')).toHaveCount(0);
  await his.reload();
  await expect(his.getByText('เหตุผล: ขอเบอร์ที่ติดต่อได้')).toBeVisible();
  await page.getByRole('button', { name: /^ไม่อนุมัติ 1/ }).click();
  await page.getByRole('button', { name: 'พิจารณาใหม่ ครัวลุงดำ' }).click();
  await his.reload();
  await his.getByRole('button', { name: /^ยกเลิกใบสมัคร/ }).click();
  await his.getByRole('dialog').getByRole('button', { name: 'ยกเลิกใบสมัคร' }).click();
  await expect(his).toHaveURL(/\/apply$/);
  await expect(his.getByText('เครื่องนี้เคยส่งใบสมัครแล้ว')).toHaveCount(0);
  await page.reload();
  await expect(card(page, 'ครัวลุงดำ')).toHaveCount(0);
  await his.goto('/apply/status#no-such-application');
  await expect(his.getByRole('heading', { name: 'ไม่พบใบสมัคร' })).toBeVisible();
  await his.context().close();
});

test('the back office of the platform admin tells that somebody is waiting', async ({ page, site }) => {
  await fill(page, { shop: 'ร้านรออยู่' });
  await sendIt(page);
  await expect(page.getByRole('heading', { name: 'ได้รับใบสมัครแล้ว' })).toBeVisible();
  await openApplications(page, site);
  await page.goto('/admin');
  await page.locator('.shop-strip').getByRole('link', { name: /แอดมินกลาง/ }).click();
  await expect(page).toHaveURL(/\/platform\/applications$/);
  await expect(card(page, 'ร้านรออยู่')).toBeVisible();
});

for (const width of [360, 768, 1440]) {
  test(`everything about applications fits and can be pressed at ${width}px`, async ({ page, site }) => {
    await page.setViewportSize({ width, height: 800 });
    const shop = `ร้านข้าวมันไก่ชื่อยาวมากสาขาถนนสุขุมวิทซอยหนึ่งร้อยเอ็ด ${width}`;
    const check = async (what) => {
      expect(await pageOverflow(page), `${what} is too wide`).toBeLessThanOrEqual(0);
      expect(await smallTargets(page), what).toEqual([]);
      expect(await offStandard(page), what).toEqual([]);
    };
    await page.goto('/apply');
    await sendIt(page);
    await check('the form with errors');
    const email = `a-very-long-address-that-goes-on-and-on-${width}@example-restaurant.com`;
    await fill(page, { shop, email });
    await page.getByLabel(/^เพจร้าน/).fill(`https://facebook.com/${'padaeng'.repeat(20)}`);
    await page.getByLabel(/^อยากบอกอะไรเพิ่ม/).fill('อยากเริ่มใช้ต้นเดือนหน้า\nมีสองสาขา');
    await sendIt(page);
    await expect(page.getByRole('heading', { name: 'ได้รับใบสมัครแล้ว' })).toBeVisible();
    await check('waiting');
    const status = page.url();
    await site.person({ email });
    await openApplications(page, site);
    await expect(card(page, shop)).toContainText('มีบัญชีอยู่แล้ว');
    await check('the list');
    await card(page, shop).getByRole('button', { name: /^อนุมัติ/ }).click();
    await check('approving');
    await page.keyboard.press('Escape');
    await card(page, shop).getByRole('button', { name: /^ไม่อนุมัติ/ }).click();
    await check('turning down');
    await page.getByRole('dialog').getByRole('button', { name: 'ไม่อนุมัติ' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /^ไม่อนุมัติ \d/ }).click();
    await check('turned down');
    await page.goto(status);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'ใบสมัครยังไม่ผ่าน' })).toBeVisible();
    await check('the answer');
  });
}
