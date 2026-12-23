import { expect } from '@playwright/test';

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

export const pageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
