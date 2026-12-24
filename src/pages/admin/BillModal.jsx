import { useEffect, useState } from 'react';
import { api, baht, METHOD_LABEL, printLater } from '../../api.js';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PromptPayQR from '../../components/PromptPayQR.jsx';
import Receipt from '../../components/Receipt.jsx';
import CashDialog from './CashDialog.jsx';

// The bill of one table: check it, print it, then take the payment. That saves
// the sale and frees the table.
export default function BillModal({ table, onClose, onPaid }) {
  const [bill, setBill] = useState(null);
  const [takingCash, setTakingCash] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paid, setPaid] = useState(null);
  const [printedAt, setPrintedAt] = useState(() => new Date().toISOString());

  const load = () =>
    api(`/admin/tables/${table.id}/bill`, { staff: true })
      .then(setBill)
      .catch((e) => { alertDialog(e.message); onClose(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [table.id]);

  const print = () => {
    setPrintedAt(new Date().toISOString());
    printLater('print-bill');
  };

  const pay = async (method, cashReceived) => {
    setSaving(true);
    try {
      const saved = await api(`/admin/tables/${table.id}/checkout`, {
        method: 'POST', body: { method, total: bill.total, cash_received: cashReceived }, staff: true,
      });
      if (saved.id) setPaid(saved);
      else onPaid(); // nothing was ordered: the table was only cleared
    } catch (e) {
      alertDialog(e.message);
      if (e.status === 409) { // ordered more in the meantime: show the new bill
        setTakingCash(false);
        load();
      }
    }
    setSaving(false);
  };
  const takeTransfer = async () => {
    const ok = await confirmDialog(`รับชำระ ${baht(bill.total)} ด้วย${METHOD_LABEL.promptpay} แล้วเคลียร์${table.name} เพื่อรับลูกค้าใหม่`, { title: 'ยืนยันรับชำระเงิน', okText: 'ยืนยันรับชำระ' });
    if (ok) pay('promptpay');
  };
  const clearEmptyTable = async () => {
    const ok = await confirmDialog(`${table.name}ไม่มีรายการอาหาร จะเคลียร์โต๊ะและปิดคำขอทั้งหมด`, { title: 'เคลียร์โต๊ะ?', okText: 'เคลียร์โต๊ะ' });
    if (ok) pay('cash');
  };

  if (paid) {
    return (
      <Modal
        key="paid" className="receipt-wrap" title="รับชำระแล้ว" onClose={onPaid}
        footer={(
          <>
            <button type="button" className="btn ghost" onClick={print}>พิมพ์ใบเสร็จ</button>
            <button type="button" className="btn primary" data-autofocus onClick={onPaid}>เสร็จสิ้น</button>
          </>
        )}
      >
        {paid.cash_received != null && (
          <div className="cash-change enough no-print">เงินทอน <strong>{baht(paid.cash_received - paid.total)}</strong></div>
        )}
        <Receipt bill={paid} />
        <p className="small muted no-print center">บันทึกยอดขายแล้ว และเคลียร์ {paid.table_name} พร้อมรับลูกค้าใหม่</p>
      </Modal>
    );
  }

  const hasItems = bill?.items.length > 0;
  return (
    <Modal
      key="bill" className="receipt-wrap" title={`เช็คบิล · ${table.name}`} onClose={onClose}
      footer={bill && (hasItems ? (
        <>
          <button type="button" className="btn ghost" onClick={print}>พิมพ์บิล</button>
          <button type="button" className="btn primary" disabled={saving} onClick={() => setTakingCash(true)}>💵 รับเงินสด</button>
          <button type="button" className="btn primary" disabled={saving} onClick={takeTransfer}>📱 รับโอน/พร้อมเพย์</button>
        </>
      ) : (
        <>
          <button type="button" className="btn ghost" onClick={onClose}>ปิด</button>
          <button type="button" className="btn primary" disabled={saving} onClick={clearEmptyTable}>เคลียร์โต๊ะ</button>
        </>
      ))}
    >
      {!bill && <Loading />}
      {bill && (
        <>
          <Receipt bill={bill} printedAt={printedAt}><PromptPayQR payment={bill.payment} /></Receipt>
          {bill.unserved > 0 && (
            <p className="warn-box no-print">มี {bill.unserved} ออเดอร์ที่ยังไม่ได้เสิร์ฟ (ยังอยู่ในครัว) ตรวจสอบกับลูกค้าก่อนรับเงิน เมื่อรับเงินแล้วครัวจะยังทำต่อจนเสิร์ฟ</p>
          )}
          {!bill.payment && hasItems && (
            <p className="small muted no-print center">ต้องการให้มี QR พร้อมเพย์ในบิล ตั้งค่าได้ที่แท็บ "ตั้งค่า"</p>
          )}
          {bill.payment && (
            <p className="small muted no-print">ระบบยังตรวจการโอนเงินเองไม่ได้ ตรวจยอดเงินเข้าในแอปธนาคารก่อน แล้วกด "รับโอน/พร้อมเพย์" เพื่อบันทึกยอดขาย</p>
          )}
        </>
      )}
      {takingCash && <CashDialog total={bill.total} saving={saving} onClose={() => setTakingCash(false)} onConfirm={(received) => pay('cash', received)} />}
    </Modal>
  );
}
