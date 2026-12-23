import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, baht, STATUS_LABEL, clock } from '../api.js';
import { usePolling } from '../usePolling.js';
import MenuImage from '../components/MenuImage.jsx';
import PromptPayQR from '../components/PromptPayQR.jsx';
import Modal from '../components/Modal.jsx';
import { alertDialog } from '../components/Dialog.jsx';
import { toast } from '../components/Toast.jsx';
import { sumMoney } from '../../shared/money.js';

const lineUnit = (item, choices) =>
  sumMoney([item.price, ...item.options.flatMap((g, gi) => (choices[gi] || []).map((ci) => g.choices[ci]?.price || 0))]);

const describe = (item, choices) =>
  item.options.flatMap((g, gi) => (choices[gi] || []).map((ci) => g.choices[ci]?.name)).filter(Boolean);

// Why a line in the cart can no longer be ordered, or '' when it still can.
// The menu may have changed since the customer put it there.
function problemWith(line, item) {
  if (!item) return 'ไม่มีเมนูนี้แล้ว';
  if (!item.available) return 'หมดแล้ว';
  const changed = line.picked && line.picked.join() !== describe(item, line.choices).join();
  const incomplete = item.options.some((g, gi) => g.required && !line.choices[gi]?.length);
  return changed || incomplete ? 'ตัวเลือกของเมนูนี้เปลี่ยนไป กรุณาลบแล้วเลือกใหม่' : '';
}

