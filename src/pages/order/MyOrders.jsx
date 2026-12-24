import { baht, clock, orderNumber, STATUS_LABEL } from '../../api.js';
import { sumMoney } from '../../../shared/money.js';

// What this table ordered so far, and how far the kitchen is.
export default function MyOrders({ orders }) {
  const total = sumMoney(orders.filter((o) => o.status !== 'cancelled').map((o) => o.total));
  return (
    <main className="orders-view">
      {orders.length === 0 && <p className="muted center">ยังไม่มีออเดอร์</p>}
      {orders.map((o) => (
        <div key={o.id} className="card order-card">
          <div className="row between">
            <strong>ออเดอร์ {orderNumber(o)}</strong>
            <span className={`tag s-${o.status}`}>{STATUS_LABEL[o.status]}</span>
          </div>
          <div className="muted small">สั่งเมื่อ {clock(o.created_at)}</div>
          <ul className="plain">
            {o.items.map((it) => (
              <li key={it.id} className="row between">
                <span>
                  {it.qty}× {it.name}{it.options.length > 0 && <span className="muted small"> ({it.options.map((x) => x.choice).join(', ')})</span>}
                  {it.note && <span className="my-note">หมายเหตุ: {it.note}</span>}
                </span>
                <span>{baht(it.line_total)}</span>
              </li>
            ))}
          </ul>
          {o.note && <span className="my-note">หมายเหตุ: {o.note}</span>}
        </div>
      ))}
      {orders.length > 0 && (
        <div className="card bill-total row between"><span>ยอดรวมทั้งโต๊ะ</span><strong>{baht(total)}</strong></div>
      )}
      <p className="muted small center">สถานะอัปเดตอัตโนมัติ · ชำระเงินที่แคชเชียร์</p>
    </main>
  );
}
