import { useEffect, useState } from 'react';
import { sumMoney } from '../../../shared/money.js';

// `choices` is { index of the option group: [indexes of its chosen choices] }.
export const unitPrice = (item, choices) =>
  sumMoney([item.price, ...item.options.flatMap((g, gi) => (choices[gi] || []).map((ci) => g.choices[ci]?.price || 0))]);

const describe = (item, choices) =>
  item.options.flatMap((g, gi) => (choices[gi] || []).map((ci) => g.choices[ci]?.name)).filter(Boolean);

// Why a line in the cart can no longer be ordered, or '' when it still can.
// The menu may have changed since the customer put it there.
function problemWith(line, item) {
  if (!item) return 'ไม่มีเมนูนี้แล้ว';
  if (!item.available) return 'หมดแล้ว';
  const out = item.options.flatMap((g, gi) => (line.choices[gi] || []).map((ci) => g.choices[ci])).find((c) => c?.out);
  if (out) return `${out.name} หมดแล้ว กรุณาลบแล้วเลือกใหม่`;
  const changed = line.picked && line.picked.join() !== describe(item, line.choices).join();
  const incomplete = item.options.some((g, gi) => g.required && !line.choices[gi]?.length);
  return changed || incomplete ? 'ตัวเลือกของเมนูนี้เปลี่ยนไป กรุณาลบแล้วเลือกใหม่' : '';
}

const load = (key) => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };

// The cart of a table, kept on this phone until it is ordered. `items` is what
// is on the menu right now.
export function useCart(token, items = []) {
  const key = `cart:${token}`;
  const [saved, setSaved] = useState(() => load(key));
  useEffect(() => localStorage.setItem(key, JSON.stringify(saved)), [saved, key]);

  // How many of a dish are in the cart, also when with other options.
  const wanted = (id) => saved.reduce((sum, l) => sum + (l.menuItemId === id ? l.qty : 0), 0);
  const lines = saved.map((line) => {
    const item = items.find((i) => i.id === line.menuItemId);
    const problem = problemWith(line, item);
    const tooMany = !problem && item.left != null && wanted(item.id) > item.left;
    return {
      ...line,
      problem,
      tooMany: tooMany ? `เหลือแค่ ${item.left} กรุณาลดจำนวน` : '',
      max: item?.left != null ? Math.max(1, item.left - wanted(item.id) + line.qty) : 99,
      name: item?.name ?? line.name ?? 'เมนูที่เลิกขายแล้ว',
      picked: line.picked ?? (item ? describe(item, line.choices) : []),
      total: problem ? 0 : unitPrice(item, line.choices) * line.qty,
    };
  });

  return {
    lines,
    count: lines.reduce((sum, l) => sum + l.qty, 0),
    total: sumMoney(lines.map((l) => l.total)),
    blocked: lines.some((l) => l.problem),
    tooMany: lines.some((l) => l.tooMany),
    // How many more of this dish can be added.
    room: (item) => (item.left != null ? Math.max(0, item.left - wanted(item.id)) : 99),
    // The names tell later which dish this was, and whether its options changed.
    add: (item, line) => setSaved((c) => [...c, {
      ...line, menuItemId: item.id, name: item.name, picked: describe(item, line.choices), key: crypto.randomUUID?.() ?? String(Math.random()),
    }]),
    setQty: (lineKey, qty) => setSaved((c) => (qty <= 0 ? c.filter((l) => l.key !== lineKey) : c.map((l) => (l.key === lineKey ? { ...l, qty } : l)))),
    clear: () => setSaved([]),
  };
}
