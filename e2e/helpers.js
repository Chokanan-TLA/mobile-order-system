import { test as base, expect } from '@playwright/test';
import { startSite } from './server.js';

export { expect };

// Every worker process runs the site on its own port and database, so test
// files can run at the same time without seeing each other's orders.
export const test = base.extend({
  site: [async ({}, use) => { // eslint-disable-line no-empty-pattern
    const site = await startSite();
    await use(site.url);
    site.close();
  }, { scope: 'worker' }],
  baseURL: ({ site }, use) => use(site),
});

const headers = { 'x-admin-pin': '1234' };

// Calls the API as staff, to prepare data for a test.
export async function api(request, method, path, data) {
  const res = await request.fetch(`/api${path}`, { method, headers, data });
  expect(res.ok(), `${method} ${path} -> ${res.status()}`).toBe(true);
  return res.json();
}

export async function newTable(request, name) {
  return api(request, 'POST', '/admin/tables', { name });
}

// Orders `qty` of a menu item, taking the first choice of every required group.
export async function order(request, table, itemName, qty = 1, extra = {}) {
  const { items } = await api(request, 'GET', '/menu');
  const item = items.find((i) => i.name === itemName);
  const choices = Object.fromEntries(item.options.map((g, i) => [i, g.required ? [0] : []]));
  return api(request, 'POST', '/orders', { tableToken: table.token, items: [{ menuItemId: item.id, qty, choices, ...extra }] });
}

// Opens a page of the back office, already signed in.
export async function openAdmin(page, path = '/admin') {
  await page.addInitScript(() => localStorage.setItem('staff-pin', '1234'));
  await page.goto(path);
}

// Goes to one of the back office's tabs.
export const openTab = (page, name) => page.locator('.admin-nav').getByRole('button', { name }).click();

// How far the page can be scrolled sideways; 0 = everything fits.
export const pageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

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
