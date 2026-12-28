// Who is signed in on this browser. The session itself is in a cookie that this
// program cannot read; the server says who it is and what they may do.
import { api, shopInAddress } from './api.js';

// Browsers that signed in before there were accounts can still remember the PIN
// that everybody shared. It opens nothing any more, so it does not stay there.
try {
  localStorage.removeItem('staff-pin');
} catch { /* this browser keeps nothing for the page */ }

// What the server said, by the shop in the address: somebody can be an owner in
// one and a stranger in the next. So that going from page to page does not wait.
let known = {};
export const knownSession = () => known[shopInAddress()] ?? null;
export const forgetSession = () => { known = {}; };

const asking = {};
export function loadSession() {
  const shop = shopInAddress();
  asking[shop] ??= api('/staff/session')
    .then((info) => {
      known[shop] = info;
      // Without a shop in the address it is about the one they go on to.
      if (!shop && info.shop) known[info.home] = info;
      return info;
    })
    .finally(() => { delete asking[shop]; });
  return asking[shop];
}

export async function signOut() {
  await api('/staff/sign-out', { method: 'POST' });
  forgetSession();
}

export const ROLE_LABEL = {
  owner: 'เจ้าของร้าน', manager: 'ผู้จัดการ', cashier: 'แคชเชียร์', kitchen: 'ครัว',
};
