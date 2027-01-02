// The shop in the address of a staff page (/s/<shop>/admin), or '' on other pages.
export const shopInAddress = () => /^\/s\/([^/]+)/.exec(window.location.pathname)?.[1] ?? '';

async function send(path, { method = 'GET', body } = {}) {
  // Two windows can be open on two shops, so every request says which one it is
  // about. The server looks up what this person may do there.
  const shop = shopInAddress();
  const headers = shop ? { 'x-shop': shop } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง');
  }
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
}

export const api = async (path, options) => (await send(path, options)).json().catch(() => ({}));

// For what is asked for every few seconds: { data, version }, or null when the
// answer is still the one the page already has. The browser remembers the last
// answer, so the server then only says 304 (not changed).
export async function apiIfNew(path, version, options) {
  const res = await send(path, options);
  const next = res.headers.get('etag');
  return next && next === version ? null : { data: await res.json(), version: next };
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

// The number that people see, which every shop counts for itself. A server of
// the version before (after going back to it) sends only the id.
export const orderNumber = (order) => `#${order.order_no ?? order.id}`;
export const billNumber = (bill) => `#${String(bill.bill_no ?? bill.id).padStart(5, '0')}`;

export const METHOD_LABEL = { cash: 'เงินสด', promptpay: 'พร้อมเพย์ / โอน' };
export const METHOD_ICON = { cash: 'cash', promptpay: 'phone' };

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
