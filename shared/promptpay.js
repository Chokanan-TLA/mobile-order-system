// PromptPay / Thai QR Payment helpers (EMVCo merchant-presented QR).
// Shared by the server (QR payload with the bill amount) and the browser
// (reading and previewing the shop's QR in Settings).

const PROMPTPAY_AID = 'A000000677010111'; // PromptPay credit transfer
const THAI_QR_AID_PREFIX = 'A000000677'; // any Thai QR scheme (PromptPay, bill payment)

const tlv = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;
const formatAmount = (amount) => Number(amount).toFixed(2);

// CRC-16/CCITT-FALSE over the UTF-8 bytes, as 4 upper-case hex digits.
export function crc16(text) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const withCrc = (body) => body + '6304' + crc16(body + '6304');

export const sanitizeId = (id) => String(id ?? '').replace(/\D/g, '');

// '' when the PromptPay ID is usable, otherwise a message for the user.
export function promptpayIdError(id) {
  const n = sanitizeId(id);
  if ((n.length === 10 && n.startsWith('0')) || n.length === 13 || n.length === 15) return '';
  return 'เลขพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก, เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก';
}

// QR payload for a PromptPay ID (mobile, national/tax ID or e-wallet).
// With an amount the QR is "dynamic": the bank app fills in the amount.
export function promptpayPayload(id, amount) {
  const n = sanitizeId(id);
  const type = n.length >= 15 ? '03' : n.length >= 13 ? '02' : '01';
  const target = n.length >= 13 ? n : `0000000000000${n.replace(/^0/, '66')}`.slice(-13);
  const fields = [
    tlv('00', '01'),
    tlv('01', amount ? '12' : '11'),
    tlv('29', tlv('00', PROMPTPAY_AID) + tlv(type, target)),
    tlv('58', 'TH'),
    tlv('53', '764'),
  ];
  if (amount) fields.push(tlv('54', formatAmount(amount)));
  return withCrc(fields.join(''));
}

// [[id, value], ...] or null when the text is not valid TLV.
export function parseTlv(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const id = text.slice(i, i + 2);
    const len = text.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(len)) return null;
    const value = text.slice(i + 4, i + 4 + Number(len));
    if (value.length !== Number(len)) return null;
    out.push([id, value]);
    i += 4 + Number(len);
  }
  return out;
}

function describeTarget(type, value) {
  if (type === '01') {
    const p = `0${value.slice(-9)}`;
    return `พร้อมเพย์ เบอร์ ${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}`;
  }
  if (type === '02') {
    return `พร้อมเพย์ เลข ${value.slice(0, 1)}-${value.slice(1, 5)}-${value.slice(5, 10)}-${value.slice(10, 12)}-${value.slice(12)}`;
  }
  if (type === '03') return `พร้อมเพย์ e-Wallet ${value}`;
  return 'พร้อมเพย์';
}

// Reads a Thai QR payment payload, e.g. one decoded from the shop's QR sticker.
// Returns { label } when it is a valid PromptPay / Thai QR, otherwise null.
export function parseThaiQr(payload) {
  const text = String(payload ?? '').trim();
  const fields = parseTlv(text);
  if (!fields || fields[0]?.[0] !== '00') return null;
  const [lastId, lastValue] = fields[fields.length - 1];
  if (lastId !== '63' || crc16(text.slice(0, -4)) !== lastValue.toUpperCase()) return null;
  const get = (id) => fields.find(([k]) => k === id)?.[1];
  if ((get('58') && get('58') !== 'TH') || (get('53') && get('53') !== '764')) return null;

  for (const tag of ['29', '30']) {
    const sub = get(tag) && parseTlv(get(tag));
    const aid = sub?.find(([k]) => k === '00')?.[1] ?? '';
    if (!aid.startsWith(THAI_QR_AID_PREFIX)) continue;
    if (tag === '29' && aid === PROMPTPAY_AID) {
      const target = sub.find(([k]) => ['01', '02', '03'].includes(k));
      if (target) return { label: describeTarget(target[0], target[1]) };
    }
    const biller = sub.find(([k]) => k === '01')?.[1];
    return { label: biller ? `QR ร้านค้า (Biller ID ${biller})` : 'Thai QR Payment' };
  }
  return null;
}

// The same Thai QR with the amount filled in, so the customer does not type it.
export function withAmount(payload, amount) {
  const fields = parseTlv(String(payload).trim()).filter(([id]) => id !== '54' && id !== '63');
  const out = [];
  for (const [id, value] of fields) {
    out.push([id, id === '01' ? '12' : value]);
    if (id === '53') out.push(['54', formatAmount(amount)]);
  }
  if (!out.some(([id]) => id === '01')) out.splice(1, 0, ['01', '12']);
  if (!out.some(([id]) => id === '54')) out.push(['54', formatAmount(amount)]);
  return withCrc(out.map(([id, value]) => tlv(id, value)).join(''));
}
