import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentCategory } from './currentCategory.js';

// Which category is current after scrolling this far, on a page that can scroll
// 1000px and has five categories. The last two are too short to get to the bar.
const TOPS = [0, 400, 900, 1100, 1200];
const at = (scrolled, tops = TOPS, length = 1000) => currentCategory(tops.map((top) => top - scrolled), length - scrolled);

test('the category that arrived under the bar last is the current one', () => {
  assert.deepEqual([0, 399, 400, 899, 900].map((far) => at(far)), [0, 0, 1, 1, 2]);
});

test('categories that are too short to get there take turns until the end of the page', () => {
  assert.deepEqual([910, 930, 940, 960, 970, 1000].map((far) => at(far)), [2, 2, 3, 3, 4, 4]);
});

test('the first one is current before anything arrives, and on a page that cannot scroll', () => {
  assert.equal(at(-30), 0); // a phone lets the page bounce at the top
  assert.equal(at(0, [20, 200], 0), 0);
  assert.equal(at(0, [0, 200], 0), 0);
});
