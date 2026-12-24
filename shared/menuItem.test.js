import assert from 'node:assert/strict';
import test from 'node:test';
import { itemErrors } from './menuItem.js';

const item = (patch) => ({ name: 'ข้าวผัด', price: '60', options: [], ...patch });
const group = (patch) => ({ name: 'ขนาด', max: 1, choices: [{ name: 'ใหญ่', price: '' }], ...patch });

test('a complete item has no errors', () => {
  assert.deepEqual(itemErrors(item({ price: 59.5, sort_order: '', options: [group()] })), {});
});

test('name and price are needed, and a price has at most two decimals', () => {
  assert.deepEqual(Object.keys(itemErrors(item({ name: ' ', price: '' }))), ['name', 'price']);
  for (const price of ['abc', '-5', '10.555', 'Infinity']) assert.ok(itemErrors(item({ price })).price, price);
  for (const price of ['0', '59.5', '1,250.50']) assert.equal(itemErrors(item({ price })).price, undefined, price);
});

test('a picture is a link or an uploaded one', () => {
  for (const image_url of ['', 'https://shop.test/a.jpg', '/api/images/abc']) assert.equal(itemErrors(item({ image_url })).image_url, undefined, image_url);
  for (const image_url of ['shop.test/a.jpg', 'javascript:alert(1)', '/api/menu']) assert.ok(itemErrors(item({ image_url })).image_url, image_url);
});

test('an option group without a name, without choices or with a blank choice is reported', () => {
  const errors = itemErrors(item({ options: [group({ name: '' }), group({ choices: [] }), group({ choices: [{ name: '', price: 5 }] })] }));
  assert.deepEqual(Object.keys(errors), ['options.0.name', 'options.1.choices', 'options.2.choices.0.name']);
});
