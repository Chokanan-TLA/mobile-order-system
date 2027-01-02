// What a shop has in stock, and what each dish takes from it when it is ordered.
// Something that no dish uses only changes by hand.
// Every function takes `db`, the database as one shop sees it (inShop in db.js).
import { changeError, inPacks, parseAmount, reasonErrors, round3, STOCK_GROUPS, STOCK_KINDS, stockItemErrors, unitLocked } from '../shared/stock.js';
import { httpError } from './pricing.js';

const HISTORY = 100;
const ITEM = `s.id, s.name, s.category, s.unit, s.pack_name, s.pack_size::float8 AS pack_size, s.qty::float8 AS qty, s.low_at::float8 AS low_at, s.stops_sale, s.retired_at`;
const USES = `COALESCE((SELECT json_agg(json_build_object('menu_item_id', u.menu_item_id, 'name', i.name, 'option_choice_id', u.option_choice_id,
    'option_group', COALESCE(now.in_group, u.option_group), 'option_choice', COALESCE(now.name, u.option_choice),
    'choice_gone', u.option_choice_id <> '' AND now.name IS NULL, 'qty', u.qty::float8) ORDER BY u.id)
  FROM stock_uses u JOIN menu_items i ON i.id = u.menu_item_id AND i.shop_id = u.shop_id
  LEFT JOIN LATERAL (
    SELECT g->>'name' AS in_group, c->>'name' AS name FROM jsonb_array_elements(i.options) g, jsonb_array_elements(g->'choices') c
    WHERE c->>'id' = u.option_choice_id LIMIT 1) now ON TRUE
  WHERE u.shop_id = s.shop_id AND u.stock_item_id = s.id), '[]'::json) AS uses`;