export default function Order() {
  const { token } = useParams();
  const cartKey = `cart:${token}`;
  const [table, setTable] = useState(null);
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [activeCat, setActiveCat] = useState(null);
  const [picking, setPicking] = useState(null); // menu item being configured
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem(cartKey)) || []; } catch { return []; }
  });
  const [view, setView] = useState('menu'); // menu | cart | orders | bill
  const [bill, setBill] = useState(null);
  const [billSent, setBillSent] = useState(false); // "bill requested" popup
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [sending, setSending] = useState(false);
  const sectionRefs = useRef({});

  useEffect(() => {
    Promise.all([api(`/tables/${token}`), api('/menu')])
      .then(([t, m]) => { setTable(t); setMenu(m); setActiveCat(m.categories[0]?.id ?? null); })
      .catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => localStorage.setItem(cartKey, JSON.stringify(cart)), [cart, cartKey]);

  usePolling(async () => {
    if (!table) return;
    const [o, r] = await Promise.all([api(`/tables/${token}/orders`), api(`/tables/${token}/requests`)]);
    setOrders(o);
    setRequests(r);
    // Keep an open bill current (new orders, or staff closed the bill).
    if (view === 'bill') setBill(await api(`/tables/${token}/bill`));
  }, 4000, [table, token]);

  // Dishes sell out while a customer is choosing.
  const refreshMenu = () => api('/menu').then(setMenu).catch(() => {});
  usePolling(refreshMenu, 30_000, [token]);

  const itemsById = useMemo(() => new Map((menu?.items || []).map((i) => [i.id, i])), [menu]);
  const cartLines = cart
    .map((l) => ({ ...l, item: itemsById.get(l.menuItemId) }))
    .map((l) => ({ ...l, problem: problemWith(l, l.item) }));
  const blocked = cartLines.some((l) => l.problem);
  const cartCount = cartLines.reduce((s, l) => s + l.qty, 0);
  const cartTotal = sumMoney(cartLines.map((l) => (l.problem ? 0 : lineUnit(l.item, l.choices) * l.qty)));
  const activeOrders = orders.filter((o) => !['served', 'cancelled'].includes(o.status)).length;
  const billTotal = sumMoney(orders.filter((o) => o.status !== 'cancelled').map((o) => o.total));

  if (error) return <div className="center-msg"><h2>ขออภัย</h2><p>{error}</p><p className="muted">กรุณาสแกน QR Code ที่โต๊ะอีกครั้ง หรือแจ้งพนักงาน</p></div>;
  if (!menu || !table) return <div className="center-msg"><div className="spinner" /></div>;

  const addToCart = (line) => {
    const item = itemsById.get(line.menuItemId);
    // The names show which dish it was, and whether its options changed since.
    const seen = { name: item.name, picked: describe(item, line.choices) };
    setCart((c) => [...c, { ...line, ...seen, key: crypto.randomUUID?.() ?? String(Math.random()) }]);
    setPicking(null);
    toast(`เพิ่ม ${item.name} ลงตะกร้าแล้ว`);
  };
  const setQty = (key, qty) => setCart((c) => (qty <= 0 ? c.filter((l) => l.key !== key) : c.map((l) => (l.key === key ? { ...l, qty } : l))));

  const submit = async () => {
    setSending(true);
    try {
      await api('/orders', {
        method: 'POST',
        body: {
          tableToken: token,
          items: cartLines.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty, choices: l.choices, note: l.note })),
        },
      });
      setCart([]);
      setOrders(await api(`/tables/${token}/orders`));
      setView('orders');
      toast('ส่งออเดอร์เข้าครัวแล้ว');
    } catch (e) {
      alertDialog(e.message);
      refreshMenu();
    } finally {
      setSending(false);
    }
  };

  const pending = (type) => requests.some((r) => r.type === type);
  const billOnItsWay = requests.some((r) => r.type === 'bill' && r.status === 'done'); // staff have seen it
  const callStaff = async (type) => {
    if (pending(type)) return;
    try {
      const r = await api(`/tables/${token}/requests`, { method: 'POST', body: { type } });
      setRequests((rs) => (rs.some((x) => x.id === r.id) ? rs : [...rs, r]));
      if (type === 'bill') setBillSent(true);
      else toast('เรียกพนักงานแล้ว กรุณารอสักครู่');
    } catch (e) {
      alertDialog(e.message);
    }
  };
  const openCart = () => {
    setView('cart');
    refreshMenu();
  };
  // Show the bill so the customer can check it before asking for it.
  const openBill = async () => {
    setBill(null);
    setView('bill');
    try { setBill(await api(`/tables/${token}/bill`)); } catch (e) { alertDialog(e.message); setView('menu'); }
  };

  const scrollTo = (catId) => {
    setActiveCat(catId);
    sectionRefs.current[catId]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const grouped = [
    ...menu.categories.map((c) => ({ ...c, items: menu.items.filter((i) => i.category_id === c.id) })),
    { id: 'other', name: 'อื่นๆ', items: menu.items.filter((i) => !menu.categories.some((c) => c.id === i.category_id)) },
  ].filter((c) => c.items.length);

  return (
    <div className="customer">
      <header className="c-header">
        <div>
          <div className="muted small">ยินดีต้อนรับ</div>
          <h1>{table.name}</h1>
        </div>
        <button className="btn ghost" onClick={() => setView(view === 'orders' ? 'menu' : 'orders')}>
          {view === 'orders' ? 'ดูเมนู' : `ออเดอร์ของฉัน${activeOrders ? ` (${activeOrders})` : ''}`}
        </button>
      </header>

      <div className="service-strip">
        <button className={pending('waiter') ? 'waiting' : ''} onClick={() => callStaff('waiter')}>
          🔔 {pending('waiter') ? 'เรียกแล้ว รอสักครู่' : 'เรียกพนักงาน'}
        </button>
        <button className={pending('bill') ? 'waiting' : ''} onClick={openBill}>
          🧾 {pending('bill') ? 'แจ้งเช็คบิลแล้ว' : 'ขอเช็คบิล'}
        </button>
      </div>

      {view !== 'orders' && (
        <>
          <nav className="cat-tabs">
            {grouped.map((c) => (
              <button key={c.id} className={activeCat === c.id ? 'active' : ''} aria-current={activeCat === c.id || undefined} onClick={() => scrollTo(c.id)}>{c.name}</button>
            ))}
          </nav>
          <main className="menu-list">
            {grouped.map((c) => (
              <section key={c.id} ref={(el) => (sectionRefs.current[c.id] = el)}>
                <h2>{c.name}</h2>
                <div className="menu-grid">
                {c.items.map((item) => (
                  <button key={item.id} className={`menu-card ${item.available ? '' : 'soldout'}`} disabled={!item.available} onClick={() => setPicking(item)}>
                    <MenuImage src={item.image_url} name={item.name} />
                    <div className="menu-info">
                      <div className="menu-name">{item.name}</div>
                      {item.description && <div className="muted small clamp">{item.description}</div>}
                      <div className="menu-price">{item.available ? baht(item.price) : 'หมดชั่วคราว'}</div>
                    </div>
                    {item.available && <span className="add-btn" aria-hidden="true">+</span>}
                  </button>
                ))}
                </div>
              </section>
            ))}
          </main>
        </>
      )}

      {view === 'orders' && (
        <main className="orders-view">
          {orders.length === 0 && <p className="muted center">ยังไม่มีออเดอร์</p>}
          {orders.map((o) => (
            <div key={o.id} className="order-card">
              <div className="row between">
                <strong>ออเดอร์ #{o.id}</strong>
                <span className={`status s-${o.status}`}>{STATUS_LABEL[o.status]}</span>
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
            <div className="bill-total row between"><span>ยอดรวมทั้งโต๊ะ</span><strong>{baht(billTotal)}</strong></div>
          )}
          <p className="muted small center">สถานะอัปเดตอัตโนมัติ · ชำระเงินที่แคชเชียร์</p>
        </main>
      )}

      {cartCount > 0 && view !== 'cart' && (
        <div className="cart-bar">
          <button className="btn primary block" onClick={openCart}>
            <span className="badge">{cartCount}</span> ดูตะกร้า <span className="push">{baht(cartTotal)}</span>
          </button>
        </div>
      )}

      {view === 'cart' && (
        <Modal
          title="ตะกร้าของฉัน"
          onClose={() => setView('menu')}
          footer={(
            <button type="button" className="btn primary block" disabled={!cartLines.length || blocked || sending} onClick={submit}>
              {sending ? 'กำลังส่ง...' : blocked ? 'ลบรายการที่สั่งไม่ได้ออกก่อน' : 'ยืนยันสั่งอาหาร'}
            </button>
          )}
        >
          {cartLines.length === 0 && <p className="muted">ตะกร้าว่าง</p>}
          {cartLines.map((l) => (
            <div key={l.key} className={`cart-line ${l.problem ? 'blocked' : ''}`}>
              <div className="grow">
                <div className="cart-name">{l.item?.name ?? l.name ?? 'เมนูที่เลิกขายแล้ว'}</div>
                <div className="muted small">
                  {(l.picked ?? describe(l.item ?? { options: [] }, l.choices)).join(', ')}{l.note && ` · หมายเหตุ: ${l.note}`}
                </div>
                {l.problem ? <div className="cart-problem">{l.problem}</div> : <div className="small">{baht(lineUnit(l.item, l.choices) * l.qty)}</div>}
              </div>
              {l.problem
                ? <button type="button" className="btn ghost danger" aria-label={`ลบ ${l.item?.name ?? l.name ?? ''} ออกจากตะกร้า`} onClick={() => setQty(l.key, 0)}>ลบ</button>
                : <Stepper value={l.qty} onChange={(q) => setQty(l.key, q)} />}
            </div>
          ))}
          <div className="row between total"><span>รวม</span><strong>{baht(cartTotal)}</strong></div>
        </Modal>
      )}

      {view === 'bill' && (
        <Modal
          title={`บิลค่าอาหาร · ${table.name}`}
          onClose={() => setView('menu')}
          footer={pending('bill')
            ? <button type="button" className="btn ghost block" onClick={() => setView('menu')}>กลับไปที่เมนู</button>
            : <button type="button" className="btn primary block" disabled={!bill?.items.length} onClick={() => callStaff('bill')}>ยืนยันเรียกเช็คบิล</button>}
        >
            {!bill && <div className="spinner" />}
            {bill && (
              <>
                {pending('bill') && (
                  <div className="bill-banner">
                    🧾 {billOnItsWay ? 'พนักงานรับทราบแล้ว กำลังมาเช็คบิลที่โต๊ะ' : 'เรียกเช็คบิลแล้ว กรุณารอพนักงานสักครู่ หรือติดต่อเคาน์เตอร์'}
                  </div>
                )}
                <div className="muted small">รายการอาหารที่สั่ง ({bill.items.reduce((s, l) => s + l.qty, 0)}) · กรุณาตรวจสอบรายการก่อนเรียกเช็คบิล</div>
                {bill.items.length === 0 && <p className="muted center">ยังไม่มีรายการอาหาร</p>}
                <ul className="plain bill-lines">
                  {bill.items.map((l, i) => (
                    <li key={i}>
                      <span className="qty">{l.qty}×</span>
                      <span className="grow">
                        {l.name}
                        {l.options.length > 0 && <div className="muted small">{l.options.map((x) => x.choice).join(', ')}</div>}
                      </span>
                      <span>{baht(l.line_total)}</span>
                    </li>
                  ))}
                </ul>
                <div className="row between total"><span>รวมทั้งหมด</span><strong className="brand">{baht(bill.total)}</strong></div>
                {pending('bill') && bill.payment && (
                  <>
                    <PromptPayQR payment={bill.payment} fileName={`promptpay-${table.name}-${bill.total}.png`} />
                    <p className="small muted center">
                      สแกนจากมือถือเครื่องนี้: กด "บันทึกรูป QR" แล้วเปิดแอปธนาคาร → สแกน → เลือกรูปจากอัลบั้ม
                      <br />โอนแล้วกรุณาแจ้งพนักงาน หรือแสดงสลิป
                    </p>
                  </>
                )}
                {!pending('bill') && bill.payment && (
                  <p className="small muted">ชำระได้ทั้งเงินสด และสแกนจ่ายพร้อมเพย์ (QR จะแสดงหลังกดเรียกเช็คบิล)</p>
                )}
              </>
            )}
        </Modal>
      )}

      {billSent && (
        <Modal
          className="popup"
          title="เรียกเช็คบิลแล้ว"
          onClose={() => setBillSent(false)}
          footer={<button type="button" className="btn primary block" data-autofocus onClick={() => setBillSent(false)}>ตกลง</button>}
        >
          <div className="popup-icon">🧾</div>
          <p className="muted">พนักงานจะติดต่อคุณในอีกสักครู่{bill?.payment ? ' หรือสแกน QR พร้อมเพย์ในบิลเพื่อชำระได้เลย' : ''}</p>
        </Modal>
      )}

      {picking && <ItemPicker item={picking} onClose={() => setPicking(null)} onAdd={addToCart} />}
    </div>
  );
}

function Stepper({ value, onChange, min = 0 }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="ลด">−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(99, value + 1))} aria-label="เพิ่ม">+</button>
    </div>
  );
}

