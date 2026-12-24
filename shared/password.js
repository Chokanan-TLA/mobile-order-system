export const MIN_PASSWORD = 10;

// What is wrong with a new password, or ''.
export function passwordError(password) {
  const text = String(password ?? '');
  if (text.length < MIN_PASSWORD) return `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD} ตัวอักษร`;
  if (text.length > 200) return 'รหัสผ่านยาวเกินไป';
  if (/^\d+$/.test(text)) return 'รหัสผ่านต้องไม่ใช่ตัวเลขล้วน';
  if (new Set(text).size < 4) return 'รหัสผ่านนี้เดาง่ายเกินไป';
  return '';
}

export const emailError = (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? '').trim()) ? '' : 'อีเมลไม่ถูกต้อง');