async function itemById(db, itemId, lock = '') {
  const { rows } = await db.query(`SELECT ${ITEM} FROM stock_items s WHERE s.shop_id = $1 AND s.id = $2 ${lock}`, [db.shopId, itemId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบรายการนี้ในสต็อก');
  return rows[0];
}

// The stock of these things, held until the transaction ends. Always in the same
// order, so that two orders for the same things never wait for each other.
const hold = async (db, ids) => (await db.query(
  `SELECT ${ITEM} FROM stock_items s WHERE s.shop_id = $1 AND s.id = ANY($2::int[]) ORDER BY s.id FOR UPDATE`, [db.shopId, ids])).rows;

// A line in the history, in the units the thing has right now. They may change
// later, and the line stays what it was.
async function note(db, item, kind, { change = 0, left = item.qty, orderId = null, by = null, text = '', reason = null, details = null }) {
  await db.query(
    `INSERT INTO stock_changes (shop_id, stock_item_id, kind, change, left_after, order_id, by_name, note, unit, pack_name, pack_size, details, reason, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,clock_timestamp())`,
    [db.shopId, item.id, kind, change, left, orderId, by, text, item.unit, item.pack_name, item.pack_size, details && JSON.stringify(details), reason]);
}

// Saves a new amount together with the line in the history that explains it.
async function setQty(db, item, left, kind, more) {
  await db.query('UPDATE stock_items SET qty = $3 WHERE shop_id = $1 AND id = $2', [db.shopId, item.id, left]);
  await note(db, item, kind, { ...more, change: round3(left - item.qty), left });
}

// ---------- orders ----------
const usesOf = async (db, menuItemIds) => (await db.query(
  `SELECT u.stock_item_id, u.menu_item_id, u.option_choice_id, u.qty::float8 AS qty
   FROM stock_uses u JOIN stock_items s ON s.id = u.stock_item_id AND s.shop_id = u.shop_id
   WHERE u.shop_id = $1 AND u.menu_item_id = ANY($2::int[]) AND s.retired_at IS NULL`, [db.shopId, menuItemIds])).rows;
const portions = (stock, each) => Math.max(0, Math.floor(round3(stock / each)));

// An order takes what its dishes are made of. When something that stops the sale
// is not enough, the whole order is refused.
// lines: [{ menu_item_id, name, qty, options: [{ choice, choice_id }] }]
export async function takeStock(db, orderId, lines) {
  const uses = await usesOf(db, lines.map((l) => l.menu_item_id));
  if (!uses.length) return;
  const needs = new Map(); // of each thing: how much, and per plate for which dishes
  for (const line of lines) {
    for (const use of uses) {
      const always = !use.option_choice_id;
      const picked = line.options.find((o) => o.choice_id === use.option_choice_id);
      if (use.menu_item_id !== line.menu_item_id || !(always || picked)) continue;
      const need = needs.get(use.stock_item_id) ?? { qty: 0, each: new Map() };
      need.qty = round3(need.qty + use.qty * line.qty);
      need.each.set(always ? line.name : `${line.name} (${picked.choice})`, use.qty);
      needs.set(use.stock_item_id, need);
    }
  }
  for (const item of await hold(db, [...needs.keys()])) {
    if (item.retired_at) continue; // at this very moment
    const need = needs.get(item.id);
    if (item.stops_sale && need.qty > item.qty) {
      const [[name, each]] = need.each;
      const enoughFor = portions(item.qty, each);
      if (need.each.size > 1) throw httpError(409, `${[...need.each.keys()].join(' และ ')} เหลือไม่พอ กรุณาลดจำนวน`);
      throw httpError(409, enoughFor ? `${name} เหลือแค่ ${enoughFor} กรุณาลดจำนวน` : `${name} หมดชั่วคราว`);
    }
    await setQty(db, item, round3(item.qty - need.qty), 'order', { orderId });
  }
}

// Puts back what these orders took. Only for orders that were cancelled before
// the kitchen started on them: later the food is made, and gone. Also to what has
// been retired since, so that its amount is right when it is used again.
export async function returnStock(db, orderIds, by) {
  if (!orderIds.length) return;
  const { rows: taken } = await db.query(
    `SELECT stock_item_id AS id, order_id, -SUM(change)::float8 AS qty FROM stock_changes
     WHERE shop_id = $1 AND order_id = ANY($2::int[]) GROUP BY 1, 2 HAVING SUM(change) < 0 ORDER BY 1, 2`, [db.shopId, orderIds]);
  const items = new Map((await hold(db, taken.map((t) => t.id))).map((i) => [i.id, i]));
  for (const { id, order_id: orderId, qty } of taken) {
    const item = items.get(id);
    const left = round3(item.qty + qty);
    await setQty(db, item, left, 'return', { orderId, by });
    item.qty = left;
  }
}

// The dishes of a menu as the stock allows them. `left`: how many there is enough
// for, null when nothing limits it, and 0 too when nothing is left to choose in a
// group where a choice is a must. Choices that ran out get `out`. Things that do
// not stop the sale do not count.
export async function withStock(db, items) {
  const { rows } = await db.query(
    `SELECT u.menu_item_id, u.option_choice_id, u.qty::float8 AS each, s.qty::float8 AS stock
     FROM stock_uses u JOIN stock_items s ON s.id = u.stock_item_id AND s.shop_id = u.shop_id WHERE u.shop_id = $1 AND s.stops_sale AND s.retired_at IS NULL`, [db.shopId]);
  const left = {};
  const out = new Set();
  for (const u of rows) {
    const n = portions(u.stock, u.each);
    if (!u.option_choice_id) left[u.menu_item_id] = Math.min(n, left[u.menu_item_id] ?? Infinity);
    else if (!n) out.add(u.option_choice_id);
  }
  return items.map((item) => {
    const options = item.options.map((g) => ({ ...g, choices: g.choices.map((c) => (out.has(c.id) ? { ...c, out: true } : c)) }));
    const nothingToChoose = options.some((g) => g.required && g.choices.every((c) => c.out));
    return { ...item, options, left: nothingToChoose ? 0 : left[item.id] ?? null };
  });
}

// ---------- the back office ----------
// Whether there has ever been any of it.
const HAS_MOVED = `EXISTS (SELECT 1 FROM stock_changes c WHERE c.shop_id = s.shop_id AND c.stock_item_id = s.id AND (c.change <> 0 OR c.left_after <> 0))`;

// Everything in stock, or everything that was retired, with the dishes that use it
// and when it last came in. unit_locked: see editStockItem.
export async function stockList(db, { retired = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${ITEM}, ${USES}, came.change::float8 AS last_in, came.created_at AS last_in_at, came.units AS last_in_units, ${HAS_MOVED} AS unit_locked
     FROM stock_items s LEFT JOIN LATERAL (
       SELECT c.change, c.created_at, json_build_object('unit', c.unit, 'pack_name', c.pack_name, 'pack_size', c.pack_size::float8) AS units
       FROM stock_changes c WHERE c.shop_id = s.shop_id AND c.stock_item_id = s.id AND c.kind = 'in' ORDER BY c.id DESC LIMIT 1) came ON TRUE
     WHERE s.shop_id = $1 AND (s.retired_at IS NOT NULL) = $3 ORDER BY array_position($2::text[], s.category), s.name, s.id`, [db.shopId, STOCK_GROUPS, retired]);
  return rows;
}

// How many things have run out or soon will, for the number on the tab.
export async function countLow(db) {
  const { rows: [{ n }] } = await db.query('SELECT COUNT(*)::int AS n FROM stock_items WHERE shop_id = $1 AND retired_at IS NULL AND (qty <= 0 OR qty <= low_at)', [db.shopId]);
  return n;
}

const trimmed = (text, max = 60) => String(text ?? '').trim().slice(0, max);

const nameTaken = (name) => httpError(409, `มี "${name}" ในสต็อกอยู่แล้ว`);
// Somebody else saved this name just now: the database refuses the second one.
const unlessTaken = (name, saving) => saving.catch((err) => { throw err.constraint === 'stock_items_name_idx' ? nameTaken(name) : err; });

// Which choice of the dish a use is about: by its id, or by its names for pages
// from before there were ids. One that is gone can stay as it is, but not be new.
function choiceOf(use, dish, current) {
  const { option_choice_id: choiceId, option_group: group, option_choice: choice } = use;
  const as = (id, inGroup, name) => ({ option_choice_id: id, option_group: inGroup, option_choice: name });
  if (!choiceId && !choice) return as('', '', '');
  for (const g of dish.options) {
    const found = g.choices.find((c) => c.id && (choiceId ? c.id === choiceId : g.name === group && c.name === choice));
    if (found) return as(found.id, g.name, found.name);
  }
  const kept = choiceId && current?.uses.find((u) => u.menu_item_id === dish.id && u.option_choice_id === choiceId);
  if (!kept) throw httpError(409, `"${dish.name}" ไม่มีตัวเลือกนี้แล้ว ให้เลือกใหม่`);
  return as(choiceId, kept.option_group, kept.option_choice);
}

async function cleanItem(db, body = {}, current) {
  const item = {
    ...body,
    uses: (Array.isArray(body.uses) ? body.uses : []).slice(0, 200).map((u) => ({
      menu_item_id: Number(u?.menu_item_id) || 0, option_choice_id: String(u?.option_choice_id ?? ''), option_group: String(u?.option_group ?? ''), option_choice: String(u?.option_choice ?? ''), qty: u?.qty,
    })),
  };
  const check = () => { const [problem] = Object.values(stockItemErrors(item)); if (problem) throw httpError(400, problem); };
  check();

  const ids = [...new Set(item.uses.map((u) => u.menu_item_id))];
  const { rows: dishes } = await db.query('SELECT id, name, options FROM menu_items WHERE shop_id = $1 AND id = ANY($2::int[])', [db.shopId, ids]);
  if (dishes.length < ids.length) throw httpError(404, 'ไม่พบเมนูที่เลือก อาจถูกลบไปแล้ว');
  item.uses = item.uses.map((u) => ({ ...u, ...choiceOf(u, dishes.find((d) => d.id === u.menu_item_id), current) }));
  check(); // the same choice twice, once by its id and once by its name
  const name = trimmed(item.name, 100);
  const { rows: twins } = await db.query(
    'SELECT name FROM stock_items WHERE shop_id = $1 AND lower(name) = lower($2) AND id IS DISTINCT FROM $3 AND retired_at IS NULL', [db.shopId, name, current?.id ?? null]);
  if (twins[0]) throw nameTaken(twins[0].name);
  const packSize = parseAmount(item.pack_size);
  return {
    fields: [
      name, STOCK_GROUPS.includes(item.category) ? item.category : STOCK_GROUPS.at(-1), trimmed(item.unit),
      trimmed(item.pack_name), Number.isNaN(packSize) ? null : packSize, parseAmount(item.low_at) || 0, item.stops_sale !== false,
    ],
    uses: item.uses,
  };
}

async function saveUses(db, itemId, uses) {
  await db.query('DELETE FROM stock_uses WHERE shop_id = $1 AND stock_item_id = $2', [db.shopId, itemId]);
  for (const u of uses) {
    await db.query(
      'INSERT INTO stock_uses (shop_id, stock_item_id, menu_item_id, option_choice_id, option_group, option_choice, qty) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [db.shopId, itemId, u.menu_item_id, u.option_choice_id, u.option_group, u.option_choice, parseAmount(u.qty)]);
  }
}

export async function addStockItem(db, body, by) {
  const { fields, uses } = await cleanItem(db, body);
  const qty = trimmed(body.qty) ? parseAmount(body.qty) : 0;
  if (Number.isNaN(qty)) throw httpError(400, 'จำนวนที่มีอยู่ไม่ถูกต้อง');
  const { rows: [{ id }] } = await unlessTaken(fields[0], db.query(
    `INSERT INTO stock_items (shop_id, name, category, unit, pack_name, pack_size, low_at, stops_sale)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [db.shopId, ...fields]));
  await saveUses(db, id, uses);
  await setQty(db, await itemById(db, id), qty, 'start', { by });
  return itemById(db, id);
}

// What the history says about an edit: { field: [before, after] }, only of what is
// different. Dishes with their names of now, because both can be gone later.
function changesOf(before, after) {
  const packs = ({ pack_name: name, pack_size: size }) => ({ pack_name: name, pack_size: size });
  const dishes = ({ uses }) => uses.map(({ name, option_group: group, option_choice: choice, qty }) => ({ name, group, choice, qty }));
  const changes = {
    unit: [before.unit, after.unit], pack: [packs(before), packs(after)], low_at: [before.low_at, after.low_at],
    stops_sale: [before.stops_sale, after.stops_sale], uses: [dishes(before), dishes(after)],
  };
  return Object.fromEntries(Object.entries(changes).filter(([, [a, b]]) => JSON.stringify(a) !== JSON.stringify(b)));
}

const withUses = async (db, itemId) => (await db.query(
  `SELECT ${ITEM}, ${USES}, ${HAS_MOVED} AS unit_locked FROM stock_items s WHERE s.shop_id = $1 AND s.id = $2`, [db.shopId, itemId])).rows[0];

async function noteEdit(db, before, by) {
  const after = await withUses(db, before.id);
  const details = changesOf(before, after);
  if (Object.keys(details).length) await note(db, after, 'edit', { by, details });
  return after;
}

// Nothing may change on something that is not used any more, only bring it back.
async function holdInUse(db, itemId) {
  const item = await itemById(db, itemId, 'FOR UPDATE');
  if (item.retired_at) throw httpError(409, `"${item.name}" เลิกใช้แล้ว ให้นำกลับมาใช้ก่อน`);
  return item;
}

// Its amount and its history are in its unit, so 4 pieces would become 4 grams.
// The pack is only for people: changing it leaves the amount what it is.
export async function editStockItem(db, itemId, body, by) {
  await holdInUse(db, itemId);
  const before = await withUses(db, itemId);
  const { fields, uses } = await cleanItem(db, body, before);
  if (before.unit_locked && fields[2] !== before.unit) {
    throw httpError(409, unitLocked(before));
  }
  await unlessTaken(fields[0], db.query(
    `UPDATE stock_items SET name=$3, category=$4, unit=$5, pack_name=$6, pack_size=$7, low_at=$8, stops_sale=$9 WHERE shop_id = $1 AND id = $2`,
    [db.shopId, before.id, ...fields]));
  await saveUses(db, before.id, uses);
  return noteEdit(db, before, by);
}

// A dish is being deleted, and what it used with it. `remove` deletes it. An
// order holds its dishes before the stock, so this does too.
export async function noteDeletedDish(db, menuItemId, by, remove) {
  await db.query('SELECT id FROM menu_items WHERE shop_id = $1 AND id = $2 FOR UPDATE', [db.shopId, menuItemId]);
  const { rows: used } = await db.query('SELECT DISTINCT stock_item_id AS id FROM stock_uses WHERE shop_id = $1 AND menu_item_id = $2', [db.shopId, menuItemId]);
  const before = [];
  for (const { id } of await hold(db, used.map((u) => u.id))) before.push(await withUses(db, id));
  const result = await remove();
  for (const item of before) await noteEdit(db, item, by);
  return result;
}

// Not used any more: gone from the list, no order takes from it, and it neither
// warns nor stops a sale. Its history stays, and it can come back.
export async function retireStockItem(db, itemId, by) {
  const item = await holdInUse(db, itemId);
  await db.query('UPDATE stock_items SET retired_at = now() WHERE shop_id = $1 AND id = $2', [db.shopId, item.id]);
  await note(db, item, 'retire', { by });
  return { ok: true };
}

export async function restoreStockItem(db, itemId, by) {
  const item = await itemById(db, itemId, 'FOR UPDATE');
  if (!item.retired_at) throw httpError(409, `"${item.name}" ใช้อยู่แล้ว`);
  await db.query('UPDATE stock_items SET retired_at = NULL WHERE shop_id = $1 AND id = $2', [db.shopId, item.id]).catch((err) => {
    if (err.constraint !== 'stock_items_name_idx') throw err;
    throw httpError(409, `มี "${item.name}" ที่ใช้อยู่แล้ว ให้เปลี่ยนชื่อรายการนั้นก่อน แล้วนำรายการนี้กลับมาใหม่`);
  });
  await note(db, item, 'restore', { by });
  return itemById(db, item.id);
}

// Something changed outside the orders: goods came in ('in'), something broke or
// was used up ('out'), or somebody counted what there is ('count'). Who counts says
// which amount they saw (`seen`): an order since then would be undone by the count.
export async function changeStock(db, itemId, body, by) {
  const item = await holdInUse(db, itemId);
  const kind = String(body?.kind ?? '');
  if (!STOCK_KINDS.includes(kind)) throw httpError(400, 'ประเภทการปรับสต็อกไม่ถูกต้อง');
  const [text, reason] = [trimmed(body.note, 200), kind === 'out' ? String(body.reason ?? '') : null];
  const problem = changeError(item, kind, body.qty) || Object.values(reasonErrors(kind, reason, text))[0];
  if (problem) throw httpError(400, problem);
  const seen = Number(body.seen ?? NaN);
  if (kind === 'count' && seen !== item.qty) {
    const from = Number.isFinite(seen) ? `จาก ${inPacks(item, seen)} ` : '';
    const error = httpError(409, `ยอดเปลี่ยน${from}เป็น ${inPacks(item, item.qty)} หลังจากเปิดหน้านี้ ตรวจจำนวนที่นับอีกครั้ง แล้วกดบันทึกเพื่อยืนยัน`);
    throw Object.assign(error, { data: { item } });
  }
  const n = parseAmount(body.qty);
  const left = round3({ in: item.qty + n, out: item.qty - n, count: n }[kind]);
  await setQty(db, item, left, kind, { by, text, reason });
  return { ...item, qty: left };
}

// The last changes, newest first, each in the units of its moment.
export async function stockHistory(db, itemId) {
  const item = await itemById(db, itemId);
  const { rows } = await db.query(
    `SELECT c.id, c.kind, c.change::float8 AS change, c.left_after::float8 AS left_after, c.by_name, c.note, c.reason, c.created_at, o.order_no,
       c.unit, c.pack_name, c.pack_size::float8 AS pack_size, c.unit_estimated, c.details
     FROM stock_changes c LEFT JOIN orders o ON o.id = c.order_id AND o.shop_id = c.shop_id
     WHERE c.shop_id = $1 AND c.stock_item_id = $2 ORDER BY c.id DESC LIMIT ${HISTORY}`, [db.shopId, item.id]);
  return rows;
}
