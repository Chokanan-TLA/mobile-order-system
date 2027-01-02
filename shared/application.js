// What somebody fills in to ask for a shop (/apply). Both sides check it with this.
import { emailError } from './password.js';

export const KINDS = ['อาหารตามสั่ง', 'ก๋วยเตี๋ยว / เส้น', 'อีสาน / ส้มตำ', 'ปิ้งย่าง / ชาบู', 'ซีฟู้ด', 'คาเฟ่ / เครื่องดื่ม', 'ของหวาน / เบเกอรี่', 'ร้านเหล้า / บาร์', 'อื่น ๆ'];
export const TABLES = ['ไม่เกิน 5 โต๊ะ', '6–15 โต๊ะ', '16–30 โต๊ะ', 'มากกว่า 30 โต๊ะ', 'ไม่มีโต๊ะ ขายกลับบ้าน'];
export const PROVINCES = `กรุงเทพมหานคร กระบี่ กาญจนบุรี กาฬสินธุ์ กำแพงเพชร ขอนแก่น จันทบุรี ฉะเชิงเทรา ชลบุรี ชัยนาท ชัยภูมิ ชุมพร เชียงราย เชียงใหม่
ตรัง ตราด ตาก นครนายก นครปฐม นครพนม นครราชสีมา นครศรีธรรมราช นครสวรรค์ นนทบุรี นราธิวาส น่าน บึงกาฬ บุรีรัมย์ ปทุมธานี ประจวบคีรีขันธ์ ปราจีนบุรี ปัตตานี
พระนครศรีอยุธยา พะเยา พังงา พัทลุง พิจิตร พิษณุโลก เพชรบุรี เพชรบูรณ์ แพร่ ภูเก็ต มหาสารคาม มุกดาหาร แม่ฮ่องสอน ยโสธร ยะลา ร้อยเอ็ด ระนอง ระยอง ราชบุรี
ลพบุรี ลำปาง ลำพูน เลย ศรีสะเกษ สกลนคร สงขลา สตูล สมุทรปราการ สมุทรสงคราม สมุทรสาคร สระแก้ว สระบุรี สิงห์บุรี สุโขทัย สุพรรณบุรี สุราษฎร์ธานี สุรินทร์
หนองคาย หนองบัวลำภู อ่างทอง อำนาจเจริญ อุดรธานี อุตรดิตถ์ อุทัยธานี อุบลราชธานี`.split(/\s+/);

// The longest that each may be. Everything else in a request is left out.
export const LONGEST = { shop_name: 80, kind: 40, province: 40, name: 60, phone: 30, email: 200, line_id: 50, table_count: 40, page_url: 300, message: 500 };
// How many days an application that was turned down is kept.
export const KEEP_DAYS = 90;

// "081-234 5678" and "+66 81 234 5678" are both 0812345678.
export const phoneOf = (text) => String(text ?? '').replace(/[\s().-]/g, '').replace(/^\+?66(?=\d{8,9}$)/, '0');

// The page of the shop as an address that can be opened, '' when there is none and
// null when it is not one. Nothing but http(s): it becomes a link for the admin.
export function pageUrlOf(text) {
  const given = String(text ?? '').trim();
  if (!given) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(given) ? given : `https://${given}`);
    const good = /^https?:$/.test(url.protocol) && /^[^.]+(\.[^.]+)+$/.test(url.hostname) && !url.username && !url.password;
    return good ? url.href : null;
  } catch {
    return null;
  }
}

// { field: what is wrong with it }, empty when it can be sent.
export function applicationErrors(form) {
  const text = (field) => String(form?.[field] ?? '').trim();
  const errors = {
    shop_name: text('shop_name') ? '' : 'ใส่ชื่อร้าน',
    kind: KINDS.includes(text('kind')) ? '' : 'เลือกประเภทร้าน',
    province: PROVINCES.includes(text('province')) ? '' : 'เลือกจังหวัด',
    name: text('name') ? '' : 'ใส่ชื่อของคุณ',
    phone: /^0\d{8,9}$/.test(phoneOf(text('phone'))) ? '' : 'ใส่เบอร์โทร 9 หรือ 10 หลัก เช่น 081 234 5678',
    email: emailError(text('email')),
    table_count: !text('table_count') || TABLES.includes(text('table_count')) ? '' : 'เลือกจำนวนโต๊ะจากรายการ',
    page_url: pageUrlOf(text('page_url')) === null ? 'ลิงก์ไม่ถูกต้อง เช่น facebook.com/ชื่อเพจ' : '',
    consent: form?.consent === true ? '' : 'ต้องยินยอมก่อนจึงจะส่งใบสมัครได้',
  };
  for (const [field, longest] of Object.entries(LONGEST)) {
    if (!errors[field] && text(field).length > longest) errors[field] = `ยาวเกินไป (ไม่เกิน ${longest} ตัวอักษร)`;
  }
  return Object.fromEntries(Object.entries(errors).filter(([, problem]) => problem));
}
