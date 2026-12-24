// Who is signed in on this browser. The session itself is in a cookie that this
// program cannot read; the server says who it is and what they may do.
import { api } from './api.js';

// Browsers that signed in before there were accounts still remember the shop's
// PIN here. It is handed in once for a session, and forgotten.
const OLD_PIN = 'staff-pin';
async function handInOldPin() {
  const pin = localStorage.getItem(OLD_PIN);
  if (!pin) return;
  try {
    await api('/staff/shared-pin', { method: 'POST', body: { pin } });
  } catch (e) {
    if (!e.status || e.status >= 500) throw e; // the server did not answer: try again later
  }
  localStorage.removeItem(OLD_PIN);
}

let known = null; // so that going from one staff page to another does not wait
export const knownSession = () => known;
export const forgetSession = () => { known = null; };

let asking = null;
export function loadSession() {
  asking ??= handInOldPin().then(() => api('/staff/session'))
    .then((info) => { known = info; return info; })
    .finally(() => { asking = null; });
  return asking;
}

export async function signOut() {
  await api('/staff/sign-out', { method: 'POST' });
  forgetSession();
}

export const ROLE_LABEL = {
  owner: 'เจ้าของร้าน', manager: 'ผู้จัดการ', cashier: 'แคชเชียร์', kitchen: 'ครัว', shared: 'ใช้ PIN ร้านร่วมกัน',
};
