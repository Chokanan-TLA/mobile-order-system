// Who is signed in to the kitchen screen and the back office, and what they may do.
import { cookieOf, SESSION } from './cookies.js';
import { query } from './db.js';
import { httpError } from './pricing.js';
import { FIRST_SHOP } from './schema.js';
import { hashOf, sameSecret } from './secrets.js';

// kitchen    the kitchen screen, and acknowledging calls and new orders
// available  switching a dish between on sale and sold out
// bills      taking payments, printing bills again
// void       what makes money disappear: cancelling a bill, or orders that are being made or were paid
// menu       dishes, prices, categories, tables and their QR codes
// sales      looking at and downloading the sales
// settings   the shop's name, logo and PromptPay
// staff      cashiers, kitchen staff and devices
// managers   owners and managers, and closing the shared PIN
const PERMISSIONS = ['kitchen', 'available', 'bills', 'void', 'menu', 'sales', 'settings', 'staff', 'managers'];
export const ROLES = {
  owner: PERMISSIONS,
  manager: ['kitchen', 'available', 'bills', 'void', 'menu', 'sales', 'staff'],
  cashier: ['kitchen', 'available', 'bills'],
  kitchen: ['kitchen'],
};
// The PIN that everybody shared before people had accounts. It still does what it
// did, but it cannot make accounts: those stay when the PIN is closed.
const SHARED_PIN = PERMISSIONS.filter((p) => !['staff', 'managers'].includes(p));

// Signed out after this long without using it. On a device of the shop that is
// a working day; an owner's own phone stays signed in.
const HOURS = { device: 12, own: 30 * 24 };
export const hoursOf = (deviceId) => (deviceId ? HOURS.device : HOURS.own);

// The role is looked up with every request, so a change counts right away.
async function sessionOf(secret) {
  const { rows: [s] } = await query(
    `SELECT s.shop_id, s.user_id, s.device_id, m.role, u.name, u.email, EXTRACT(EPOCH FROM s.expires_at - now())::float / 3600 AS hours_left
     FROM sessions s JOIN shops ON shops.id = s.shop_id
       LEFT JOIN shop_members m ON m.shop_id = s.shop_id AND m.user_id = s.user_id
       LEFT JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now() AND (s.user_id IS NOT NULL OR shops.shared_pin_closed_at IS NULL)`,
    [hashOf(secret)],
  );
  if (!s) return null;
  // Not with every request: a kitchen screen asks every three seconds.
  const hours = hoursOf(s.device_id);
  if (s.hours_left < hours * 0.95) {
    await query(`UPDATE sessions SET expires_at = now() + $2 * INTERVAL '1 hour' WHERE id = $1`, [hashOf(secret), hours]);
  }
  return s.user_id
    ? { shopId: s.shop_id, userId: s.user_id, name: s.name, email: s.email, role: s.role, can: ROLES[s.role] }
    : { shopId: s.shop_id, userId: null, name: 'PIN ร้าน', email: null, role: 'shared', can: SHARED_PIN };
}

// Whether this is the shared PIN, and it still opens the first shop.
export async function isSharedPin(pin) {
  if (!pin || !sameSecret(pin, process.env.ADMIN_PIN || '1234')) return false;
  return (await query('SELECT 1 FROM shops WHERE id = $1 AND shared_pin_closed_at IS NULL', [FIRST_SHOP])).rows.length > 0;
}

// Never from the address or the body of the request: those are written by
// whoever sends it.
export async function whoIs(req) {
  const secret = cookieOf(req, SESSION);
  const signedIn = secret && await sessionOf(secret);
  if (signedIn) return signedIn;
  // Pages that were opened before there were accounts send the PIN every time.
  return await isSharedPin(req.get('x-admin-pin'))
    ? { shopId: FIRST_SHOP, userId: null, name: 'PIN ร้าน', email: null, role: 'shared', can: SHARED_PIN } : null;
}

export const refuse = () => { throw httpError(403, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้'); };

// Lets only staff through who may do this. They are then in req.staff.
export function allow(permission) {
  if (!PERMISSIONS.includes(permission)) throw new Error(`Not a permission: ${permission}`);
  return async (req, _res, next) => {
    req.staff = await whoIs(req);
    if (!req.staff) throw httpError(401, req.get('x-admin-pin') ? 'PIN ไม่ถูกต้อง' : 'กรุณาเข้าสู่ระบบ');
    if (!req.staff.can.includes(permission)) refuse();
    next();
  };
}
