import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisTicks } from './axis.js';

test('the axis has round steps and always reaches the highest bar', () => {
  assert.deepEqual(axisTicks(1890), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(axisTicks(2000), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(axisTicks(2001), [0, 1000, 2000, 3000]);
  assert.deepEqual(axisTicks(32570), [0, 10000, 20000, 30000, 40000]);
  for (let max = 1; max < 3_000_000; max = Math.ceil(max * 1.37)) {
    const ticks = axisTicks(max);
    assert.ok(ticks.at(-1) >= max && ticks.length >= 3 && ticks.length <= 6, `${max}: ${ticks}`);
  }
});

test('a chart without sales still has an axis', () => {
  assert.deepEqual(axisTicks(0), [0, 25, 50, 75, 100]);
});
