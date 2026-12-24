import { useState } from 'react';
import { api, baht, billNumber, printLater } from '../../api.js';
import { alertDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import Receipt from '../../components/Receipt.jsx';

const REASONS = ['คิดเงินผิด', 'ผิดโต๊ะ', 'ลูกค้าขอคืนเงิน', 'ทดสอบระบบ'];

// A bill from the history: look at it, print it again, or cancel it.
export default function BillDetail({ bill, onClose, onVoided }) {
  const [voiding, setVoiding] = useState(false);
  return (
    <Modal
      className="receipt-wrap" title={`บิล ${billNumber(bill.id)}`} onClose={onClose}
      footer={(
        <>
          {!bill.voided_at && <button type="button" className="btn ghost danger" onClick={() => setVoiding(true)}>ยกเลิกบิล</button>}
          <button type="button" className="btn primary" onClick={() => printLater('print-bill')}>พิมพ์ซ้ำ</button>
        </>
      )}
    >
      <Receipt bill={bill} copy />
      {voiding && <VoidDialog bill={bill} onClose={() => setVoiding(false)} onVoided={(saved) => { setVoiding(false); onVoided(saved); }} />}
    </Modal>
  );
}

function VoidDialog({ bill, onClose, onVoided }) {
  const [reason, setReason] = useState('');
  const [cancelOrders, setCancelOrders] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (!reason.trim() || saving) return;
    setSaving(true);
    try {
      onVoided(await api(`/admin/bills/${bill.id}/void`, { method: 'POST', body: { reason, cancel_orders: cancelOrders }, staff: true }));
    } catch (err) {
      alertDialog(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      className="dialog" backdropClass="no-print" title={`ยกเลิกบิล ${billNumber(bill.id)}?`} onClose={onClose} onSubmit={save}
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>ไม่ยกเลิก</button>
          <button className="btn danger-solid" disabled={!reason.trim() || saving}>{saving ? 'กำลังบันทึก...' : 'ยืนยันยกเลิกบิล'}</button>
        </>
      )}
    >
      <p className="dialog-msg">
        ยอด {baht(bill.total)} จะไม่นับเป็นยอดขายอีก แต่บิลยังอยู่ในประวัติพร้อมเหตุผล ยกเลิกแล้วเปลี่ยนกลับไม่ได้ ถ้ารับเงินมาแล้ว ต้องคืนเงินให้ลูกค้าเอง
      </p>
      <label className="field">
        <span>เหตุผลที่ยกเลิก</span>
        <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="filter-chips" role="group" aria-label="เหตุผลที่ใช้บ่อย">
        {REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}
      </div>
      {bill.kitchen_count > 0 && (
        <label className="check">
          <input type="checkbox" checked={cancelOrders} onChange={(e) => setCancelOrders(e.target.checked)} />
          ยกเลิก {bill.kitchen_count} ออเดอร์ของบิลนี้ที่ยังอยู่ในครัวด้วย
        </label>
      )}
    </Modal>
  );
}