function ItemPicker({ item, onClose, onAdd }) {
  const groups = item.options || [];
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(groups.map((g, gi) => [gi, g.required && g.max === 1 ? [0] : []])),
  );
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  const toggle = (gi, ci) => {
    const g = groups[gi];
    setChoices((c) => {
      const cur = c[gi] || [];
      if (g.max === 1) return { ...c, [gi]: g.required ? [ci] : cur[0] === ci ? [] : [ci] };
      if (cur.includes(ci)) return { ...c, [gi]: cur.filter((x) => x !== ci) };
      if (cur.length >= g.max) return c;
      return { ...c, [gi]: [...cur, ci] };
    });
  };
  const missing = groups.find((g, gi) => g.required && !(choices[gi] || []).length);

  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={(
        <>
          <Stepper value={qty} min={1} onChange={setQty} />
          <button type="button" className="btn primary grow" disabled={!!missing} onClick={() => onAdd({ menuItemId: item.id, qty, choices, note: note.trim() })}>
            {missing ? `เลือก${missing.name}` : `เพิ่มลงตะกร้า ${baht(lineUnit(item, choices) * qty)}`}
          </button>
        </>
      )}
    >
        <MenuImage className="picker-img" src={item.image_url} placeholder={false} />
        <div className="menu-price">{baht(item.price)}</div>
        {item.description && <p className="muted">{item.description}</p>}
        {groups.map((g, gi) => (
          <fieldset key={gi} className="opt-group">
            <legend>
              {g.name}{' '}
              <span className={`tag ${g.required ? 'req' : ''}`}>{g.required ? 'ต้องเลือก' : 'ไม่บังคับ'}</span>
              {g.max > 1 && <span className="muted small"> เลือกได้สูงสุด {g.max}</span>}
            </legend>
            {g.choices.map((c, ci) => {
              const on = (choices[gi] || []).includes(ci);
              return (
                <label key={ci} className={`opt ${on ? 'on' : ''}`}>
                  <input type={g.max === 1 ? 'radio' : 'checkbox'} name={`g${gi}`} checked={on} onChange={() => toggle(gi, ci)} onClick={() => g.max === 1 && !g.required && on && toggle(gi, ci)} />
                  <span className="grow">{c.name}</span>
                  {c.price > 0 && <span className="muted">+{baht(c.price)}</span>}
                </label>
              );
            })}
          </fieldset>
        ))}
        <label className="field">
          <span>หมายเหตุถึงครัว</span>
          <input value={note} maxLength={200} placeholder="เช่น ไม่ใส่ผักชี" onChange={(e) => setNote(e.target.value)} />
        </label>
    </Modal>
  );
}
