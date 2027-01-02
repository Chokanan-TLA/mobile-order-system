import { emptyRestaurant, expect, openAdmin, openTab, test } from './helpers.js';

// The title counts what is still waiting, also from other tests.
test.beforeEach(({ request }) => emptyRestaurant(request));

const TABS = [['เมนู', 'menu'], ['หมวดหมู่', 'categories'], ['สต็อก', 'stock'], ['โต๊ะ', 'tables'], ['ยอดขาย', 'sales'], ['พนักงาน', 'staff'], ['ตั้งค่า', 'settings']];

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
  await expect(page).toHaveURL(/\/admin\/staff$/);
  await expect(page.getByRole('heading', { name: 'เครื่องของร้าน' })).toBeVisible();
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

test('every page starts at its top, from a tab and from its address', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  const position = () => page.evaluate(() => Math.round(scrollY));
  const goTo = { tab: () => openTab(page, 'ตั้งค่า'), address: () => page.goto('/admin/settings') };
  for (const [how, open] of Object.entries(goTo)) {
    await openAdmin(page, '/admin/menu');
    await expect(page.locator('.item-row').first()).toBeVisible();
    await page.evaluate(() => scrollTo(0, 300));
    expect(await position()).toBe(300);
    await open();
    await expect(page.locator('.settings-preview')).toBeAttached();
    expect(await position(), how).toBe(0);
  }
});

test('the kitchen and the back office can be put on the home screen, each as an app of its own', async ({ page, request }) => {
  for (const signedIn of [false, true]) { // a new tablet still shows the page to sign in
    for (const [path, name] of [['/kitchen', 'จอครัว'], ['/admin/menu', 'หลังร้าน']]) {
      await (signedIn ? openAdmin(page, path) : page.goto(path));
      await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toHaveCount(signedIn ? 0 : 1);
      await expect(page.locator('link[rel=manifest]')).toHaveCount(1);
      const app = await (await request.get(await page.locator('link[rel=manifest]').getAttribute('href'))).json();
      expect(app).toMatchObject({ name, display: 'standalone', start_url: expect.stringMatching(/^\/(kitchen|admin)$/) });
      const icons = [...app.icons.map((i) => i.src), await page.locator('link[rel=apple-touch-icon]').getAttribute('href')];
      expect(icons).toHaveLength(4);
      for (const icon of icons) expect((await request.get(icon)).headers()['content-type'], icon).toBe('image/png');
    }
  }
});

test('the kitchen links back to the back office', async ({ page }) => {
  await openAdmin(page, '/admin/tables');
  await page.getByRole('link', { name: 'จอครัว' }).click();
  await expect(page.getByRole('heading', { name: 'ครัว', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'กลับหลังร้าน' }).click();
  await expect(page).toHaveURL(/\/admin\/menu$/);
});
