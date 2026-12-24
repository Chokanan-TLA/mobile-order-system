import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, baht, clock, orderNumber, STATUS_LABEL, timeAgo } from '../api.js';
import { useAlertSound } from '../sound.js';
import { useLiveData } from '../useLiveData.js';
import { useNow } from '../useNow.js';
import Button from '../components/Button.jsx';
import { confirmDialog } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';
import Loading from '../components/Loading.jsx';
import Skeleton from '../components/Skeleton.jsx';
import SoundButton from '../components/SoundButton.jsx';
import ShopGate from '../components/ShopGate.jsx';
import ShopStrip from '../components/ShopStrip.jsx';

const COLUMNS = [
  { status: 'new', title: 'ออเดอร์ใหม่', next: 'preparing', action: 'เริ่มทำ', none: 'ไม่มีออเดอร์ใหม่' },
  { status: 'preparing', title: 'กำลังทำ', next: 'ready', action: 'ทำเสร็จ', none: 'ไม่มีรายการกำลังทำ' },
  { status: 'ready', title: 'พร้อมเสิร์ฟ', next: 'served', action: 'เสิร์ฟแล้ว', none: 'ไม่มีรายการพร้อมเสิร์ฟ' },
];
const LATE_MINUTES = 15;

export default function Kitchen() {
  return <ShopGate title="หน้าจอครัว (KDS)" app="kitchen">{(gate) => <Board {...gate} />}</ShopGate>;
}

