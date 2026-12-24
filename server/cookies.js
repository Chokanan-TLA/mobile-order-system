// The two cookies of staff. Programs in the page cannot read them (HttpOnly), and
// other sites cannot use them to change anything (SameSite=Lax).
export const SESSION = 'mo_session'; // who is signed in
export const DEVICE = 'mo_device'; // that this device belongs to a shop

const OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/api',
  // Only not on a developer's own computer, which has no https.
  secure: Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production',
};
const ONE_YEAR = 365 * 24 * 3600 * 1000; // the server decides when it ends, see hoursOf in staff.js

export function cookieOf(req, name) {
  const found = (req.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return found?.slice(name.length + 1) || null;
}
export const setCookie = (res, name, secret) => res.cookie(name, secret, { ...OPTIONS, maxAge: ONE_YEAR });
export const dropCookie = (res, name) => res.clearCookie(name, OPTIONS);
