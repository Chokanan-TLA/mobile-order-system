import { callStaff, emptyRestaurant, expect, newTable, openAdmin, openTab, order, refresh, test } from './helpers.js';

const alerts = (page) => page.getByRole('region', { name: 'แจ้งเตือน' });
const alert = (page, text) => alerts(page).getByRole('listitem').filter({ hasText: text });

test.beforeEach(({ request }) => emptyRestaurant(request));

test('new orders, calls and bill requests show up on every page, the bill first', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะแจ้งเตือน');
  await openAdmin(page, '/admin/settings');
  await expect(page.getByLabel('ชื่อร้าน')).toBeVisible();
  await expect(alerts(page)).toBeHidden();

  await order(request, table, 'น้ำเปล่า', 2);
  await callStaff(request, table, 'waiter');
  await callStaff(request, table, 'bill');
  await expect(alerts(page)).toContainText('โต๊ะแจ้งเตือน ขอเช็คบิล', { timeout: 8000 }); // by itself, within seconds
  for (const tab of ['เมนู', 'หมวดหมู่', 'โต๊ะ', 'ยอดขาย', 'ตั้งค่า']) {
    await openTab(page, tab);
    await expect(alerts(page).getByRole('listitem')).toHaveText([/ขอเช็คบิล/]);
  }
  await expect(page).toHaveTitle('(3) ตั้งค่า · หลังร้าน');
  await alerts(page).getByRole('button', { name: 'ดูอีก 2 รายการ' }).click();
  await expect(alerts(page).getByRole('listitem')).toHaveText([/ขอเช็คบิล/, /เรียกพนักงาน/, /สั่งใหม่ 2 รายการ ฿30/]);
});

test('what is acknowledged in the back office is acknowledged in the kitchen, and the other way round', async ({ page, context, request }) => {
  const table = await newTable(request, 'โต๊ะรับทราบ');
  await order(request, table, 'ผัดไทย');
  await callStaff(request, table, 'waiter');
  await callStaff(request, table, 'bill');
  await openAdmin(page);
  const kitchen = await context.newPage();
  await openAdmin(kitchen, '/kitchen');
  const calls = kitchen.locator('.kds-call');
  const ticket = kitchen.getByRole('article').filter({ hasText: table.name });
  await expect(calls).toHaveCount(2);
  await expect(ticket).not.toContainText('รับทราบแล้ว');

  await alerts(page).getByRole('button', { name: /^ดูอีก/ }).click();
  await alert(page, 'เรียกพนักงาน').getByRole('button', { name: 'รับทราบ' }).click();
  await alert(page, 'สั่งใหม่').getByRole('button', { name: 'รับทราบ' }).click();
  await expect(alerts(page).getByRole('listitem')).toHaveCount(1);
  await refresh(kitchen);
  await expect(calls).toHaveText([/ขอเช็คบิล/]);
  await expect(ticket).toContainText('หลังร้านรับทราบแล้ว');

  await calls.getByRole('button', { name: 'รับทราบ' }).click();
  await expect(calls).toHaveCount(0);
  await refresh(page);
  await expect(alerts(page)).toBeHidden();
});

test('the bill can be opened from its alert on any page', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเรียกเก็บเงิน');
  await order(request, table, 'น้ำเปล่า', 3);
  await callStaff(request, table, 'bill');
  await openAdmin(page, '/admin/categories');
  await alert(page, 'ขอเช็คบิล').getByRole('button', { name: 'เช็คบิล' }).click();
  await expect(page.getByRole('dialog', { name: 'เช็คบิล · โต๊ะเรียกเก็บเงิน' })).toContainText('฿45');
});

test('new alerts beep once, until the sound is turned off', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะเสียง');
  await page.addInitScript(() => {
    window.tones = 0;
    const { createOscillator } = BaseAudioContext.prototype;
    BaseAudioContext.prototype.createOscillator = function () {
      window.tones++;
      return createOscillator.call(this);
    };
  });
  const beeps = () => page.evaluate(() => window.tones / 2); // one beep is two tones
  const sound = page.getByRole('button', { name: /^เสียงเตือน/ });

  await openAdmin(page, '/admin/menu');
  await expect(sound).toHaveAccessibleName('เสียงเตือน: แตะเพื่อเปิดเสียง'); // browsers want a tap first
  await page.getByRole('heading', { level: 1 }).click();
  await expect(sound).toHaveAccessibleName('เสียงเตือน: เสียงเปิดอยู่');
  await callStaff(request, table, 'waiter');
  await refresh(page);
  await expect.poll(beeps).toBe(1);
  await refresh(page);
  await expect(alerts(page).getByRole('listitem')).toHaveCount(1);
  expect(await beeps()).toBe(1);

  await sound.click();
  await expect(sound).toHaveAccessibleName('เสียงเตือน: เสียงปิดอยู่');
  await callStaff(request, table, 'bill');
  await refresh(page);
  await expect(alert(page, 'ขอเช็คบิล')).toBeVisible();
  expect(await beeps()).toBe(1);
  await page.reload();
  await expect(sound).toHaveAccessibleName('เสียงเตือน: เสียงปิดอยู่');
});
