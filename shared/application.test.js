import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationErrors, KINDS, pageUrlOf, phoneOf, PROVINCES } from './application.js';

const GOOD = { shop_name: 'ครัวป้าแดง', kind: KINDS[0], province: 'เชียงใหม่', name: 'แดง', phone: '081-234 5678', email: 'daeng@example.com', consent: true };

test('only what is needed to decide and to open the shop has to be filled in', () => {
  assert.deepEqual(applicationErrors(GOOD), {});
  assert.deepEqual(Object.keys(applicationErrors({})).sort(), ['consent', 'email', 'kind', 'name', 'phone', 'province', 'shop_name']);
  assert.deepEqual(Object.keys(applicationErrors(undefined)).length, 7);
  for (const bad of [{ kind: 'ธนาคาร' }, { province: 'ลอนดอน' }, { table_count: 'เยอะ' }, { consent: 'true' }, { shop_name: 'ก'.repeat(81) }, { message: 'ก'.repeat(501) }, { page_url: 'เพจของเรา' }]) {
    assert.deepEqual(Object.keys(applicationErrors({ ...GOOD, ...bad })), Object.keys(bad));
  }
});

test('a phone number may be written in any way', () => {
  for (const text of ['0812345678', '081-234-5678', '+66 81 234 5678', '66812345678', '(081) 234.5678']) assert.equal(phoneOf(text), '0812345678', text);
  assert.equal(phoneOf('02 123 4567'), '021234567');
  for (const phone of ['', '12345', '812345678', '08123456789', '08x2345678']) assert.ok(applicationErrors({ ...GOOD, phone }).phone, phone);
});

test('the page of a shop is an address on the web and nothing that runs', () => {
  assert.equal(pageUrlOf(' facebook.com/padaeng '), 'https://facebook.com/padaeng');
  assert.equal(pageUrlOf('http://padaeng.co.th'), 'http://padaeng.co.th/');
  assert.equal(pageUrlOf(''), '');
  for (const bad of ['javascript:alert(1)', 'javascript://x.com/%0Aalert(1)', 'data:text/html,x', 'ftp://a.com/x', 'localhost', 'https://bank.com@evil.com', 'a b.com']) assert.equal(pageUrlOf(bad), null, bad);
});

test('there are 77 provinces', () => assert.equal(new Set(PROVINCES).size, 77));
