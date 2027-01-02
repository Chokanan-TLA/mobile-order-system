import { dateTime, orderNumber } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { inPacks } from '../../../shared/stock.js';

const WHAT = { in: 'รับเข้า', out: 'ตัดออก', count: 'นับใหม่', order: 'ลูกค้าสั่ง', return: 'คืนจากออเดอร์ที่ยกเลิก' };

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
                <div>{WHAT[m.kind]}{m.order_no && ` ${orderNumber(m)}`}</div>
                <div className="muted small">{[dateTime(m.created_at), m.by_name, m.note].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="num">
                <strong className={m.change < 0 ? 'error' : 'ok'}>{m.change > 0 && '+'}{inPacks(item, m.change)}</strong>
                <div className="muted small">เหลือ {inPacks(item, m.left_after)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {moves?.length >= 100 && <p className="muted small">แสดง 100 รายการล่าสุด</p>}
    </Modal>
  );
}
