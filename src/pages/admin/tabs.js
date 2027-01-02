// The tabs of the back office and the pages under them: address, the name in
// the switch at the top of the page, and the right somebody needs to see it
// (the server says who has which, see server/staff.js).
export const TABS = [
  { name: 'menu', label: 'เมนู', pages: [['menu', '', 'available']] },
  { name: 'categories', label: 'หมวดหมู่', pages: [['categories', '', 'menu']] },
  { name: 'stock', label: 'สต็อก', pages: [['stock', '', 'stock']] },
  { name: 'tables', label: 'โต๊ะ', pages: [['tables', 'สถานะโต๊ะ', 'bills'], ['tables/qr', 'จัดการ QR', 'menu']] },
  { name: 'sales', label: 'ยอดขาย', pages: [['sales', 'สรุปยอดขาย', 'sales'], ['sales/bills', 'ประวัติบิล', 'bills']] },
  { name: 'staff', label: 'พนักงาน', pages: [['staff', '', 'staff']] },
  { name: 'settings', label: 'ตั้งค่า', pages: [['settings', '', 'settings']] },
];

// The same with only what these rights open, in the shop at `base`.
export const tabsFor = (can, base) => TABS
  .map((tab) => ({ ...tab, pages: tab.pages.filter(([, , right]) => can.includes(right)).map(([path, label]) => [`${base}/admin/${path}`, label]) }))
  .filter((tab) => tab.pages.length);
