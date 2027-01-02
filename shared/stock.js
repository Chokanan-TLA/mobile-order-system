// The things a shop keeps in stock: fish, bottles of water, cases of beer, grams
// of chilli. Everything is counted in its own `unit`. A bigger one that it is
// bought in (`pack_name`, 1 pack = `pack_size` units) is only for people.
export const STOCK_KINDS = ['in', 'out', 'count'];
// Why something was taken out by hand. The last one needs a note that says more.
export const OUT_REASONS = ['ของเสีย', 'ของหาย', 'ใช้ในครัว', 'อื่นๆ'];
export const STOCK_GROUPS = ['ของสด', 'เครื่องดื่ม', 'เครื่องปรุง', 'ของแห้ง', 'อื่นๆ'];
export const MAX_STOCK = 9_999_999;

// Amounts have at most three decimals: 0.125 of a kilo.
export const round3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;

// The amount somebody typed ("1,250.5"), or NaN when it is not one.
export function parseAmount(text) {
  const plain = String(text ?? '').replace(/[,\s]/g, '');
  const n = /^(\d+\.?\d{0,3}|\.\d{1,3})$/.test(plain) ? Number(plain) : NaN;
  return n <= MAX_STOCK ? n : NaN;
}

const number = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
export const inUnits = (item, qty) => `${number(qty)} ${item.unit}`;

// "3 ลัง 5 ขวด", or "41 ขวด" for what has no bigger unit.
export function inPacks(item, qty) {
  const size = item.pack_size;
  if (!size || Math.abs(qty) < size) return inUnits(item, qty);
  const packs = Math.floor(round3(Math.abs(qty) / size));
  const rest = round3(Math.abs(qty) - packs * size);
  return `${qty < 0 ? '-' : ''}${number(packs)} ${item.pack_name}${rest ? ` ${inUnits(item, rest)}` : ''}`;
}

// Why the unit of something cannot be changed any more.
export const unitLocked = (item) => `เปลี่ยนหน่วย "${item.unit}" ไม่ได้ เพราะยอดและประวัตินับเป็นหน่วยนี้แล้ว ถ้าจะนับเป็นหน่วยอื่น ให้เพิ่มเป็นรายการใหม่`;

// What another pack does to the amount there is: only how it is said.
export function repacked(before, after) {
  const [amount, was, is] = [inUnits(before, before.qty), inPacks(before, before.qty), inPacks(after, before.qty)];
  return was === is ? `มีอยู่ ${amount} เท่าเดิม` : `${amount}: จาก ${was} เป็น ${is}`;
}

// An edit in the history (`details`, see changesOf in server/stock.js) as lines
// to read: "จุดเตือน: จาก 12 ขวด เป็น 24 ขวด".
export function editLines({ details, unit }) {
  const [oldUnit, newUnit] = details.unit ?? [unit, unit];
  const pack = (p, u) => (p.pack_size ? `1 ${p.pack_name} = ${inUnits({ unit: u }, p.pack_size)}` : 'ไม่มี');
  const uses = (list, u) => list.map((d) => `${d.name}${d.choice ? ` (${d.choice})` : ''} ${inUnits({ unit: u }, d.qty)}`).join(', ') || 'ไม่มี';
  const said = {
    unit: ['หน่วยนับ', (text) => text],
    pack: ['หน่วยใหญ่', pack],
    low_at: ['จุดเตือน', (n, u) => inUnits({ unit: u }, n)],
    stops_sale: ['เมื่อของหมด', (on) => (on ? 'ปิดขายเมนู' : 'แค่เตือน')],
    uses: ['เมนูที่ใช้', uses],
  };
  return Object.entries(said).filter(([key]) => details[key])
    .map(([key, [label, say]]) => `${label}: จาก ${say(details[key][0], oldUnit)} เป็น ${say(details[key][1], newUnit)}`);
}

export const isLow = (item) => item.qty <= 0 || item.qty <= item.low_at;

const isBlank = (text) => !String(text ?? '').trim();
const AMOUNT = 'ใส่ตัวเลข 0 ขึ้นไป ทศนิยมไม่เกิน 3 ตำแหน่ง';
const MORE = 'ใส่จำนวนที่มากกว่า 0 ทศนิยมไม่เกิน 3 ตำแหน่ง';
export const useKey = (use) => JSON.stringify([Number(use.menu_item_id), use.option_choice_id || [use.option_group || '', use.option_choice || '']]);

// What is wrong with a thing in stock, as { field: message }.
export function stockItemErrors(item) {
  const errors = {};
  if (isBlank(item.name)) errors.name = 'ใส่ชื่อ';
  if (isBlank(item.unit)) errors.unit = 'ใส่หน่วยที่ใช้นับ เช่น ขวด ตัว กรัม';
  if (!isBlank(item.pack_name) || !isBlank(item.pack_size)) {
    if (isBlank(item.pack_name)) errors.pack_name = 'ใส่ชื่อหน่วยใหญ่ เช่น ลัง';
    if (!(parseAmount(item.pack_size) > 1)) errors.pack_size = 'ใส่จำนวนที่มากกว่า 1';
  }
  if (!isBlank(item.low_at) && Number.isNaN(parseAmount(item.low_at))) errors.low_at = AMOUNT;
  const seen = new Set();
  item.uses.forEach((use, i) => {
    if (!Number(use.menu_item_id)) errors[`uses.${i}.menu_item_id`] = 'เลือกเมนู หรือลบแถวนี้';
    else if (seen.has(useKey(use))) errors[`uses.${i}.menu_item_id`] = 'เมนูและตัวเลือกนี้ใส่ไว้แล้ว';
    seen.add(useKey(use));
    if (!(parseAmount(use.qty) > 0)) errors[`uses.${i}.qty`] = MORE;
  });
  return errors;
}

// What is wrong with a change of `qty` units by hand, as a message or ''.
export function changeError(item, kind, qty) {
  const n = parseAmount(qty);
  if (kind === 'count') return Number.isNaN(n) ? AMOUNT : '';
  if (!(n > 0)) return MORE;
  if (kind === 'out' && n > item.qty) return `มีอยู่แค่ ${inPacks(item, Math.max(0, item.qty))} ถ้าของจริงไม่ตรง ให้เลือก "นับใหม่"`;
  return item.qty + n > MAX_STOCK ? 'จำนวนมากเกินไป' : '';
}

// What is missing to say why, as { field: message }.
export function reasonErrors(kind, reason, note) {
  if (kind !== 'out') return {};
  if (!OUT_REASONS.includes(reason)) return { reason: 'เลือกเหตุผลที่ตัดออก' };
  return reason === OUT_REASONS.at(-1) && isBlank(note) ? { note: 'ใส่หมายเหตุว่าตัดออกเพราะอะไร' } : {};
}

// What was typed in packs and units together, in units; '' when both are empty
// and NaN when one of them is not an amount.
export function totalOf(item, { packs = '', units = '' }) {
  if (isBlank(packs) && isBlank(units)) return '';
  const [p, u] = [packs, units].map((text) => (isBlank(text) ? 0 : parseAmount(text)));
  return round3(p * (parseAmount(item.pack_size) || 0) + u);
}
