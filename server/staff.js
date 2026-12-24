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
// Who signs in with an email address and a password. The others have a PIN.
export const WITH_PASSWORD = ['owner', 'manager'];
// The PIN that everybody shared before people had accounts. It still does what it
// did, but it cannot make accounts: those stay when the PIN is closed.
const SHARED_PIN = PERMISSIONS.filter((p) => !['staff', 'managers'].includes(p));

// Signed out after this long without using it. On a device of the shop that is
// a working day; an owner's own phone stays signed in.
const HOURS = { device: 12, own: 30 * 24 };
export const hoursOf = (deviceId) => (deviceId ? HOURS.device : HOURS.own);

// What somebody may do who only looks: the owner of a shop that is suspended (what
// it sold, and its bills), and a platform admin in the shop of somebody else.
// Nothing can be changed then, whatever these rights open otherwise.
const LOOKING = { suspended: ['bills', 'sales'], platform: PERMISSIONS.filter((p) => !['void', 'managers'].includes(p)) };

function rightsOf({ role, status, viewing }) {
  if (!role) return viewing ? { can: LOOKING.platform, readOnly: true } : { can: [], readOnly: true };
  if (status === 'suspended') return { can: role === 'owner' ? LOOKING.suspended : [], readOnly: true };
  return { can: role === 'shared' ? SHARED_PIN : ROLES[role], readOnly: false };
}
const staffOf = (s) => ({
  shopId: s.shop_id, slug: s.slug, suspended: s.status === 'suspended', homeSlug: s.home_slug,
  userId: s.user_id, name: s.name ?? 'PIN ร้าน', email: s.email ?? null, role: s.role ?? null,
  platform: Boolean(s.is_platform_admin), viewing: Boolean(s.viewing && !s.role), ...rightsOf(s),
});

// The shop that the page is about, from its address (/s/<slug>/admin). Pages without
// one are about the shop somebody signed in to. It is only a wish: what counts is
// what this person is in that shop, which is looked up with every request, so a
// change counts right away.
export const askedShop = (req) => req.get('x-shop') || null;

async function sessionOf(secret, slug) {
  const { rows: [s] } = await query(
    `SELECT s.user_id, s.device_id, u.name, u.email, u.is_platform_admin, home.slug AS home_slug,
       shop.id AS shop_id, shop.slug, shop.status, CASE WHEN s.user_id IS NULL AND shop.id = home.id THEN 'shared' ELSE m.role END AS role,
       COALESCE(u.is_platform_admin AND s.viewing_shop_id = shop.id AND s.viewing_until > now(), FALSE) AS viewing,
       EXTRACT(EPOCH FROM s.expires_at - now())::float / 3600 AS hours_left
     FROM sessions s JOIN shops home ON home.id = s.shop_id
       LEFT JOIN shops shop ON shop.slug = COALESCE($2, home.slug)
       LEFT JOIN shop_members m ON m.shop_id = shop.id AND m.user_id = s.user_id AND (shop.id = home.id OR m.role = ANY($3::text[]))
       LEFT JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now() AND (s.user_id IS NOT NULL OR home.shared_pin_closed_at IS NULL)`,
    // A PIN is for one shop. An account with a password is for all of somebody's shops.
    [hashOf(secret), slug, WITH_PASSWORD],
  );
  if (!s) return null;
  // Not with every request: a kitchen screen asks every three seconds.
  const hours = hoursOf(s.device_id);
  if (s.hours_left < hours * 0.95) {
    await query(`UPDATE sessions SET expires_at = now() + $2 * INTERVAL '1 hour' WHERE id = $1`, [hashOf(secret), hours]);
  }
  return staffOf(s);
}

// Whether this is the shared PIN, and it still opens the first shop.
export async function isSharedPin(pin) {
  if (!pin || !sameSecret(pin, process.env.ADMIN_PIN || '1234')) return false;
  return (await query('SELECT 1 FROM shops WHERE id = $1 AND shared_pin_closed_at IS NULL', [FIRST_SHOP])).rows.length > 0;
}

// Who sends this request and what they may do in the shop it is about: { shopId,
// userId, role, can, readOnly, ... }. `can` is empty when they are signed in but
// have no business there.
export async function whoIs(req) {
  const secret = cookieOf(req, SESSION);
  const signedIn = secret && await sessionOf(secret, askedShop(req));
  if (signedIn) return signedIn;
  // Pages that were opened before there were accounts send the PIN every time.
  if (askedShop(req) || !(await isSharedPin(req.get('x-admin-pin')))) return null;
  const { rows: [shop] } = await query('SELECT id AS shop_id, slug, slug AS home_slug, status FROM shops WHERE id = $1', [FIRST_SHOP]);
  return staffOf({ ...shop, user_id: null, role: 'shared' });
}

const NO_RIGHT = 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้';
const SUSPENDED = 'ร้านนี้ถูกระงับการใช้งานชั่วคราว';
export const refuse = () => { throw httpError(403, NO_RIGHT); };

// Lets only staff through who may do this. They are then in req.staff.
export function allow(permission) {
  if (!PERMISSIONS.includes(permission)) throw new Error(`Not a permission: ${permission}`);
  return async (req, _res, next) => {
    req.staff = await whoIs(req);
    if (!req.staff) throw httpError(401, req.get('x-admin-pin') ? 'PIN ไม่ถูกต้อง' : 'กรุณาเข้าสู่ระบบ');
    const { can, suspended, readOnly } = req.staff;
    if (!can.includes(permission)) throw suspended ? httpError(403, SUSPENDED) : httpError(403, NO_RIGHT);
    if (readOnly && !LOOKS.includes(req.method)) throw httpError(403, suspended ? SUSPENDED : 'กำลังดูร้านนี้แบบอ่านอย่างเดียว แก้ไขไม่ได้');
    next();
  };
}
const LOOKS = ['GET', 'HEAD'];

// Lets only platform admins through, whatever shop their page is about.
export async function allowPlatform(req, _res, next) {
  req.staff = await whoIs(req);
  if (!req.staff) throw httpError(401, 'กรุณาเข้าสู่ระบบ');
  if (!req.staff.platform) refuse();
  next();
}
