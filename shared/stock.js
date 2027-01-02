// What can happen to the stock of a dish by hand, and how the number that is
// typed in counts. Orders take from it by themselves (server/stock.js).
export const STOCK_KINDS = ['in', 'out', 'count'];
export const MAX_STOCK = 99_999;

// A whole number from `min` up ("1,200"), or NaN.
export function parseCount(text, min = 0) {
  const plain = String(text ?? '').replace(/[,\s]/g, '');
  const n = /^\d{1,6}$/.test(plain) ? Number(plain) : NaN;
  return n >= min && n <= MAX_STOCK ? n : NaN;
}

export const isLow = ({ stock, low_at: lowAt }) => stock !== null && stock <= lowAt;

// What is wrong with a change, as { field: message }.
export function stockErrors({ kind, qty, stock }) {
  const n = parseCount(qty, kind === 'count' ? 0 : 1);
  if (Number.isNaN(n)) return { qty: kind === 'count' ? 'ใส่จำนวนที่นับได้ เป็นจำนวนเต็ม 0 ขึ้นไป' : 'ใส่จำนวนเป็นจำนวนเต็ม 1 ขึ้นไป' };
  if (kind === 'out' && n > stock) return { qty: `มีอยู่แค่ ${stock} ตัดออกมากกว่านี้ไม่ได้` };
  if (kind === 'in' && stock + n > MAX_STOCK) return { qty: `รวมแล้วต้องไม่เกิน ${MAX_STOCK.toLocaleString('en-US')}` };
  return {};
}
