import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, round2 } from './money.js';

test('round2 removes the tiny errors of adding decimals', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(500 - 85.25), 414.75);
  assert.equal(round2(1250), 1250);
});

test('parseMoney reads what people type as an amount', () => {
  for (const [text, amount] of [['500', 500], ['1,250.50', 1250.5], [' 45 ', 45], ['12.5', 12.5], ['12.', 12], ['.75', 0.75], ['0', 0], [60, 60]]) {
    assert.equal(parseMoney(text), amount, String(text));
  }
});

test('parseMoney refuses everything that is not an amount with up to two decimals', () => {
  for (const text of ['', ' ', null, undefined, 'abc', '-5', '1.234', '1.2.3', '5 บาท', '1e3', '.']) {
    assert.ok(Number.isNaN(parseMoney(text)), String(text));
  }
});
