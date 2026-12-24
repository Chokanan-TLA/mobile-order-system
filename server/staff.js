// Who is signed in to the kitchen screen and the back office. For now everybody
// shares one PIN, and it opens the first shop only.
import { httpError } from './pricing.js';
import { FIRST_SHOP } from './schema.js';

export const staff = {
  // The shop this request works in, or null. It never comes from the address or
  // the body of the request: those are written by whoever sends it.
  shopOf: (req) => (req.get('x-admin-pin') === (process.env.ADMIN_PIN || '1234') ? FIRST_SHOP : null),
};

export function requireStaff(req, _res, next) {
  req.shopId = staff.shopOf(req);
  if (!req.shopId) throw httpError(401, 'PIN ไม่ถูกต้อง');
  next();
}
