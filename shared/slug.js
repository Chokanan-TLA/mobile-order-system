// The name of a shop in addresses: /s/<slug>/admin. Both sides check it with this.
export function slugError(slug) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'ใช้ได้เฉพาะ a-z ตัวเล็ก ตัวเลข และขีดกลาง (-) ระหว่างคำ';
  if (slug.length < 3 || slug.length > 40) return 'ต้องยาว 3 ถึง 40 ตัวอักษร';
  return '';
}
