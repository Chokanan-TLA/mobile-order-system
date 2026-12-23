import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, baht, timeAgo } from '../../api.js';
import { useNow } from '../../useNow.js';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import { toast } from '../../components/Toast.jsx';
import { useAdmin } from '../Admin.jsx';
import SubTabs, { TABLE_VIEWS } from './SubTabs.jsx';

const STATES = { free: 'ว่าง', busy: 'มีออเดอร์', waiter: 'เรียกพนักงาน', bill: 'ขอเช็คบิล' };

// What is going on at a table, the most urgent first.
function statesOf(table) {
  const calls = [table.bill_requested_at && 'bill', table.waiter_requested_at && 'waiter'].filter(Boolean);
  return calls.length ? calls : [table.order_count ? 'busy' : 'free'];
}

export default function TablesPage() {
  const { tables, requests, reload, acknowledge, openBill } = useAdmin();
  const [filter, setFilter] = useState('all');
  const now = useNow();
  if (!tables) return <Loading />;

  // Asks for the numbers again: the dialog says exactly what gets cancelled.
  const clearTable = async (t) => {
    try {
      const bill = await api(`/admin/tables/${t.id}/bill`, { staff: true });
      const message = [
        bill.unserved > 0 && `มีออเดอร์ค้างในครัว ${bill.unserved} ออเดอร์ รวม ${baht(bill.unserved_total)} จะหายจากจอครัวทันที`,
        bill.order_count > 0
          ? `ออเดอร์ที่ยังไม่จ่ายทั้งหมด ${bill.order_count} ออเดอร์ รวม ${baht(bill.total)} จะถูกยกเลิก และไม่นับเป็นยอดขาย\n\nถ้าลูกค้าจ่ายเงินแล้ว ให้ใช้ปุ่ม "เช็คบิล" แทน`
          : 'โต๊ะนี้ไม่มีออเดอร์ค้างจ่าย ระบบจะปิดคำขอของโต๊ะและเริ่มรอบใหม่',
      ].filter(Boolean).join('\n\n');
      if (!(await confirmDialog(message, { title: `เคลียร์${t.name}?`, danger: true, okText: 'เคลียร์โต๊ะ' }))) return;
      await api(`/admin/tables/${t.id}/clear`, { method: 'POST', body: { total: bill.total }, staff: true });
      toast(`เคลียร์${t.name}แล้ว พร้อมรับลูกค้าใหม่`);
    } catch (e) {
      alertDialog(e.message);
    }
    reload();
  };

  const count = (state) => tables.filter((t) => statesOf(t).includes(state)).length;
  const shown = tables
    .filter((t) => filter === 'all' || statesOf(t).includes(filter))
    .sort((a, b) => b.active - a.active); // closed tables last

  return (
    <>
      <h2 className="sr-only">สถานะโต๊ะ</h2>
      <SubTabs views={TABLE_VIEWS} label="มุมมองโต๊ะ" />
      <div className="filter-chips" role="group" aria-label="กรองตามสถานะ">
        {[['all', 'ทั้งหมด', tables.length], ...Object.entries(STATES).map(([state, label]) => [state, label, count(state)])].map(([state, label, n]) => (
          <button key={state} className={`state-${state}`} aria-pressed={filter === state} onClick={() => setFilter(state)}>
            {label} <strong>{n}</strong>
          </button>
        ))}
      </div>

      {tables.length === 0 && <div className="empty"><p className="muted">ยังไม่มีโต๊ะ</p><Link className="btn primary" to="/admin/tables/qr">เพิ่มโต๊ะ</Link></div>}
      {tables.length > 0 && shown.length === 0 && <div className="empty"><p className="muted">ไม่มีโต๊ะที่ {STATES[filter]}</p></div>}
      <div className="table-grid">
        {shown.map((t) => {
          const states = statesOf(t);
          const open = requests.filter((r) => r.table_id === t.id); // calls nobody has acknowledged
          return (
            <article key={t.id} className={`table-card state-${states[0]} ${t.active ? '' : 'closed'}`} aria-label={t.name}>
              <header>
                <h3>{t.name}</h3>
                <div className="state-badges">
                  {!t.active && <span className="state-badge">ปิดโต๊ะอยู่</span>}
                  {states.filter((s) => t.active || s !== 'free').map((s) => <span key={s} className={`state-badge state-${s}`}>{STATES[s]}</span>)}
                </div>
              </header>
              <div className="table-amount">{t.order_count ? baht(t.bill_total) : '—'}</div>
              <div className="muted small">
                {t.order_count ? `${t.order_count} ออเดอร์${t.kitchen_count ? ` · ยังไม่เสิร์ฟ ${t.kitchen_count}` : ' · เสิร์ฟครบแล้ว'}` : 'ยังไม่มีออเดอร์'}
                {t.seated_at && <div>นั่งมา {timeAgo(t.seated_at, now)}</div>}
              </div>
              {['bill', 'waiter'].filter((type) => states.includes(type)).map((type) => {
                const call = open.find((r) => r.type === type);
                return (
                  <div key={type} className="table-call">
                    <span className="grow">{type === 'bill' ? '🧾' : '🔔'} {timeAgo(t[`${type}_requested_at`], now)}ที่แล้ว</span>
                    {call ? <button className="btn ghost small" onClick={() => acknowledge({ requests: [call] })}>รับทราบ</button> : <span className="small">รับทราบแล้ว</span>}
                  </div>
                );
              })}
              <div className="table-actions">
                <button className={`btn ${t.bill_requested_at ? 'primary' : 'ghost'}`} disabled={!t.order_count && !t.bill_requested_at} onClick={() => openBill(t)}>เช็คบิล</button>
                <button className="btn ghost" onClick={() => clearTable(t)}>เคลียร์โต๊ะ</button>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
