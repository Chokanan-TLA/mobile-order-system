import { withChoiceIds } from './choices.js';
import { newToken } from './token.js';

// A menu and five tables to try everything with. No shop gets them by itself:
// they are for a new installation, and for who asks for them when opening a shop.
export async function addSampleMenu(db, shopId) {
  const cat = async (name, sort) =>
    (await db.query('INSERT INTO categories (shop_id, name, sort_order) VALUES ($1,$2,$3) RETURNING id', [shopId, name, sort])).rows[0].id;
  const main = await cat('อาหารจานเดียว', 1);
  const noodle = await cat('ก๋วยเตี๋ยว', 2);
  const drink = await cat('เครื่องดื่ม', 3);

  const spicy = { name: 'ระดับความเผ็ด', required: true, max: 1, choices: [
    { name: 'ไม่เผ็ด', price: 0 }, { name: 'เผ็ดน้อย', price: 0 }, { name: 'เผ็ดกลาง', price: 0 }, { name: 'เผ็ดมาก', price: 0 } ] };
  const protein = { name: 'เลือกเนื้อสัตว์', required: true, max: 1, choices: [
    { name: 'หมู', price: 0 }, { name: 'ไก่', price: 0 }, { name: 'กุ้ง', price: 20 }, { name: 'ทะเลรวม', price: 30 } ] };
  const extras = { name: 'เพิ่มเติม', required: false, max: 3, choices: [
    { name: 'ไข่ดาว', price: 10 }, { name: 'ไข่เจียว', price: 15 }, { name: 'พิเศษ (เพิ่มปริมาณ)', price: 20 } ] };
  const size = { name: 'ขนาด', required: true, max: 1, choices: [ { name: 'ธรรมดา', price: 0 }, { name: 'ใหญ่', price: 10 } ] };
  const sweet = { name: 'ความหวาน', required: true, max: 1, choices: [
    { name: 'หวานน้อย', price: 0 }, { name: 'หวานปกติ', price: 0 }, { name: 'ไม่หวาน', price: 0 } ] };
  const noodleType = { name: 'เส้น', required: true, max: 1, choices: [
    { name: 'เส้นเล็ก', price: 0 }, { name: 'เส้นใหญ่', price: 0 }, { name: 'บะหมี่', price: 0 }, { name: 'วุ้นเส้น', price: 0 } ] };

  const items = [
    [main, 'ข้าวกะเพรา', 'ผัดกะเพราใบสด หอมกลิ่นพริกกระเทียม', 60, [protein, spicy, extras]],
    [main, 'ข้าวผัด', 'ข้าวผัดหอมกระทะ เสิร์ฟพร้อมมะนาว', 60, [protein, extras]],
    [main, 'ผัดไทย', 'เส้นจันท์ผัดซอสมะขาม ถั่วงอก กุยช่าย', 70, [protein, extras]],
    [noodle, 'ก๋วยเตี๋ยวต้มยำ', 'น้ำซุปต้มยำรสจัดจ้าน', 60, [noodleType, spicy, size]],
    [noodle, 'ก๋วยเตี๋ยวน้ำใส', 'น้ำซุปกระดูกหมูตุ๋น', 55, [noodleType, size]],
    [drink, 'ชาไทยเย็น', 'ชาไทยเข้มข้น', 45, [sweet, size]],
    [drink, 'กาแฟเย็น', 'กาแฟโรบัสต้าคั่วเข้ม', 50, [sweet, size]],
    [drink, 'น้ำเปล่า', '', 15, []],
  ];
  let i = 0;
  for (const [c, name, desc, price, opts] of items) {
    await db.query(
      'INSERT INTO menu_items (shop_id, category_id, name, description, price, options, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [shopId, c, name, desc, price, JSON.stringify(withChoiceIds(opts)), i++],
    );
  }
  for (let t = 1; t <= 5; t++) {
    await db.query('INSERT INTO tables (shop_id, name, token) VALUES ($1,$2,$3)', [shopId, `โต๊ะ ${t}`, newToken()]);
  }
}
