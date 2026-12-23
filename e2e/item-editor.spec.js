import { test, expect } from '@playwright/test';
import { api, openAdmin, pageOverflow } from './helpers.js';

async function openEditor(page, name) {
  await openAdmin(page);
  await page.locator('tr:visible, article:visible').filter({ hasText: name }).getByRole('button', { name: 'แก้ไข' }).click();
  return page.getByRole('dialog', { name: 'แก้ไขเมนู' });
}

test.describe('on a phone (375px)', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('the editor fills the screen, nothing is cut off sideways, and the buttons stay in view', async ({ page }) => {
    const editor = await openEditor(page, 'ข้าวกะเพรา');
    const body = editor.locator('.modal-body');
    const screen = { x: 0, y: 0, width: 375, height: 667 };
    expect(await editor.boundingBox()).toEqual(screen);

    for (const where of ['top', 'bottom']) {
      await body.evaluate((el, w) => el.scrollTo(0, w === 'top' ? 0 : el.scrollHeight), where);
      expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth), `sideways scroll at the ${where}`).toBe(0);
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
  const orderOf = async () => (await api(request, 'GET', '/menu')).items.find((i) => i.name === 'ก๋วยเตี๋ยวน้ำใส').sort_order;
  const before = await orderOf();
  const editor = await openEditor(page, 'ก๋วยเตี๋ยวน้ำใส');
  await expect(editor.getByLabel('ลำดับการแสดง')).toHaveValue(String(before));
  await editor.getByLabel('คำอธิบาย').fill('น้ำซุปกระดูกหมูตุ๋น 8 ชั่วโมง');
  await editor.getByRole('button', { name: 'บันทึก' }).click();
  await expect(editor).toBeHidden();
  expect(await orderOf()).toBe(before);
});
