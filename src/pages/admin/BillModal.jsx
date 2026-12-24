import { useEffect, useState } from 'react';
import { api, baht, METHOD_ICON, METHOD_LABEL, printLater } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PromptPayQR from '../../components/PromptPayQR.jsx';
import Receipt from '../../components/Receipt.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import CashDialog from './CashDialog.jsx';

// The bill of one table: check it, print it, choose how the customer pays, then
// confirm. That saves the sale and frees the table.
export default function BillModal({ table, onClose, onPaid }) {
  const [bill, setBill] = useState(null);
  const [method, setMethod] = useState(null);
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

  const pay = async (how, cashReceived) => {
    setSaving(true);
    try {
      const saved = await api(`/admin/tables/${table.id}/checkout`, {
        method: 'POST', body: { method: how, total: bill.total, cash_received: cashReceived }, staff: true,
      });
      if (saved.id) {
        setPaid(saved);
        toast(`บันทึกยอดขาย ${baht(saved.total)} แล้ว`);
      } else { // nothing was ordered: the table was only cleared
        toast(`เคลียร์${table.name} แล้ว พร้อมรับลูกค้าใหม่`);
        onPaid();
      }
    } catch (e) {
      alertDialog(e.message);
      if (e.status === 409) { // ordered more in the meantime: show the new bill
        setTakingCash(false);
        load();
      }
    }
    setSaving(false);
  };
  const confirm = () => (method === 'cash' ? setTakingCash(true) : pay(method));
  const clearEmptyTable = async () => {
    const ok = await confirmDialog(`${table.name}ไม่มีรายการอาหาร จะเคลียร์โต๊ะและปิดคำขอทั้งหมด`, { title: 'เคลียร์โต๊ะ?', danger: true, okText: 'เคลียร์โต๊ะ' });
    if (ok) pay('cash');
  };

  if (paid) {
    return (
      <Modal
        key="paid" title="รับชำระแล้ว" onClose={onPaid}
        footer={(
          <>
            <Button icon="print" onClick={print}>พิมพ์ใบเสร็จ</Button>
            <Button kind="primary" data-autofocus onClick={onPaid}>เสร็จสิ้น</Button>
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
      key="bill" title={`เช็คบิล · ${table.name}`} onClose={onClose}
      footer={bill && (hasItems ? (
        <>
          <fieldset className="pay-methods">
            <legend>รับชำระด้วย</legend>
            {Object.entries(METHOD_LABEL).map(([value, label]) => (
              <label key={value} className="opt">
                <input type="radio" name="method" checked={method === value} onChange={() => setMethod(value)} />
                <Icon name={METHOD_ICON[value]} />{label}
              </label>
            ))}
            {method === 'promptpay' && <p className="small muted">ระบบยังตรวจการโอนเงินเองไม่ได้ ดูยอดเงินเข้าในแอปธนาคารก่อนกดยืนยัน</p>}
          </fieldset>
          <Button icon="print" onClick={print}>พิมพ์บิล</Button>
          <Button kind="primary" disabled={!method} loading={saving && !takingCash} onClick={confirm}>
            {method ? `${method === 'cash' ? 'รับเงินสด' : 'ยืนยันรับโอน'} ${baht(bill.total)}` : 'เลือกวิธีชำระเงินก่อน'}
          </Button>
        </>
      ) : (
        <>
          <Button onClick={onClose}>ปิด</Button>
          <Button kind="primary" loading={saving} onClick={clearEmptyTable}>เคลียร์โต๊ะ</Button>
        </>
      ))}
    >
      {!bill && <Loading><Skeleton height={320} /></Loading>}
      {bill && (
        <>
          <Receipt bill={bill} printedAt={printedAt}><PromptPayQR payment={bill.payment} /></Receipt>
          {bill.unserved > 0 && (
            <p className="warn-box no-print">มี {bill.unserved} ออเดอร์ที่ยังไม่ได้เสิร์ฟ (ยังอยู่ในครัว) ตรวจสอบกับลูกค้าก่อนรับเงิน เมื่อรับเงินแล้วครัวจะยังทำต่อจนเสิร์ฟ</p>
          )}
          {!bill.payment && hasItems && (
            <p className="small muted no-print center">ต้องการให้มี QR พร้อมเพย์ในบิล ตั้งค่าได้ที่แท็บ "ตั้งค่า"</p>
          )}
        </>
      )}
      {takingCash && <CashDialog total={bill.total} saving={saving} onClose={() => setTakingCash(false)} onConfirm={(received) => pay('cash', received)} />}
    </Modal>
  );
}
