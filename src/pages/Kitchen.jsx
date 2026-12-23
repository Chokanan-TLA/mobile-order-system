import { useEffect, useRef, useState } from 'react';
import { api, baht, timeAgo, clock, STATUS_LABEL, beep } from '../api.js';
import { usePolling } from '../usePolling.js';
import StaffGate from '../components/StaffGate.jsx';
import { alertDialog, confirmDialog } from '../components/Dialog.jsx';

const COLUMNS = [
  { status: 'new', title: 'ออเดอร์ใหม่', next: 'preparing', action: 'เริ่มทำ' },
  { status: 'preparing', title: 'กำลังทำ', next: 'ready', action: 'ทำเสร็จ' },
  { status: 'ready', title: 'พร้อมเสิร์ฟ', next: 'served', action: 'เสิร์ฟแล้ว' },
];

export default function Kitchen() {
  return <StaffGate title="หน้าจอครัว (KDS)">{({ logout }) => <Board logout={logout} />}</StaffGate>;
}

function Board({ logout }) {
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [sound, setSound] = useState(true);
  const seen = useRef(null);
  const seenReq = useRef(null);

  usePolling(async () => {
    try {
      const [list, reqs] = await Promise.all([
        api('/kitchen/orders', { staff: true }),
        api('/staff/requests', { staff: true }),
      ]);
      const ids = new Set(list.map((o) => o.id));
      const reqIds = new Set(reqs.map((r) => r.id));
      const newOrder = seen.current && list.some((o) => o.status === 'new' && !seen.current.has(o.id));
      const newReq = seenReq.current && reqs.some((r) => !seenReq.current.has(r.id));
      if (sound && (newOrder || newReq)) beep();
      seen.current = ids;
      seenReq.current = reqIds;
      setOrders(list);
      setRequests(reqs);
      setError('');
    } catch (e) {
      setError(e.status === 401 ? 'PIN หมดอายุ กรุณาเข้าสู่ระบบใหม่' : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...');
      if (e.status === 401) logout();
    }
  }, 3000, [sound]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const move = async (order, status) => {
    setOrders((os) => os.map((o) => (o.id === order.id ? { ...o, status } : o)).filter((o) => ['new', 'preparing', 'ready'].includes(o.status)));
    try {
      await api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status }, staff: true });
    } catch (e) {
      alertDialog(e.message);
    }
  };

  const cancel = async (o) => {
    const message = o.paid
      ? `ลูกค้าจ่ายค่าออเดอร์นี้แล้ว (${baht(o.total)}) ถ้ายกเลิก ต้องคืนเงินให้ลูกค้าเอง ยอดขายในบิลจะไม่เปลี่ยน`
      : `ออเดอร์นี้ (${baht(o.total)}) จะหายจากจอครัวและไม่ถูกคิดเงิน`;
    const ok = await confirmDialog(message, { title: `ยกเลิกออเดอร์ #${o.id} ของ${o.table_name}?`, danger: true, okText: 'ยกเลิกออเดอร์', cancelText: 'ไม่ยกเลิก' });
    if (ok) move(o, 'cancelled');
  };

  const ackRequest = async (r) => {
    setRequests((rs) => rs.filter((x) => x.id !== r.id));
    try {
      await api(`/staff/requests/${r.id}`, { method: 'PATCH', body: {}, staff: true });
    } catch (e) {
      alertDialog(e.message);
    }
  };

  return (
    <div className="kds">
      <header className="kds-header">
        <h1>ครัว · Kitchen Display</h1>
        <div className="row gap">
          {error && <span className="error">{error}</span>}
          <label className="row gap small"><input type="checkbox" checked={sound} onChange={(e) => { setSound(e.target.checked); if (e.target.checked) beep(); }} /> เสียงแจ้งเตือน</label>
          <button className="btn ghost light" onClick={logout}>ออกจากระบบ</button>
        </div>
      </header>
      {requests.length > 0 && (
        <div className="kds-requests">
          {requests.map((r) => (
            <div key={r.id} className={`req req-${r.type}`}>
              <span>{r.type === 'bill' ? '🧾' : '🔔'} <strong>{r.table_name}</strong> {r.type === 'bill' ? 'ขอเช็คบิล' : 'เรียกพนักงาน'}</span>
              <span className="small">{timeAgo(r.created_at, now)}</span>
              <button className="btn primary small" onClick={() => ackRequest(r)}>รับทราบ</button>
            </div>
          ))}
        </div>
      )}
      <div className="kds-cols">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => o.status === col.status);
          return (
            <section key={col.status} className={`kds-col c-${col.status}`}>
              <h2>{col.title} <span className="count">{list.length}</span></h2>
              {list.map((o) => {
                const mins = (now - new Date(o.created_at).getTime()) / 60000;
                return (
                  <article key={o.id} className={`ticket ${mins > 15 && col.status !== 'ready' ? 'late' : ''}`}>
                    <div className="row between">
                      <strong className="ticket-table">{o.table_name}{o.paid && <span className="paid-tag">จ่ายแล้ว</span>}</strong>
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
                    <div className="row between ticket-actions">
                      <span className="muted small">{baht(o.total)}</span>
                      <div className="row gap">
                        {col.status === 'new' && (
                          <button className="btn ghost danger" onClick={() => cancel(o)}>ยกเลิก</button>
                        )}
                        <button className="btn primary" onClick={() => move(o, col.next)}>{col.action}</button>
                      </div>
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
