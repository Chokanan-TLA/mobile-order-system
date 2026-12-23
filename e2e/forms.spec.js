import { expect, openAdmin, openTab, test } from './helpers.js';

test.beforeEach(({ page }) => openAdmin(page));

const field = (page, name) => page.getByRole('dialog').getByLabel(name);
const save = (page) => page.getByRole('dialog').getByRole('button', { name: 'บันทึก', exact: true }).click();

test('a new item says under each field what is missing, and nothing is dropped silently', async ({ page }) => {
  await openTab(page, 'เมนู');
  await page.getByRole('button', { name: '+ เพิ่มเมนู' }).click();
  await page.getByRole('button', { name: '+ เพิ่มกลุ่มตัวเลือก' }).click();
  await save(page);

  await expect(page.locator('.field-error')).toHaveText(['ใส่ชื่อเมนู', 'ใส่ราคา', 'ใส่ชื่อกลุ่มตัวเลือก หรือลบกลุ่มนี้', 'ใส่ชื่อตัวเลือก หรือลบแถวนี้']);
  await expect(field(page, 'ชื่อเมนู *')).toBeFocused();
  await field(page, 'ราคา (บาท) *').fill('59.555');
  await expect(page.getByText('ราคาต้องเป็นตัวเลข 0 ขึ้นไป ทศนิยมไม่เกิน 2 ตำแหน่ง')).toBeVisible();

  await field(page, 'ชื่อเมนู *').fill('ข้าวไข่เจียว');
  await field(page, 'ราคา (บาท) *').fill('59.50');
  await field(page, 'ชื่อกลุ่มตัวเลือก').fill('ขนาด');
  await field(page, 'ชื่อตัวเลือก').fill('พิเศษ');
  await field(page, 'ราคาเพิ่ม').fill('10.25');
  await expect(page.locator('.field-error')).toHaveCount(0);
  await save(page);
  await expect(page.locator('.toast')).toHaveText('เพิ่ม "ข้าวไข่เจียว" แล้ว');
  await expect(page.locator('.item-row', { hasText: 'ข้าวไข่เจียว' })).toContainText('฿59.50');
});

test('a price of 0 is confirmed before it is saved', async ({ page }) => {
  await openTab(page, 'เมนู');
  await page.getByRole('button', { name: 'แก้ไข น้ำเปล่า' }).click();
  await field(page, 'ราคา (บาท) *').fill('0');
  await save(page);
  const question = page.getByRole('dialog', { name: 'ราคา 0 บาท ถูกต้องไหม?' });
  await question.getByRole('button', { name: 'ยกเลิก' }).click();
  await field(page, 'ราคา (บาท) *').fill('15');
  await save(page);
  await expect(page.locator('.toast')).toHaveText('บันทึก "น้ำเปล่า" แล้ว');
});

test('unsaved changes are not lost by closing the window or leaving the page', async ({ page }) => {
  await openTab(page, 'เมนู');
  await page.getByRole('button', { name: 'แก้ไข ข้าวผัด' }).click();
  await page.keyboard.press('Escape'); // nothing changed: closes right away
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: 'แก้ไข ข้าวผัด' }).click();
  await field(page, 'คำอธิบาย').fill('หอมกระทะ');
  await page.keyboard.press('Escape');
  const question = page.getByRole('dialog', { name: 'ออกโดยไม่บันทึก?' });
  await question.getByRole('button', { name: 'แก้ไขต่อ' }).click();
  await expect(field(page, 'คำอธิบาย')).toHaveValue('หอมกระทะ');
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: 'ออกโดยไม่บันทึก' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openTab(page, 'ตั้งค่า');
  await page.getByLabel('ชื่อร้าน (แสดงบนหัวบิล)').fill('ร้านทดสอบ');
  await page.getByRole('link', { name: 'หมวดหมู่' }).click();
  await question.getByRole('button', { name: 'แก้ไขต่อ' }).click();
  await expect(page.getByLabel('ชื่อร้าน (แสดงบนหัวบิล)')).toHaveValue('ร้านทดสอบ');
  await page.getByRole('link', { name: 'หมวดหมู่' }).click();
  await question.getByRole('button', { name: 'ออกโดยไม่บันทึก' }).click();
  await expect(page.getByRole('heading', { name: 'หมวดหมู่' })).toBeVisible();
});

test('categories cannot share a name, and a blank name goes back to the old one', async ({ page }) => {
  await openTab(page, 'หมวดหมู่');
  await page.getByRole('button', { name: 'เพิ่ม', exact: true }).click();
  await expect(page.getByText('ใส่ชื่อหมวดหมู่', { exact: true })).toBeVisible();
  await page.getByLabel('ชื่อหมวดหมู่ใหม่').fill(' เครื่องดื่ม ');
  await expect(page.getByText('มีหมวดหมู่ "เครื่องดื่ม" อยู่แล้ว')).toBeVisible();

  const name = page.locator('.cat-row', { has: page.locator('input[value="ก๋วยเตี๋ยว"]') }).locator('input').nth(1);
  await name.fill('  ');
  await name.press('Enter');
  await expect(name).toHaveValue('ก๋วยเตี๋ยว');
  await expect(page.locator('.toast')).toContainText('ชื่อหมวดหมู่ว่างไม่ได้');
  await name.fill('เครื่องดื่ม');
  await name.press('Enter');
  await expect(name).toHaveValue('ก๋วยเตี๋ยว');
});

test('a dialog that deletes starts on "cancel"', async ({ page }) => {
  await openTab(page, 'เมนู');
  await page.getByRole('button', { name: 'ลบ ผัดไทย' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'ยกเลิก' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.item-row', { hasText: 'ผัดไทย' })).toBeVisible();
});
