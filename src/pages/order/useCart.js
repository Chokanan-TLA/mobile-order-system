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

  const lines = saved.map((line) => {
    const item = items.find((i) => i.id === line.menuItemId);
    const problem = problemWith(line, item);
    return {
      ...line,
      problem,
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
    // The names tell later which dish this was, and whether its options changed.
    add: (item, line) => setSaved((c) => [...c, {
      ...line, menuItemId: item.id, name: item.name, picked: describe(item, line.choices), key: crypto.randomUUID?.() ?? String(Math.random()),
    }]),
    setQty: (lineKey, qty) => setSaved((c) => (qty <= 0 ? c.filter((l) => l.key !== lineKey) : c.map((l) => (l.key === lineKey ? { ...l, qty } : l)))),
    clear: () => setSaved([]),
  };
}
