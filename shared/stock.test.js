import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeError, inPacks, isLow, parseAmount, repacked, stockItemErrors, totalOf } from './stock.js';

const beer = { unit: 'ขวด', pack_name: 'ลัง', pack_size: 12, qty: 41, low_at: 12 };

test('amounts are said in the units people buy', () => {
  assert.deepEqual([60, 41, 5, 0, -14].map((n) => inPacks(beer, n)), ['5 ลัง', '3 ลัง 5 ขวด', '5 ขวด', '0 ขวด', '-1 ลัง 2 ขวด']);
  const chilli = { unit: 'กรัม', pack_name: 'กก.', pack_size: 1000 };
  assert.deepEqual([2500, 1000.5].map((n) => inPacks(chilli, n)), ['2 กก. 500 กรัม', '1 กก. 0.5 กรัม']);
  assert.equal(inPacks({ unit: 'ลิตร', pack_name: 'ถัง', pack_size: 1.1 }, 3.3), '3 ถัง');
  assert.equal(inPacks({ unit: 'ตัว', pack_size: null }, 1250), '1,250 ตัว');
});

test('another pack only says the same amount differently', () => {
  const pack = (size, qty = 24) => ({ unit: 'ขวด', pack_name: 'แพ็ค', pack_size: size, qty });
  assert.equal(repacked(pack(12), pack(24)), '24 ขวด: จาก 2 แพ็ค เป็น 1 แพ็ค');
  assert.equal(repacked(pack(12, 5), pack(24)), 'มีอยู่ 5 ขวด เท่าเดิม');
  assert.equal(repacked(pack(12), { unit: 'ขวด', pack_name: '', pack_size: null }), '24 ขวด: จาก 2 แพ็ค เป็น 24 ขวด');
});

test('amounts that are typed in', () => {
  assert.deepEqual(['1,250.5', ' 3 ', '.125', '0'].map(parseAmount), [1250.5, 3, 0.125, 0]);
  assert.deepEqual([{ packs: '5', units: '3' }, { packs: '5' }, { units: '0' }, {}].map((typed) => totalOf(beer, typed)), [63, 60, 0, '']);
  assert.ok(Number.isNaN(totalOf(beer, { packs: 'x', units: 1 })));
  for (const text of ['', null, '-1', '1.2345', 'x', '99999999']) assert.ok(Number.isNaN(parseAmount(text)), String(text));
});

test('a form says what is missing, and a change what is not possible', () => {
  const use = { menu_item_id: 1, qty: 1 };
  assert.deepEqual(stockItemErrors({ name: 'เบียร์', unit: 'ขวด', uses: [use, { ...use, option_group: 'ขนาด', option_choice: 'ใหญ่' }] }), {});
  assert.deepEqual(Object.keys(stockItemErrors({ name: '', unit: '', pack_name: 'ลัง', pack_size: '1', low_at: 'x', uses: [use, { ...use, qty: 0 }, {}] })),
    ['name', 'unit', 'pack_size', 'low_at', 'uses.1.menu_item_id', 'uses.1.qty', 'uses.2.menu_item_id', 'uses.2.qty']);
  assert.match(changeError(beer, 'out', 42), /3 ลัง 5 ขวด/);
  assert.deepEqual([changeError(beer, 'out', 41), changeError(beer, 'count', 0), changeError(beer, 'in', 0.5)], ['', '', '']);
  assert.ok(changeError(beer, 'in', 0) && changeError(beer, 'count', ''));
  assert.deepEqual([12, 13, 0].map((qty) => isLow({ qty, low_at: 12 })), [true, false, true]);
});
