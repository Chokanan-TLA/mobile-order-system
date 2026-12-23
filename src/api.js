const PIN_KEY = 'staff-pin';

export const getPin = () => localStorage.getItem(PIN_KEY) || '';
export const setPin = (pin) => (pin ? localStorage.setItem(PIN_KEY, pin) : localStorage.removeItem(PIN_KEY));

export async function api(path, { method = 'GET', body, staff = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (staff) headers['x-admin-pin'] = getPin();
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// "฿1,250", or with satang "฿1,250.50".
export function baht(n) {
  const value = Number(n || 0);
  return `฿${value.toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export const STATUS_LABEL = {
  new: 'รับออเดอร์แล้ว',
  preparing: 'กำลังทำ',
  ready: 'พร้อมเสิร์ฟ',
  served: 'เสิร์ฟแล้ว',
  cancelled: 'ยกเลิก',
};

export function timeAgo(iso, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} วิ`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} นาที`;
  return `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
}

export const clock = (iso) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

export const dateTime = (iso) =>
  new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });

// The date in Thailand, `daysAgo` days back, as 'YYYY-MM-DD'.
export const thaiDay = (daysAgo = 0) =>
  new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

export const billNumber = (id) => `#${String(id).padStart(5, '0')}`;

export const METHOD_LABEL = { cash: 'เงินสด', promptpay: 'พร้อมเพย์ / โอน' };

// Opens the print dialog after the click has painted, so the button does not
// look frozen while the browser's print window is open.
export function printLater(bodyClass) {
  if (bodyClass) document.body.classList.add(bodyClass);
  const done = () => {
    if (bodyClass) document.body.classList.remove(bodyClass);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
