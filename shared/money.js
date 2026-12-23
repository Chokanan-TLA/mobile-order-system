// Amounts of money in baht, with at most two decimals (satang).

// Adding decimals leaves tiny errors: 0.1 + 0.2 = 0.30000000000000004.
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// What several amounts come to.
export const sumMoney = (amounts) => round2(amounts.reduce((sum, amount) => sum + amount, 0));

// The amount somebody typed ("1,250.50"), or NaN when it is not an amount.
export function parseMoney(text) {
  const plain = String(text ?? '').replace(/[,\s]/g, '');
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(plain) ? Number(plain) : NaN;
}
