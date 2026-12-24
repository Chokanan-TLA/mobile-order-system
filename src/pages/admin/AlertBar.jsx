import { useState } from 'react';
import { baht, timeAgo } from '../../api.js';
import { useNow } from '../../useNow.js';

const quantity = (order) => order.items.reduce((sum, i) => sum + i.qty, 0);

// What needs attention right now, under the header of every back office page:
// bill requests first, then calls, then new orders. It shows only the most
// urgent one until it is opened, so it never pushes the page out of view.
export default function AlertBar({ requests, orders, onBill, onAcknowledge }) {
  const [open, setOpen] = useState(false);
  const now = useNow();

  const callAlerts = (type, icon, text) => requests.filter((r) => r.type === type).map((r) => ({
    id: `call-${r.id}`, type, icon, text, at: r.created_at, table: r.table_name, tableId: r.table_id, seen: { requests: [r] },
  }));
  const alerts = [
    ...callAlerts('bill', '🧾', 'ขอเช็คบิล'),
    ...callAlerts('waiter', '🔔', 'เรียกพนักงาน'),
    ...orders.map((o) => ({
      id: `order-${o.id}`, type: 'order', icon: '🍽️', text: `สั่งใหม่ ${quantity(o)} รายการ ${baht(o.total)}`, at: o.created_at, table: o.table_name, seen: { orders: [o] },
    })),
  ];
  const hidden = alerts.length - 1;

  return (
    <>
      <div className="sr-only" role="status">{alerts.length > 0 && `มีแจ้งเตือน ${alerts.length} รายการ`}</div>
      {alerts.length > 0 && (
        <section className={`alerts ${open ? 'open' : ''}`} aria-label="แจ้งเตือน">
          <ul className="plain">
            {(open ? alerts : alerts.slice(0, 1)).map((a) => (
              <li key={a.id} className={`alert alert-${a.type}`}>
                <span className="grow">
                  <span aria-hidden="true">{a.icon}</span> <strong>{a.table}</strong> {a.text} <span className="alert-time">{timeAgo(a.at, now)}</span>
                </span>
                {a.type === 'bill' && <button className="btn primary small" onClick={() => onBill(a.tableId)}>เช็คบิล</button>}
                <button className="btn ghost small" onClick={() => onAcknowledge(a.seen)}>รับทราบ</button>
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <div className="alert-more">
              <button className="btn ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'ย่อแจ้งเตือน' : `ดูอีก ${hidden} รายการ`}</button>
              {open && orders.length > 1 && (
                <button className="btn ghost small" onClick={() => onAcknowledge({ orders })}>รับทราบออเดอร์ใหม่ทั้งหมด ({orders.length})</button>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
