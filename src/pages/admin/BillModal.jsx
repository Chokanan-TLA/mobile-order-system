import { useEffect, useState } from 'react';
import { api, baht, printLater, METHOD_LABEL } from '../../api.js';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import PromptPayQR from '../../components/PromptPayQR.jsx';

const dateTime = (iso) =>
  new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });

// Bill for one table: review, print, then mark paid (saves the sale and clears the table).
export default function BillModal({ table, onClose, onPaid }) {
  const [bill, setBill] = useState(null);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(null);
  const [printedAt, setPrintedAt] = useState(new Date().toISOString());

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

  const pay = async (method) => {
    const ok = await confirmDialog(
      bill.items.length
        ? `รับชำระ ${baht(bill.total)} ด้วย${METHOD_LABEL[method]} แล้วเคลียร์${table.name} เพื่อรับลูกค้าใหม่`
        : `${table.name}ไม่มีรายการอาหาร จะเคลียร์โต๊ะและปิดคำขอทั้งหมด`,
      { title: bill.items.length ? 'ยืนยันรับชำระเงิน' : 'เคลียร์โต๊ะ?', okText: bill.items.length ? 'ยืนยันรับชำระ' : 'เคลียร์โต๊ะ' },
    );
    if (!ok) return;
    setPaying(true);
    try {
      setPaid(await api(`/admin/tables/${table.id}/checkout`, { method: 'POST', body: { method, total: bill.total }, staff: true }));
    } catch (e) {
      alertDialog(e.message);
      if (e.status === 409) load(); // ordered more in the meantime: show the new bill
    } finally {
      setPaying(false);
    }
  };

  const shown = paid || bill;
  const close = paid ? onPaid : onClose;
  const footer = paid ? (
    <>
      {paid.id && <button type="button" className="btn ghost" onClick={print}>พิมพ์ใบเสร็จ</button>}
      <button type="button" className="btn primary" onClick={onPaid}>เสร็จสิ้น</button>
    </>
  ) : bill?.items.length ? (
    <>
      <button type="button" className="btn ghost" onClick={print}>พิมพ์บิล</button>
      <button type="button" className="btn primary" disabled={paying} onClick={() => pay('cash')}>💵 รับเงินสด</button>
      <button type="button" className="btn primary" disabled={paying} onClick={() => pay('promptpay')}>📱 รับโอน/พร้อมเพย์</button>
    </>
  ) : bill && (
    <>
      <button type="button" className="btn ghost" onClick={onClose}>ปิด</button>
      <button type="button" className="btn primary" disabled={paying} onClick={() => pay('cash')}>เคลียร์โต๊ะ</button>
    </>
  );

  return (
    <Modal className="receipt-wrap" title={paid ? 'รับชำระแล้ว' : `เช็คบิล · ${table.name}`} onClose={close} footer={footer}>
      {!shown && <div className="spinner" />}
      {shown && (
        <>
          <div className="receipt">
            <div className="center">
              {shown.shop_name && <div className="receipt-shop">{shown.shop_name}</div>}
              <h2>{paid ? 'ใบเสร็จรับเงิน' : 'บิลค่าอาหาร'}</h2>
              <div className="receipt-table">{shown.table_name}</div>
              {paid?.id && <div className="small">เลขที่บิล #{String(paid.id).padStart(5, '0')}</div>}
              <div className="small muted">
                เปิดโต๊ะ {dateTime(shown.opened_at)} · {paid?.paid_at ? `ชำระ ${dateTime(paid.paid_at)}` : `พิมพ์ ${dateTime(printedAt)}`}
              </div>
            </div>
            <table className="receipt-lines">
              <tbody>
                {shown.items.map((l, i) => (
                  <tr key={i}>
                    <td className="nowrap">{l.qty}×</td>
                    <td>
                      {l.name}
                      {l.options.length > 0 && <div className="small muted">{l.options.map((x) => x.choice).join(', ')}</div>}
                    </td>
                    <td className="num">{baht(l.line_total)}</td>
                  </tr>
                ))}
                {shown.items.length === 0 && <tr><td colSpan={3} className="muted center">ไม่มีรายการ</td></tr>}
              </tbody>
            </table>
            <div className="row between receipt-total"><span>รวมทั้งหมด</span><strong>{baht(shown.total)}</strong></div>
            <div className="small muted center">{shown.order_count} ออเดอร์ · {shown.items.reduce((s, l) => s + l.qty, 0)} รายการ</div>
            {paid ? (
              paid.id && <div className="center paid-stamp">ชำระเงินแล้ว · {METHOD_LABEL[paid.payment_method]}</div>
            ) : (
              <PromptPayQR payment={bill.payment} />
            )}
            <div className="center small print-only">ขอบคุณที่ใช้บริการ</div>
          </div>

          {!paid && shown.unserved > 0 && (
            <p className="warn-box no-print">มี {shown.unserved} ออเดอร์ที่ยังไม่ได้เสิร์ฟ (ยังอยู่ในครัว) ตรวจสอบกับลูกค้าก่อนรับเงิน เมื่อรับเงินแล้วครัวจะยังทำต่อจนเสิร์ฟ</p>
          )}
          {!paid && !bill.payment && bill.items.length > 0 && (
            <p className="small muted no-print center">ต้องการให้มี QR พร้อมเพย์ในบิล ตั้งค่าได้ที่แท็บ "ตั้งค่า"</p>
          )}
          {!paid && bill.payment && (
            <p className="small muted no-print">ระบบยังตรวจการโอนเงินเองไม่ได้ ตรวจยอดเงินเข้าในแอปธนาคารก่อน แล้วกด "รับโอน/พร้อมเพย์" เพื่อบันทึกยอดขาย</p>
          )}
          {paid && <p className="small muted no-print center">{paid.id ? 'บันทึกยอดขายแล้ว และ' : ''}เคลียร์ {shown.table_name} พร้อมรับลูกค้าใหม่</p>}
        </>
      )}
    </Modal>
  );
}
