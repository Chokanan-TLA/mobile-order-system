import { parseMoney } from './money.js';

const PRICE = 'ราคาต้องเป็นตัวเลข 0 ขึ้นไป ทศนิยมไม่เกิน 2 ตำแหน่ง';
const isBlank = (text) => !String(text ?? '').trim();
const isLink = (url) => /^(https?:\/\/|\/api\/images\/)/i.test(url.trim());
// A whole number that fits in the database.
export const isWhole = (n) => Number.isInteger(Number(n)) && Math.abs(n) < 2 ** 31;

// What is wrong with a menu item, as { field: message }. The form shows each
// message under its field, and the server refuses the item with the first one.
export function itemErrors(item) {
  const errors = {};
  if (isBlank(item.name)) errors.name = 'ใส่ชื่อเมนู';
  if (isBlank(item.price)) errors.price = 'ใส่ราคา';
  else if (!Number.isFinite(parseMoney(item.price))) errors.price = PRICE;
  if (!isBlank(item.sort_order) && !isWhole(item.sort_order)) errors.sort_order = 'ลำดับการแสดงต้องเป็นจำนวนเต็ม';
  if (!isBlank(item.image_url) && !isLink(item.image_url)) errors.image_url = 'ลิงก์รูปต้องขึ้นต้นด้วย https://';

  item.options.forEach((group, g) => {
    const at = `options.${g}`;
    if (isBlank(group.name)) errors[`${at}.name`] = 'ใส่ชื่อกลุ่มตัวเลือก หรือลบกลุ่มนี้';
    if (!isWhole(group.max) || Number(group.max) < 1) errors[`${at}.max`] = 'จำนวนสูงสุดต้องเป็นจำนวนเต็ม 1 ขึ้นไป';
    if (!group.choices.length) errors[`${at}.choices`] = 'เพิ่มตัวเลือกอย่างน้อย 1 อย่าง หรือลบกลุ่มนี้';
    group.choices.forEach((choice, c) => {
      if (isBlank(choice.name)) errors[`${at}.choices.${c}.name`] = 'ใส่ชื่อตัวเลือก หรือลบแถวนี้';
      if (!isBlank(choice.price) && !Number.isFinite(parseMoney(choice.price))) errors[`${at}.choices.${c}.price`] = PRICE;
    });
  });
  return errors;
}
