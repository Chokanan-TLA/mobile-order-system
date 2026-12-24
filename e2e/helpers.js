import { test as base, expect } from '@playwright/test';
import { startSite } from './server.js';

export { expect };

// Every worker process runs the site on its own port and database, so test
// files can run at the same time without seeing each other's orders.
export const test = base.extend({
  site: [async ({}, use) => { // eslint-disable-line no-empty-pattern
    site = await startSite();
    owner = await site.person();
    await use(site);
    site.close();
  }, { scope: 'worker', auto: true }],
  baseURL: ({ site: { url } }, use) => use(url),
});

let site; // of this worker: { url, query(), person(), device(), session(), close() }
let owner; // makes the requests of api()

// Calls the API as staff, to prepare data for a test.
export async function api(request, method, path, data) {
  const res = await request.fetch(`/api${path}`, { method, headers: { cookie: owner.cookie }, data });
  expect(res.ok(), `${method} ${path} -> ${res.status()}`).toBe(true);
  return res.json();
}

export async function newTable(request, name) {
  return api(request, 'POST', '/admin/tables', { name });
}

// Orders `qty` of a menu item, taking the first choice of every required group.
export async function order(request, table, itemName, qty = 1, extra = {}) {
  const { items } = await api(request, 'GET', '/admin/menu');
  const item = items.find((i) => i.name === itemName);
  const choices = Object.fromEntries(item.options.map((g, i) => [i, g.required ? [0] : []]));
  return api(request, 'POST', '/orders', { tableToken: table.token, items: [{ menuItemId: item.id, qty, choices, ...extra }] });
}

export const setStatus = (request, { id }, status) => api(request, 'PATCH', `/orders/${id}/status`, { status });

// A customer calls the staff ('waiter') or asks for the bill ('bill').
export const callStaff = (request, table, type) => api(request, 'POST', `/tables/${table.token}/requests`, { type });

// Takes the payment of a table and returns the saved bill.
export const pay = (request, table, data = { method: 'cash' }) => api(request, 'POST', `/admin/tables/${table.id}/checkout`, data);

// For tests that count things: no calls, no unpaid orders and nothing left in
// the kitchen from the tests before.
export async function emptyRestaurant(request) {
  for (const t of await api(request, 'GET', '/admin/tables')) await api(request, 'POST', `/admin/tables/${t.id}/clear`);
  for (const o of await api(request, 'GET', '/kitchen/orders')) await setStatus(request, o, 'served');
}

// Gives a browser the cookie of a session or a device (testAccounts.js).
export async function useCookie(page, cookie) {
  const [name, value] = cookie.split('=');
  await page.context().addCookies([{ name, value, domain: 'localhost', path: '/api', httpOnly: true, sameSite: 'Lax' }]);
}

// Opens a staff page, already signed in. Everybody gets a session of their own,
// so signing out in one test does not matter to the next.
export async function openAdmin(page, path = '/admin', role = 'owner') {
  await useCookie(page, role === 'owner' ? await site.session({ userId: owner.id }) : (await site.person({ role })).cookie);
  await page.goto(path);
}

// Goes to one of the back office's tabs.
export const openTab = (page, name) => page.locator('.admin-nav').getByRole('link', { name }).click();

// The staff pages ask for news every few seconds, and right away when somebody
// comes back to them.
export const refresh = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

// Notes what is printed instead of opening the print window: the class of the
// page says which part goes on paper.
export const catchPrints = (page) => page.addInitScript(() => {
  window.prints = [];
  window.print = () => { window.prints.push(document.body.className); };
});

// How far the page, or a window over it, can be scrolled sideways; 0 = everything fits.
export const pageOverflow = (page) => page.evaluate(() =>
  Math.max(...[document.documentElement, ...document.querySelectorAll('.modal-body')].map((el) => el.scrollWidth - el.clientWidth)));

// Everything on the page a finger can press that is less than 44px high.
export const smallTargets = (page) => page.evaluate(() => {
  const fields = 'button, a, select, textarea, input:not([type=file])';
  return [...document.querySelectorAll(fields)]
    // The whole label reacts to a tap, not only the little box in it.
    .map((el) => (el.matches('[type=checkbox], [type=radio]') ? el.closest('label') : el))
    .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
    .map((el) => [el.getAttribute('aria-label') || el.textContent.trim() || el.placeholder, el.getBoundingClientRect().height])
    .filter(([, height]) => height < 43.9)
    .map(([name, height]) => `${name}: ${Math.round(height)}px`);
});

// What is not as the standard at the top of styles.css asks: text in another
// size than the six, a field an iPhone would zoom in on, and more than one main
// button on the page or in the window on top.
export const offStandard = (page) => page.evaluate(() => {
  const shown = (selector, inside = document) => [...inside.querySelectorAll(selector)]
    .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const size = (el) => parseFloat(getComputedStyle(el).fontSize);
  const texts = shown('body *').filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim()));
  const fields = shown('select, input:not([type=checkbox], [type=radio], [type=file])');
  const main = shown('.btn.primary', shown('[role=dialog]').at(-1));
  return [
    ...texts.filter((el) => ![12, 14, 16, 18, 22, 28].includes(size(el))).map((el) => `${size(el)}px: ${el.textContent}`),
    ...fields.filter((el) => size(el) < 16).map((el) => `field of ${size(el)}px: ${el.placeholder || el.ariaLabel}`),
    ...(main.length > 1 ? [`main buttons: ${main.map((el) => el.textContent).join(', ')}`] : []),
  ];
});

// A picture file of this size, in the shop's orange, for an <input type="file">.
export async function picture(page, name, width, height) {
  const data = await page.evaluate(([w, h]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(0, 0, w, h);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}
