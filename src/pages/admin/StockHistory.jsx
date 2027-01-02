import { dateTime, orderNumber } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { editLines, inPacks } from '../../../shared/stock.js';

const WHAT = { start: 'ยอดเริ่มต้น', in: 'รับเข้า', out: 'ตัดออก', count: 'นับใหม่', order: 'ลูกค้าสั่ง', return: 'คืนจากออเดอร์ที่ยกเลิก', edit: 'แก้ไขรายการ', retire: 'เลิกใช้', restore: 'นำกลับมาใช้' };
const NO_AMOUNT = ['edit', 'retire', 'restore'];

// Every line in the units of its moment, not in those the item has now.
export default function StockHistory({ item, onClose }) {
  const { data: moves, error, reload } = useLoad(`/admin/stock/${item.id}/moves`);
  return (
    <Modal title={`ประวัติสต็อก ${item.name}`} onClose={onClose}>
      {!moves && <Loading error={error} onRetry={reload}><Skeleton count={5} height={48} /></Loading>}
      {moves && (
        <ul className="plain stock-moves">
          {moves.map((m) => (
            <li key={m.id}>
              <div className="grow">
                <div>{WHAT[m.kind]}{m.reason && `: ${m.reason}`}{m.order_no && ` ${orderNumber(m)}`}</div>
                {m.details && editLines(m).map((line) => <div key={line} className="small">{line}</div>)}
                <div className="muted small">{[dateTime(m.created_at), m.by_name, m.note, m.unit_estimated && 'หน่วยเป็นค่าประมาณ'].filter(Boolean).join(' · ')}</div>
              </div>
              {!NO_AMOUNT.includes(m.kind) && (
                <div className="num">
                  <strong className={m.change < 0 ? 'error' : 'ok'}>{m.change > 0 && '+'}{inPacks(m, m.change)}</strong>
                  <div className="muted small">เหลือ {inPacks(m, m.left_after)}</div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {moves?.length >= 100 && <p className="muted small">แสดง 100 รายการล่าสุด</p>}
    </Modal>
  );
}
