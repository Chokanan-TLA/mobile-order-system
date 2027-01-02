import { useState } from 'react';
import { api } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { inPacks, inUnits, isLow, STOCK_GROUPS } from '../../../shared/stock.js';
import { useAdmin } from '../Admin.jsx';
import StockChange from './StockChange.jsx';
import StockEditor, { newStockItem } from './StockEditor.jsx';
import StockHistory from './StockHistory.jsx';

const day = (iso) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });

// "ใช้ใน ข้าวกะเพรา (กุ้ง), ผัดไทย"
function usedIn({ uses }) {
  const names = [...new Set(uses.map((u) => (u.option_choice ? `${u.name} (${u.option_choice})` : u.name)))];
  return names.length ? `ใช้ใน ${names.join(', ')}` : 'ปรับจำนวนเอง';
}

function Left({ item }) {
  const text = inPacks(item, item.qty);
  const units = inUnits(item, item.qty);
  return (
    <div className="stock-left">
      <div><span className="muted small">เหลือ</span> <strong>{text}</strong></div>
      {text !== units && <div className="muted small">รวม {units}</div>}
    </div>
  );
}

// Everything the shop has in stock: how much is left, and changing that.
export default function StockPage() {
  const { reload: reloadLive } = useAdmin(); // the number on the tab
  const { data: items, error, reload } = useLoad('/admin/stock');
  const { data: menu } = useLoad('/admin/menu'); // for choosing the dishes
  const [text, setText] = useState('');
  const [group, setGroup] = useState('all');
  const [open, setOpen] = useState(null); // { edit | change | history: item }
  if (!items || !menu) return <><h2>สต็อก</h2><Loading error={error} onRetry={reload}><Skeleton className="item-list" count={7} height={74} /></Loading></>;

  const close = () => setOpen(null);
  const refresh = () => { close(); reload(); reloadLive(); };
  const remove = async (item) => {
    try {
      await api(`/admin/stock/${item.id}`, { method: 'DELETE' });
      toast(`ลบ "${item.name}" แล้ว`);
    } catch (e) {
      alertDialog(e.message, { title: 'ลบไม่สำเร็จ' });
    }
    refresh();
  };

  const wanted = text.trim().toLowerCase();
  const low = items.filter(isLow).length;
  const shown = items.filter((i) => i.name.toLowerCase().includes(wanted) && (group === 'all' || (group === 'low' ? isLow(i) : i.category === group)));
  const groups = STOCK_GROUPS.map((name) => ({ name, items: shown.filter((i) => i.category === name) })).filter((g) => g.items.length);

  return (
    <>
      <div className="page-head">
        <h2>สต็อก ({items.length})</h2>
        <div className="row gap wrap">
          {low > 0 && group !== 'low' && <Button icon="warning" onClick={() => setGroup('low')}>ใกล้หมด {low} อย่าง</Button>}
          <Button kind="primary" icon="plus" onClick={() => setOpen({ edit: newStockItem() })}>เพิ่มของ</Button>
        </div>
      </div>
      {items.length > 0 && (
        <div className="toolbar">
          <label className="search">
            <Icon name="search" size={18} />
            <input type="search" aria-label="ค้นหาในสต็อก" placeholder="ค้นหาชื่อของ" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <select aria-label="กลุ่ม" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="all">ทุกกลุ่ม</option>
            <option value="low">ใกล้หมดและหมด</option>
            {STOCK_GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.name} className="menu-group">
          <h3>{g.name} <span className="muted small">({g.items.length})</span></h3>
          <ul className="item-list">
            {g.items.map((item) => (
              <li key={item.id} className="card item-row stock-row">
                <div className="item-text">
                  <div className="row gap">
                    <strong className="one-line" title={item.name}>{item.name}</strong>
                    {isLow(item) && <span className={`tag ${item.qty <= 0 ? 'void' : 'state-busy'}`}>{item.qty <= 0 ? 'หมด' : 'ใกล้หมด'}</span>}
                  </div>
                  <div className="muted small one-line" title={usedIn(item)}>{usedIn(item)}</div>
                  {item.last_in !== null && <div className="muted small one-line">รับเข้าล่าสุด {inPacks(item, item.last_in)} · {day(item.last_in_at)}</div>}
                </div>
                <Left item={item} />
                <div className="item-controls">
                  <Button className="small" aria-label={`ปรับสต็อก ${item.name}`} onClick={() => setOpen({ change: item })}>ปรับสต็อก</Button>
                  <Button kind="ghost" className="small" aria-label={`ประวัติ ${item.name}`} onClick={() => setOpen({ history: item })}>ประวัติ</Button>
                  <Button kind="ghost" icon="edit" className="small" aria-label={`แก้ไข ${item.name}`} onClick={() => setOpen({ edit: structuredClone(item) })}>แก้ไข</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {shown.length === 0 && (items.length ? (
        <div className="empty">
          <p className="muted">{group === 'low' && !wanted ? 'ไม่มีของที่ใกล้หมด' : 'ไม่พบของที่ตรงกับที่ค้นหา'}</p>
          <Button onClick={() => { setText(''); setGroup('all'); }}>แสดงทั้งหมด</Button>
        </div>
      ) : (
        <div className="empty">
          <p>ยังไม่มีของในสต็อก</p>
          <p className="muted">กด "เพิ่มของ" เพื่อใส่ของที่อยากนับ เช่น ปลาเป็นตัว เบียร์เป็นลังและขวด หรือพริกเป็นกรัม</p>
        </div>
      ))}
      {open?.edit && <StockEditor item={open.edit} dishes={menu.items} onClose={close} onSaved={refresh} onDelete={remove} onChangeAmount={(item) => setOpen({ change: item })} />}
      {open?.change && <StockChange item={open.change} onClose={close} onSaved={refresh} />}
      {open?.history && <StockHistory item={open.history} onClose={close} />}
    </>
  );
}
