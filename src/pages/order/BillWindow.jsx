import { baht } from '../../api.js';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PromptPayQR from '../../components/PromptPayQR.jsx';
import Skeleton from '../../components/Skeleton.jsx';

// What the table has ordered, to check before asking for the bill. `asked` says
// how far that is: null, 'open' or 'done' (staff have seen it).
export default function BillWindow({ table, bill, asked, error, onRetry, onClose, onAsk }) {
  return (
    <Modal
      title={`บิลค่าอาหาร · ${table.name}`}
      onClose={onClose}
      footer={asked
        ? <Button className="block" onClick={onClose}>ย้อนกลับ</Button>
        : <Button kind="primary" className="block" disabled={!bill?.items.length} onClick={onAsk}>ยืนยันเรียกเช็คบิล</Button>}
    >
      {!bill && <Loading error={error?.message} onRetry={onRetry}><Skeleton height={48} /><Skeleton height={180} /></Loading>}
      {bill && (
        <>
          {asked && (
            <div className="bill-banner">
              <Icon name="bill" />
              {asked === 'done' ? 'พนักงานรับทราบแล้ว กำลังมาเช็คบิลที่โต๊ะ' : 'เรียกเช็คบิลแล้ว กรุณารอพนักงานสักครู่ หรือติดต่อเคาน์เตอร์'}
            </div>
          )}
          <div className="muted small">รายการอาหารที่สั่ง ({bill.items.reduce((sum, l) => sum + l.qty, 0)}) · กรุณาตรวจสอบรายการก่อนเรียกเช็คบิล</div>
          {bill.items.length === 0 && <p className="muted center">ยังไม่มีรายการอาหาร</p>}
          <ul className="plain bill-lines">
            {bill.items.map((l, i) => (
              <li key={i}>
                <span className="qty">{l.qty}×</span>
                <span className="grow">
                  {l.name}
                  {l.options.length > 0 && <div className="muted small">{l.options.map((x) => x.choice).join(', ')}</div>}
                </span>
                <span>{baht(l.line_total)}</span>
              </li>
            ))}
          </ul>
          <div className="row between total"><span>รวมทั้งหมด</span><strong className="brand">{baht(bill.total)}</strong></div>
          {asked && bill.payment && (
            <>
              <PromptPayQR payment={bill.payment} fileName={`promptpay-${table.name}-${bill.total}.png`} />
              <p className="small muted center">
                สแกนจากมือถือเครื่องนี้: กด "บันทึกรูป QR" แล้วเปิดแอปธนาคาร → สแกน → เลือกรูปจากอัลบั้ม
                <br />โอนแล้วกรุณาแจ้งพนักงาน หรือแสดงสลิป
              </p>
            </>
          )}
          {!asked && bill.payment && (
            <p className="small muted">ชำระได้ทั้งเงินสด และสแกนจ่ายพร้อมเพย์ (QR จะแสดงหลังกดเรียกเช็คบิล)</p>
          )}
        </>
      )}
    </Modal>
  );
}
