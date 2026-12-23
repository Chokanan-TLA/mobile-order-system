import { api, expect, newTable, openAdmin, pageOverflow, test } from './helpers.js';

const itemOf = async (request, name) => (await api(request, 'GET', '/menu')).items.find((i) => i.name === name);

async function openEditor(page, name) {
  await openAdmin(page);
  await page.getByRole('button', { name: `แก้ไข ${name}` }).click();
  return page.getByRole('dialog', { name: 'แก้ไขเมนู' });
}

test.describe('on a phone (375px)', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('the editor fills the screen, nothing is cut off sideways, and the buttons stay in view', async ({ page }) => {
    const editor = await openEditor(page, 'ข้าวกะเพรา');
    const body = editor.locator('.modal-body');
    expect(await editor.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 667 });

    for (const where of ['top', 'bottom']) {
      await body.evaluate((el, w) => el.scrollTo(0, w === 'top' ? 0 : el.scrollHeight), where);
      for (const name of ['ยกเลิก', 'บันทึก']) {
        await expect(editor.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      }
    }
    // Every field ends inside the screen.
    for (const box of await editor.locator('input:visible, select, button').all()) {
      const { x, width } = await box.boundingBox();
      expect(x + width).toBeLessThanOrEqual(375);
    }
    expect(await pageOverflow(page)).toBe(0);
  });

  test('an option group has its name on one full line and its rules on the next', async ({ page }) => {
    const editor = await openEditor(page, 'ข้าวกะเพรา');
    const group = editor.locator('.opt-editor').first();
    const card = await group.boundingBox();
    const name = await group.getByLabel('ชื่อกลุ่มตัวเลือก').boundingBox();
    expect(name.width).toBeGreaterThan(card.width - 30);
    const rules = [group.getByText('ต้องเลือก'), group.getByText('สูงสุด'), group.getByRole('button', { name: 'ลบกลุ่ม' })];
    const middles = [];
    for (const r of rules) {
      const box = await r.boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(name.y + name.height);
      middles.push(box.y + box.height / 2);
    }
    expect(Math.max(...middles) - Math.min(...middles), 'the three rules share one line').toBeLessThan(4);
  });
});

test('editing an item shows its display order and saving keeps it', async ({ page, request }) => {
  const before = (await itemOf(request, 'ก๋วยเตี๋ยวน้ำใส')).sort_order;
  const editor = await openEditor(page, 'ก๋วยเตี๋ยวน้ำใส');
  await expect(editor.getByLabel('ลำดับการแสดง')).toHaveValue(String(before));
  await editor.getByLabel('คำอธิบาย').fill('น้ำซุปกระดูกหมูตุ๋น 8 ชั่วโมง');
  await editor.getByRole('button', { name: 'บันทึก' }).click();
  await expect(editor).toBeHidden();
  expect((await itemOf(request, 'ก๋วยเตี๋ยวน้ำใส')).sort_order).toBe(before);
});

test('a photo from this device is made smaller, saved and shown to customers', async ({ page, request }) => {
  const table = await newTable(request, 'โต๊ะดูรูป');
  const editor = await openEditor(page, 'ข้าวผัด');
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(0, 0, 3000, 2000);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await editor.locator('input[type=file]').setInputFiles({ name: 'ข้าวผัด.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
  await expect(editor.getByRole('img', { name: 'ตัวอย่างรูปเมนู' })).toBeVisible();
  await editor.getByRole('button', { name: 'บันทึก' }).click();
  await expect(editor).toBeHidden();

  const { image_url: url } = await itemOf(request, 'ข้าวผัด');
  expect(url).toMatch(/^\/api\/images\//);
  await page.goto(`/t/${table.token}`);
  const picture = page.locator('.menu-card').filter({ hasText: 'ข้าวผัด' }).locator('img');
  await expect(picture).toHaveAttribute('src', url);
  await expect.poll(() => picture.evaluate((img) => [img.naturalWidth, img.naturalHeight])).toEqual([1000, 667]);

  // A link still works, and takes the place of the photo.
  const link = 'https://pictures.test/fried-rice.png';
  await page.route(link, (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from(photo, 'base64') }));
  const again = await openEditor(page, 'ข้าวผัด');
  await again.getByLabel('หรือใส่ลิงก์รูป (URL)').fill(link);
  await expect(again.getByRole('img', { name: 'ตัวอย่างรูปเมนู' })).toHaveAttribute('src', link);
  await again.getByRole('button', { name: 'บันทึก' }).click();
  await expect(again).toBeHidden();
  const saved = await itemOf(request, 'ข้าวผัด');
  expect(saved.image_url).toBe(link);
  await api(request, 'PUT', `/admin/items/${saved.id}`, { ...saved, image_url: '' }); // no picture for the other tests
});

test('a file that is not a picture is refused with a reason', async ({ page }) => {
  const editor = await openEditor(page, 'ผัดไทย');
  await editor.locator('input[type=file]').setInputFiles({ name: 'เมนู.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(editor.getByRole('alert')).toHaveText('เปิดไฟล์รูปนี้ไม่ได้ ลองใช้ไฟล์ .jpg หรือ .png');
});
