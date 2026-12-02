const PIN_KEY = 'staff-pin';

export const getPin = () => localStorage.getItem(PIN_KEY) || '';
export const setPin = (pin) => (pin ? localStorage.setItem(PIN_KEY, pin) : localStorage.removeItem(PIN_KEY));

export async function api(path, { method = 'GET', body, staff = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (staff) headers['x-admin-pin'] = getPin();
  const res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const baht = (n) => `฿${Number(n || 0).toLocaleString('th-TH')}`;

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

// Short double beep for new orders / calls. Browsers allow sound only after
// the user has interacted with the page once.
export function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* audio not allowed yet */ }
}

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
