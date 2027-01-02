import { round2 } from '../shared/money.js';

// Validates a cart line against the menu item definition and computes the price
// on the server, so the client can never set its own prices.
// line: { menuItemId, qty, choices: { [groupIndex]: [choiceIndex, ...] }, note }
export function priceLine(item, line) {
  const qty = Number(line.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw httpError(400, `จำนวนไม่ถูกต้อง: ${item.name}`);
  if (!item.available) throw httpError(409, `${item.name} หมดชั่วคราว`);

  const groups = Array.isArray(item.options) ? item.options : [];
  const picked = line.choices ?? {};
  const options = [];
  let unit = item.price;

  groups.forEach((g, gi) => {
    const raw = picked[gi] ?? picked[String(gi)] ?? [];
    const sel = [...new Set((Array.isArray(raw) ? raw : [raw]).map(Number))];
    if (g.required && sel.length === 0) throw httpError(400, `กรุณาเลือก "${g.name}" ของ ${item.name}`);
    const max = Number(g.max) || 1;
    if (sel.length > max) throw httpError(400, `"${g.name}" เลือกได้ไม่เกิน ${max} อย่าง`);
    for (const ci of sel) {
      const c = g.choices?.[ci];
      if (!c) throw httpError(400, `ตัวเลือกไม่ถูกต้อง: ${g.name}`);
      unit += Number(c.price) || 0;
      options.push({ group: g.name, choice: c.name, choice_id: c.id, price: Number(c.price) || 0 });
    }
  });

  const note = String(line.note ?? '').slice(0, 200);
  return { menu_item_id: item.id, name: item.name, unit_price: round2(unit), qty, options, note, line_total: round2(unit * qty) };
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export const ORDER_STATUSES = ['new', 'preparing', 'ready', 'served', 'cancelled'];
