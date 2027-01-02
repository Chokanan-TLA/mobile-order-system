import { useState } from 'react';
import { useLoad } from '../../useLoad.js';
import { api } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import MenuImage from '../../components/MenuImage.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { isLow } from '../../../shared/stock.js';
import { useAdmin } from '../Admin.jsx';
import StockDialog from './StockDialog.jsx';
import StockHistory from './StockHistory.jsx';

const SHOW = {
  all: ['ทุกเมนู', () => true],
  low: ['ใกล้หมดและหมด', isLow],
  counted: ['ที่นับสต็อก', (i) => i.stock !== null],
  not: ['ที่ไม่ได้นับ', (i) => i.stock === null],
};

function StockTag({ item }) {
  if (item.stock === 0) return <span className="tag void">หมด</span>;
  return isLow(item) && <span className="tag state-busy">ใกล้หมด</span>;
}

// How many of each dish are left. Only dishes that the shop chose to count.
export default function StockPage() {
  const { reload: reloadLive } = useAdmin(); // the number on the tab
  const { data: items, error, reload } = useLoad('/admin/stock');
  const [text, setText] = useState('');
  const [show, setShow] = useState('all');
  const [changing, setChanging] = useState(null);
  const [history, setHistory] = useState(null);
  if (!items) return <><h2>สต็อก</h2><Loading error={error} onRetry={reload}><Skeleton className="item-list" count={7} height={74} /></Loading></>;

  const refresh = () => { reload(); reloadLive(); };
  const stop = async (item) => {
    const message = 'ลูกค้าจะสั่งเมนูนี้ได้ไม่จำกัดจำนวน ประวัติสต็อกเดิมยังอยู่ และเริ่มนับใหม่เมื่อไรก็ได้';
    if (!(await confirmDialog(message, { title: `เลิกนับสต็อก "${item.name}"?`, okText: 'เลิกนับ' }))) return;
    try {
      await api(`/admin/stock/${item.id}`, { method: 'DELETE' });
      toast(`เลิกนับสต็อก "${item.name}" แล้ว`);
    } catch (e) {
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
    }
    refresh();
  };

  const wanted = text.trim().toLowerCase();
  const shown = items.filter((i) => i.name.toLowerCase().includes(wanted) && SHOW[show][1](i));
  const low = items.filter(isLow).length;

  return (
    <>
      <div className="page-head">
        <h2>สต็อก</h2>
        {low > 0 && show !== 'low' && <Button icon="warning" onClick={() => setShow('low')}>ใกล้หมดหรือหมด {low} เมนู</Button>}
      </div>
      <p className="muted small">จำนวนจะลดเองเมื่อลูกค้าสั่ง เมื่อเหลือ 0 ลูกค้าจะเห็นว่าหมดและสั่งไม่ได้ ออเดอร์ที่ยกเลิกก่อนครัวเริ่มทำจะคืนสต็อกให้เอง</p>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" aria-label="ค้นหาเมนู" placeholder="ค้นหาชื่อเมนู" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <select aria-label="แสดง" value={show} onChange={(e) => setShow(e.target.value)}>
          {Object.entries(SHOW).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>

      <ul className="item-list">
        {shown.map((item) => (
          <li key={item.id} className="card item-row">
            <MenuImage src={item.image_url} />
            <div className="item-text">
              <strong className="one-line" title={item.name}>{item.name}</strong>
              <div className="muted small one-line">
                {[item.category, item.stock !== null && `เตือนเมื่อเหลือ ${item.low_at}`, !item.available && 'ปิดขายอยู่'].filter(Boolean).join(' · ')}
              </div>
            </div>
            <StockTag item={item} />
            <span className="stock-left">{item.stock === null
              ? <span className="muted small">ไม่ได้นับ</span>
              : <><span className="muted small">เหลือ</span> <strong>{item.stock.toLocaleString('th-TH')}</strong></>}
            </span>
            <div className="item-controls stock-controls">
              {item.stock === null
                ? <Button icon="plus" className="small" aria-label={`เริ่มนับ ${item.name}`} onClick={() => setChanging(item)}>เริ่มนับ</Button>
                : (
                  <>
                    <Button icon="edit" className="small" aria-label={`ปรับสต็อก ${item.name}`} onClick={() => setChanging(item)}>ปรับสต็อก</Button>
                    <Button kind="ghost" className="small" aria-label={`ประวัติ ${item.name}`} onClick={() => setHistory(item)}>ประวัติ</Button>
                    <Button kind="ghost" className="small" aria-label={`เลิกนับ ${item.name}`} onClick={() => stop(item)}>เลิกนับ</Button>
                  </>
                )}
            </div>
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <div className="empty">
          <p className="muted">{!items.length ? 'ยังไม่มีเมนู เพิ่มเมนูก่อน แล้วกลับมานับสต็อกที่นี่' : show === 'low' && !wanted ? 'ไม่มีเมนูที่ใกล้หมด' : 'ไม่พบเมนูที่ตรงกับที่เลือก'}</p>
          {items.length > 0 && <Button onClick={() => { setText(''); setShow('all'); }}>แสดงทุกเมนู</Button>}
        </div>
      )}
      {changing && <StockDialog item={changing} onClose={() => setChanging(null)} onSaved={() => { setChanging(null); refresh(); }} />}
      {history && <StockHistory item={history} onClose={() => setHistory(null)} />}
    </>
  );
}
