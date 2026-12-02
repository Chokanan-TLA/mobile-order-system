import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, promptpayPayload, promptpayIdError, parseThaiQr, withAmount, parseTlv } from '../shared/promptpay.js';

test('CRC-16/CCITT-FALSE check value', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('PromptPay payloads match the reference promptpay-qr output', () => {
  // Values produced by the promptpay-qr npm package for the same inputs.
  assert.equal(promptpayPayload('000-000-0000', 4.22), '00020101021229370016A000000677010111011300660000000005802TH530376454044.226304E469');
  assert.equal(promptpayPayload('0812345678'), '00020101021129370016A000000677010111011300668123456785802TH530376463045D82');
  assert.equal(promptpayPayload('0812345678', 135), '00020101021229370016A000000677010111011300668123456785802TH53037645406135.006304DE70');
  assert.equal(promptpayPayload('123456789012345', 1500), '00020101021229390016A00000067701011103151234567890123455802TH530376454071500.006304D83C');
});

test('PromptPay ID validation', () => {
  assert.equal(promptpayIdError('081-234-5678'), '');
  assert.equal(promptpayIdError('1-2345-67890-12-3'), '');
  assert.notEqual(promptpayIdError('12345'), '');
  assert.notEqual(promptpayIdError('8123456789'), ''); // 10 digits but not a mobile number
});

test('reads a static PromptPay QR and adds the amount', () => {
  const sticker = promptpayPayload('0812345678');
  assert.equal(parseThaiQr(sticker).label, 'พร้อมเพย์ เบอร์ 081-234-5678');
  assert.equal(withAmount(sticker, 135), promptpayPayload('0812345678', 135));
  assert.equal(parseThaiQr(sticker.slice(0, -1) + '0'), null); // bad CRC
  assert.equal(parseThaiQr('https://example.com'), null);
});

test('adds the amount to a shop (bill payment) Thai QR and keeps its other fields', () => {
  const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
  const body = tlv('00', '01') + tlv('01', '11')
    + tlv('30', tlv('00', 'A000000677010112') + tlv('01', '010753600010286') + tlv('02', 'SHOP01'))
    + tlv('53', '764') + tlv('58', 'TH') + tlv('59', 'TEST SHOP') + tlv('60', 'BANGKOK') + '6304';
  const sticker = body + crc16(body);
  assert.match(parseThaiQr(sticker).label, /Biller ID 010753600010286/);
  const paid = withAmount(sticker, 99);
  assert.ok(parseThaiQr(paid));
  const fields = Object.fromEntries(parseTlv(paid));
  assert.equal(fields['01'], '12');
  assert.equal(fields['54'], '99.00');
  assert.equal(fields['59'], 'TEST SHOP');
  assert.deepEqual(parseTlv(paid).map(([id]) => id), ['00', '01', '30', '53', '54', '58', '59', '60', '63']);
});
