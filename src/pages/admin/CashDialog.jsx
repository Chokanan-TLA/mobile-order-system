import { useState } from 'react';
import { baht } from '../../api.js';
import Modal from '../../components/Modal.jsx';
import { parseMoney, round2 } from '../../../shared/money.js';

const NOTES = [100, 500, 1000];
// With a mouse there is a real keyboard too. On a touch screen the keyboard
// would come up and cover the buttons.
const hasKeyboard = () => window.matchMedia('(pointer: fine)').matches;

// How much cash the customer handed over, and the change to give back.
export default function CashDialog({ total, saving, onClose, onConfirm }) {
  const [text, setText] = useState('');
  const received = parseMoney(text);
  const change = round2(received - total); // NaN until there is an amount
  const enough = change >= 0;
  const add = (note) => setText(String(round2((received || 0) + note)));

  return (
    <Modal
      className="cash" backdropClass="no-print" title="รับเงินสด" onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); if (enough && !saving) onConfirm(received); }}
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>ย้อนกลับ</button>
          <button className="btn primary" disabled={!enough || saving}>{saving ? 'กำลังบันทึก...' : 'ยืนยันรับเงิน'}</button>
        </>
      )}
    >
      <div className="cash-total"><span>ยอดที่ต้องชำระ</span><strong>{baht(total)}</strong></div>
      <label className="field">
        <span>รับเงินมา (บาท)</span>
        <input inputMode="decimal" autoComplete="off" placeholder="0" value={text} data-autofocus={hasKeyboard() || undefined} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="cash-notes">
        {NOTES.map((note) => <button key={note} type="button" className="btn ghost" onClick={() => add(note)}>+{note.toLocaleString('th-TH')}</button>)}
        <button type="button" className="btn ghost" onClick={() => setText(String(total))}>พอดี</button>
        <button type="button" className="btn ghost" disabled={!text} onClick={() => setText('')}>ล้าง</button>
      </div>
      <output className={`cash-change ${enough ? 'enough' : ''}`}>
        {enough && <>เงินทอน <strong>{baht(change)}</strong></>}
        {change < 0 && <>ยังขาดอีก <strong>{baht(-change)}</strong></>}
        {Number.isNaN(received) && (text ? 'ใส่จำนวนเงินเป็นตัวเลข เช่น 500 หรือ 500.50' : 'กดปุ่มธนบัตรที่ได้รับ หรือพิมพ์จำนวนเงิน')}
      </output>
    </Modal>
  );
}
