import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, baht, timeAgo } from '../../api.js';
import { useNow } from '../../useNow.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { useAdmin } from '../Admin.jsx';
import SubTabs from './SubTabs.jsx';

const STATES = { free: 'ว่าง', busy: 'มีออเดอร์', waiter: 'เรียกพนักงาน', bill: 'ขอเช็คบิล' };
const CALL_ICONS = { bill: 'bill', waiter: 'bell' };

// What is going on at a table, the most urgent first.
function statesOf(table) {
  const calls = [table.bill_requested_at && 'bill', table.waiter_requested_at && 'waiter'].filter(Boolean);
  return calls.length ? calls : [table.order_count ? 'busy' : 'free'];
}

export default function TablesPage() {
  const { me, base, tables, requests, reload, acknowledge, openBill } = useAdmin();
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(null); // the id of the table whose "clear" waits for the server
  const now = useNow();

  // Asks for the numbers again: the dialog says exactly what gets cancelled.
  const clearTable = async (t) => {
    setBusy(t.id);
    try {
      const bill = await api(`/admin/tables/${t.id}/bill`);
      setBusy(null);
      const message = [
        bill.unserved > 0 && `มีออเดอร์ค้างในครัว ${bill.unserved} ออเดอร์ รวม ${baht(bill.unserved_total)} จะหายจากจอครัวทันที`,
        bill.order_count > 0
          ? `ออเดอร์ที่ยังไม่จ่ายทั้งหมด ${bill.order_count} ออเดอร์ รวม ${baht(bill.total)} จะถูกยกเลิก และไม่นับเป็นยอดขาย\n\nถ้าลูกค้าจ่ายเงินแล้ว ให้ใช้ปุ่ม "เช็คบิล" แทน`
          : 'โต๊ะนี้ไม่มีออเดอร์ค้างจ่าย ระบบจะปิดคำขอของโต๊ะและเริ่มรอบใหม่',
      ].filter(Boolean).join('\n\n');
      if (await confirmDialog(message, { title: `เคลียร์${t.name}?`, danger: true, okText: 'เคลียร์โต๊ะ' })) {
        setBusy(t.id);
        await api(`/admin/tables/${t.id}/clear`, { method: 'POST', body: { total: bill.total } });
        toast(`เคลียร์${t.name} แล้ว พร้อมรับลูกค้าใหม่`);
        await reload();
      }
    } catch (e) {
      alertDialog(e.message);
      reload();
    }
    setBusy(null);
  };

  const views = <SubTabs tab="tables" label="มุมมองโต๊ะ" />;
  if (!tables) return <>{views}<Loading><Skeleton className="table-grid" count={6} height={210} /></Loading></>;

  const count = (state) => tables.filter((t) => statesOf(t).includes(state)).length;
  const shown = tables
    .filter((t) => filter === 'all' || statesOf(t).includes(filter))
    .sort((a, b) => b.active - a.active); // closed tables last

  return (
    <>
      <h2 className="sr-only">สถานะโต๊ะ</h2>
      {views}
      <div className="chips" role="group" aria-label="กรองตามสถานะ">
        {[['all', 'ทั้งหมด', tables.length], ...Object.entries(STATES).map(([state, label]) => [state, label, count(state)])].map(([state, label, n]) => (
          <button key={state} className={`state-${state}`} aria-pressed={filter === state} onClick={() => setFilter(state)}>
            {label} <strong>{n}</strong>
          </button>
        ))}
      </div>

      {tables.length === 0 && <div className="empty"><p className="muted">ยังไม่มีโต๊ะ</p>{me.can.includes('menu') && <Link className="btn primary" to={`${base}/admin/tables/qr`}><Icon name="plus" />เพิ่มโต๊ะ</Link>}</div>}
      {tables.length > 0 && shown.length === 0 && <div className="empty"><p className="muted">ไม่มีโต๊ะที่ {STATES[filter]}</p></div>}
      <div className="table-grid">
        {shown.map((t) => {
          const states = statesOf(t);
          const open = requests.filter((r) => r.table_id === t.id); // calls nobody has acknowledged
          return (
            <article key={t.id} className={`card table-card state-${states[0]} ${t.active ? '' : 'closed'}`} aria-label={t.name}>
              <header>
                <h3>{t.name}</h3>
                <div className="state-tags">
                  {!t.active && <span className="tag">ปิดโต๊ะอยู่</span>}
                  {states.filter((s) => t.active || s !== 'free').map((s) => <span key={s} className={`tag state-${s}`}>{STATES[s]}</span>)}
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
                    <Icon name={CALL_ICONS[type]} />
                    <span className="grow">{timeAgo(t[`${type}_requested_at`], now)}ที่แล้ว</span>
                    {call ? <Button kind="ghost" className="small" onClick={() => acknowledge({ requests: [call] })}>รับทราบ</Button> : <span>รับทราบแล้ว</span>}
                  </div>
                );
              })}
              <div className="table-actions">
                <Button disabled={!t.order_count && !t.bill_requested_at} onClick={() => openBill(t)}>เช็คบิล</Button>
                {/* That would cancel what is not paid yet. */}
                {(me.can.includes('void') || !t.order_count) && <Button kind="ghost" loading={busy === t.id} onClick={() => clearTable(t)}>เคลียร์โต๊ะ</Button>}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