function Board({ me, info, base, logout, expired }) {
  const lookOnly = me.read_only; // the server refuses changes as well
  // Others may only cancel what nobody has started on or paid for, like the server says.
  const mayCancel = (order) => me.can.includes('void') || !order.paid;
  const sound = useAlertSound('kitchen');
  const now = useNow();
  const [tab, setTab] = useState('new'); // the column shown on phones
  const { data: board, error, change } = useLiveData('/kitchen/live', 3000, {
    onData: ({ orders, requests }) => !lookOnly && sound.announce([...orders.map((o) => `order-${o.id}`), ...requests.map((r) => `call-${r.id}`)]),
    onSignedOut: expired,
  });

  const waiting = board?.orders.filter((o) => o.status === 'new').length;
  useEffect(() => {
    document.title = `${waiting ? `(${waiting}) ` : ''}ครัว`;
    return () => { document.title = 'Mobile Order'; };
  }, [waiting]);

  const move = (order, status) => change(
    (b) => ({
      ...b,
      orders: b.orders.map((o) => (o.id === order.id ? { ...o, status } : o)).filter((o) => COLUMNS.some((c) => c.status === o.status)),
    }),
    () => api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status } }),
    `ออเดอร์ ${orderNumber(order)} ${order.table_name}: ${STATUS_LABEL[status]}`,
  );
  const acknowledge = (request) => change(
    (b) => ({ ...b, requests: b.requests.filter((r) => r.id !== request.id) }),
    () => api(`/staff/requests/${request.id}`, { method: 'PATCH', body: {} }),
    `รับทราบ${request.table_name} แล้ว`,
  );
  const cancel = async (o) => {
    const message = o.paid
      ? `ลูกค้าจ่ายค่าออเดอร์นี้แล้ว (${baht(o.total)}) ถ้ายกเลิก ต้องคืนเงินให้ลูกค้าเอง ยอดขายในบิลจะไม่เปลี่ยน\n\nถ้าต้องการยกเลิกทั้งบิล ให้ทำที่ หลังร้าน > ยอดขาย > ประวัติบิล`
      : `ออเดอร์นี้ (${baht(o.total)}) จะหายจากจอครัวและไม่ถูกคิดเงิน`;
    const ok = await confirmDialog(message, { title: `ยกเลิกออเดอร์ ${orderNumber(o)} ของ${o.table_name}?`, danger: true, okText: 'ยกเลิกออเดอร์', cancelText: 'ไม่ยกเลิก' });
    if (ok) move(o, 'cancelled');
  };

  const inColumn = (status) => board?.orders.filter((o) => o.status === status) ?? [];
  return (
    <div className="kds">
      <header className="kds-header">
        {me.can.includes('bills') && <Link className="btn ghost" to={`${base}/admin`} aria-label="กลับหลังร้าน"><Icon name="back" /><span className="desktop-text">หลังร้าน</span></Link>}
        <h1 className="grow">ครัว<span className="desktop-text"> · Kitchen Display</span></h1>
        <div className="row gap">
          {!lookOnly && <SoundButton sound={sound} />}
          <Button kind="ghost" icon="logout" aria-label="ออกจากระบบ" onClick={logout}><span className="desktop-text">ออกจากระบบ</span></Button>
        </div>
      </header>
      {error && <div className="offline" role="alert">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...</div>}
      {me.viewing && <ShopStrip me={me} info={info} app="kitchen" />}
      {sound.waiting && !lookOnly && <div className="kds-hint">แตะหน้าจอหนึ่งครั้งเพื่อเปิดเสียงเตือน</div>}
      {board?.requests.length > 0 && (
        <div className="kds-requests">
          {board.requests.map((r) => (
            <div key={r.id} className={`kds-call call-${r.type}`}>
              <Icon name={r.type === 'bill' ? 'bill' : 'bell'} />
              <span className="grow">
                <strong>{r.table_name}</strong> {r.type === 'bill' ? 'ขอเช็คบิล' : 'เรียกพนักงาน'} <span className="alert-time">{timeAgo(r.created_at, now)}</span>
              </span>
              <Button className="small" disabled={lookOnly} onClick={() => acknowledge(r)}>รับทราบ</Button>
            </div>
          ))}
        </div>
      )}
      <nav className="kds-tabs" aria-label="สถานะออเดอร์">
        {COLUMNS.map((col) => (
          <button key={col.status} className={`st-${col.status} ${tab === col.status ? 'active' : ''}`} aria-pressed={tab === col.status} onClick={() => setTab(col.status)}>
            {col.title} <span className="count">{board ? inColumn(col.status).length : '–'}</span>
          </button>
        ))}
      </nav>
      {!board && <Loading><Skeleton className="kds-cols" count={3} height={320} /></Loading>}
      {board && (
        <fieldset disabled={lookOnly} className={`kds-cols show-${tab}`}>
          {COLUMNS.map((col) => {
            const orders = inColumn(col.status);
            return (
              <section key={col.status} className={`kds-col st-${col.status}`}>
                <h2>{col.title} <span className="count">{orders.length}</span></h2>
                {orders.map((o) => <Ticket key={o.id} order={o} column={col} now={now} onMove={move} onCancel={mayCancel(o) ? cancel : null} />)}
                {orders.length === 0 && <p className="muted center small">{col.none}</p>}
              </section>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

function Ticket({ order: o, column, now, onMove, onCancel }) {
  const late = column.status !== 'ready' && now - new Date(o.created_at).getTime() > LATE_MINUTES * 60_000;
  return (
    <article className={`ticket ${late ? 'late' : ''}`}>
      <div className="ticket-head">
        <strong className="ticket-table">{o.table_name}</strong>
        <span className="muted small">{orderNumber(o)} · {clock(o.created_at)} · {timeAgo(o.created_at, now)}</span>
      </div>
      {(o.paid || (o.acked && o.status === 'new')) && (
        <div className="ticket-tags">
          {o.paid && <span className="tag paid">จ่ายแล้ว</span>}
          {o.acked && o.status === 'new' && <span className="tag">หลังร้านรับทราบแล้ว</span>}
        </div>
      )}
      <ul className="plain ticket-items">
        {o.items.map((it) => (
          <li key={it.id}>
            <span className="qty">{it.qty}×</span> {it.name}
            {it.options.length > 0 && <div className="opts">{it.options.map((x) => x.choice).join(' · ')}</div>}
            {it.note && <div className="note"><Icon name="warning" size={16} />{it.note}</div>}
          </li>
        ))}
      </ul>
      {o.note && <div className="note"><Icon name="warning" size={16} />หมายเหตุ: {o.note}</div>}
      <div className="ticket-actions">
        <span className="muted small">{baht(o.total)}</span>
        {column.status === 'new' && onCancel && <Button kind="ghost" onClick={() => onCancel(o)}>ยกเลิก</Button>}
        <Button onClick={() => onMove(o, column.next)}>{column.action}</Button>
      </div>
    </article>
  );
}
