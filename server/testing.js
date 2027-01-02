// Helpers for the API tests: runs the real app on an in-memory database.
import { after, before } from 'node:test';
import app from './app.js';
import { query } from './db.js';
import { person } from './testAccounts.js';

process.env.PGLITE_DIR = 'memory'; // read when the first query runs

let server;
let owner; // makes the requests below
before(async () => {
  // Ids far away from the numbers that people see, so a test notices when one
  // is used for the other.
  await query(`SELECT setval('orders_id_seq', 5000), setval('bills_id_seq', 7000)`);
  owner = await person();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
after(() => server.close());

export const staffHeaders = () => owner.headers;

export const base = () => `http://localhost:${server.address().port}/api`;

async function request(method, path, body) {
  const res = await fetch(base() + path, {
    method,
    headers: owner.headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

export const get = async (path) => (await request('GET', path)).body;
export const post = (path, body = {}) => request('POST', path, body);
export const put = (path, body = {}) => request('PUT', path, body);
export const patch = (path, body = {}) => request('PATCH', path, body);
export const del = (path) => request('DELETE', path);
export const sql = async (text, params) => (await query(text, params)).rows;

export const newTable = async (name) => (await post('/admin/tables', { name })).body;
export const tableRow = async (id) => (await get('/admin/tables')).find((t) => t.id === id);

// Orders `qty` of a menu item, taking the first choice of every required group.
export async function order(table, itemName, qty = 1) {
  const item = (await get('/admin/menu')).items.find((i) => i.name === itemName);
  const choices = Object.fromEntries(item.options.map((g, i) => [i, g.required ? [0] : []]));
  const { status, body } = await post('/orders', { tableToken: table.token, items: [{ menuItemId: item.id, qty, choices }] });
  if (status !== 201) throw new Error(`order failed: ${status} ${body.error}`);
  return body;
}

export const setStatus = (order, status) => patch(`/orders/${order.id}/status`, { status });

// The sales report for the month (Bangkok time) that `date` is in.
export function monthReport(date = new Date()) {
  const local = new Date(date.getTime() + 7 * 3600e3);
  return get(`/admin/reports/sales?group=day&year=${local.getUTCFullYear()}&month=${local.getUTCMonth() + 1}`);
}
