import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, baht, clock, STATUS_LABEL, timeAgo } from '../api.js';
import { useAlertSound } from '../sound.js';
import { useLiveData } from '../useLiveData.js';
import { useNow } from '../useNow.js';
import { confirmDialog } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';
import SoundButton from '../components/SoundButton.jsx';
import StaffGate from '../components/StaffGate.jsx';

const COLUMNS = [
  { status: 'new', title: 'ออเดอร์ใหม่', next: 'preparing', action: 'เริ่มทำ' },
  { status: 'preparing', title: 'กำลังทำ', next: 'ready', action: 'ทำเสร็จ' },
  { status: 'ready', title: 'พร้อมเสิร์ฟ', next: 'served', action: 'เสิร์ฟแล้ว' },
];

export default function Kitchen() {
  return <StaffGate title="หน้าจอครัว (KDS)">{({ logout }) => <Board logout={logout} />}</StaffGate>;
}

function Board({ logout }) {
  const sound = useAlertSound('kitchen');
  const now = useNow();
  const [tab, setTab] = useState('new'); // the column shown on phones
  const { data: { orders, requests }, offline, change } = useLiveData('/kitchen/live', 3000, {
    initial: { orders: [], requests: [] },
    onData: (board) => sound.announce([...board.orders.map((o) => `order-${o.id}`), ...board.requests.map((r) => `call-${r.id}`)]),
    onSignedOut: logout,
  });

  const move = (order, status) => change(
    (board) => ({
      ...board,
      orders: board.orders.map((o) => (o.id === order.id ? { ...o, status } : o)).filter((o) => COLUMNS.some((c) => c.status === o.status)),
    }),
    () => api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status }, staff: true }),
  );
  const acknowledge = (request) => change(
    (board) => ({ ...board, requests: board.requests.filter((r) => r.id !== request.id) }),
    () => api(`/staff/requests/${request.id}`, { method: 'PATCH', body: {}, staff: true }),
  );
  const cancel = async (o) => {
    const message = o.paid
      ? `ลูกค้าจ่ายค่าออเดอร์นี้แล้ว (${baht(o.total)}) ถ้ายกเลิก ต้องคืนเงินให้ลูกค้าเอง ยอดขายในบิลจะไม่เปลี่ยน\n\nถ้าต้องการยกเลิกทั้งบิล ให้ทำที่ หลังร้าน > ยอดขาย > ประวัติบิล`
      : `ออเดอร์นี้ (${baht(o.total)}) จะหายจากจอครัวและไม่ถูกคิดเงิน`;
    const ok = await confirmDialog(message, { title: `ยกเลิกออเดอร์ #${o.id} ของ${o.table_name}?`, danger: true, okText: 'ยกเลิกออเดอร์', cancelText: 'ไม่ยกเลิก' });
    if (ok) move(o, 'cancelled');
  };

  return (
    <div className="kds">
      <header className="kds-header">
        <Link className="btn ghost light" to="/admin" aria-label="กลับหลังร้าน"><Icon name="back" /><span className="desktop-text">หลังร้าน</span></Link>
        <h1 className="grow">ครัว<span className="desktop-text"> · Kitchen Display</span></h1>
        <div className="row gap">
          <SoundButton sound={sound} className="light" />
          <button className="btn ghost light" aria-label="ออกจากระบบ" onClick={logout}><Icon name="logout" /><span className="desktop-text">ออกจากระบบ</span></button>
        </div>
      </header>
      {offline && <div className="kds-error" role="alert">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...</div>}
      {sound.waiting && <div className="kds-hint">แตะหน้าจอหนึ่งครั้งเพื่อเปิดเสียงเตือน</div>}
      {requests.length > 0 && (
        <div className="kds-requests">
          {requests.map((r) => (
            <div key={r.id} className={`kds-call call-${r.type}`}>
              <span className="grow">
                {r.type === 'bill' ? '🧾' : '🔔'} <strong>{r.table_name}</strong> {r.type === 'bill' ? 'ขอเช็คบิล' : 'เรียกพนักงาน'} <span className="alert-time">{timeAgo(r.created_at, now)}</span>
              </span>
              <button className="btn primary small" onClick={() => acknowledge(r)}>รับทราบ</button>
            </div>
          ))}
        </div>
      )}
      <nav className="kds-tabs" aria-label="สถานะออเดอร์">
        {COLUMNS.map((col) => (
          <button key={col.status} className={`t-${col.status} ${tab === col.status ? 'active' : ''}`} aria-pressed={tab === col.status} onClick={() => setTab(col.status)}>
            {col.title} <span className="count">{orders.filter((o) => o.status === col.status).length}</span>
          </button>
        ))}
      </nav>
      <div className={`kds-cols show-${tab}`}>
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => o.status === col.status);
          return (
            <section key={col.status} className={`kds-col c-${col.status}`}>
              <h2>{col.title} <span className="count">{list.length}</span></h2>
              {list.map((o) => {
                const mins = (now - new Date(o.created_at).getTime()) / 60000;
                return (
                  <article key={o.id} className={`ticket ${mins > 15 && col.status !== 'ready' ? 'late' : ''}`}>
                    <div className="ticket-head">
                      <strong className="ticket-table">
                        {o.table_name}
                        {o.paid && <span className="ticket-tag paid">จ่ายแล้ว</span>}
                        {o.acked && o.status === 'new' && <span className="ticket-tag">หลังร้านรับทราบแล้ว</span>}
                      </strong>
                      <span className="muted small">#{o.id} · {clock(o.created_at)} · {timeAgo(o.created_at, now)}</span>
                    </div>
                    <ul className="plain ticket-items">
                      {o.items.map((it) => (
                        <li key={it.id}>
                          <span className="qty">{it.qty}×</span> {it.name}
                          {it.options.length > 0 && <div className="opts">{it.options.map((x) => x.choice).join(' · ')}</div>}
                          {it.note && <div className="note">⚠ {it.note}</div>}
                        </li>
                      ))}
                    </ul>
                    {o.note && <div className="note">หมายเหตุ: {o.note}</div>}
                    <div className="ticket-actions">
                      <span className="muted small">{baht(o.total)}</span>
                      {col.status === 'new' && (
                        <button className="btn ghost danger" onClick={() => cancel(o)}>ยกเลิก</button>
                      )}
                      <button className="btn primary" onClick={() => move(o, col.next)}>{col.action}</button>
                    </div>
                  </article>
                );
              })}
              {list.length === 0 && <p className="muted center small">ไม่มี{STATUS_LABEL[col.status] === 'รับออเดอร์แล้ว' ? 'ออเดอร์ใหม่' : `รายการ${col.title}`}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
