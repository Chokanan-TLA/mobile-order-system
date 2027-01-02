// A name for the address out of the name of the shop, '' when nothing usable is in
// it: most names are in Thai.
export function slugFrom(name) {
  const slug = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  return slugError(slug) || !/[a-z]{2}/.test(slug) ? '' : slug;
}

// The name of a shop in addresses: /s/<slug>/admin. Both sides check it with this.
export function slugError(slug) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'ใช้ได้เฉพาะ a-z ตัวเล็ก ตัวเลข และขีดกลาง (-) ระหว่างคำ';
  if (slug.length < 3 || slug.length > 40) return 'ต้องยาว 3 ถึง 40 ตัวอักษร';
  return '';
}
