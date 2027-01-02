import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugFrom } from './slug.js';

test('the address of a shop is taken from the English in its name, when there is enough', () => {
  for (const [name, slug] of [['Baan Suan Café', 'baan-suan-caf'], ['ครัว Somtam & More!', 'somtam-more'], ['ครัวป้าแดง', ''], ['สาขา 1440', ''], ['A1', ''], [undefined, ''], ['x'.repeat(60), 'x'.repeat(40)]]) {
    assert.equal(slugFrom(name), slug, name);
  }
});
