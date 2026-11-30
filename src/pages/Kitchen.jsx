import { useEffect, useRef, useState } from 'react';
import { api, baht, timeAgo, clock, STATUS_LABEL } from '../api.js';
import { usePolling } from '../usePolling.js';
import StaffGate from '../components/StaffGate.jsx';

const COLUMNS = [
  { status: 'new', title: 'ออเดอร์ใหม่', next: 'preparing', action: 'เริ่มทำ' },
  { status: 'preparing', title: 'กำลังทำ', next: 'ready', action: 'ทำเสร็จ' },
  { status: 'ready', title: 'พร้อมเสิร์ฟ', next: 'served', action: 'เสิร์ฟแล้ว' },
];

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* audio not allowed yet */ }
}

export default function Kitchen() {
  return <StaffGate title="หน้าจอครัว (KDS)">{({ logout }) => <Board logout={logout} />}</StaffGate>;
}

function Board({ logout }) {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [sound, setSound] = useState(true);
  const seen = useRef(null);

  usePolling(async () => {
    try {
      const list = await api('/kitchen/orders', { staff: true });
      const ids = new Set(list.map((o) => o.id));
      if (seen.current && sound && list.some((o) => o.status === 'new' && !seen.current.has(o.id))) beep();
      seen.current = ids;
      setOrders(list);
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
      alert(e.message);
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
                      <strong className="ticket-table">{o.table_name}</strong>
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
                          <button className="btn ghost danger" onClick={() => confirm(`ยกเลิกออเดอร์ #${o.id}?`) && move(o, 'cancelled')}>ยกเลิก</button>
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
