import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api, baht, timeAgo, beep, printLater } from '../api.js';
import { usePolling } from '../usePolling.js';
import StaffGate from '../components/StaffGate.jsx';
import MenuImage from '../components/MenuImage.jsx';
import Icon from '../components/Icon.jsx';
import Reports from './Reports.jsx';
import Settings from './Settings.jsx';
import ItemEditor, { newItem } from './admin/ItemEditor.jsx';
import BillModal from './admin/BillModal.jsx';
import { alertDialog, confirmDialog, promptDialog } from '../components/Dialog.jsx';

// key (also the icon's name), label
const TABS = [['menu', 'เมนู'], ['categories', 'หมวดหมู่'], ['tables', 'โต๊ะ'], ['sales', 'ยอดขาย'], ['settings', 'ตั้งค่า']];

export default function Admin() {
  return <StaffGate title="หลังร้าน (Admin)">{({ logout }) => <AdminPanel logout={logout} />}</StaffGate>;
}

function AdminPanel({ logout }) {
  const [tab, setTab] = useState('menu');
  // Tables are polled here (not only on their tab) so a bill request is
  // noticed with a sound and a badge whichever tab is open.
  const [tables, setTables] = useState(null);
  const seenBills = useRef(null);
  const loadTables = async () => {
    try {
      const list = await api('/admin/tables', { staff: true });
      const open = new Set(list.filter((t) => t.bill_requested_at).map((t) => t.id));
      if (seenBills.current && [...open].some((id) => !seenBills.current.has(id))) beep();
      seenBills.current = open;
      setTables(list);
    } catch (e) {
      if (e.status === 401) logout();
    }
  };
  usePolling(loadTables, 5000, []);
  const billCount = (tables || []).filter((t) => t.bill_requested_at).length;

  return (
    <div className="admin">
      <header className="admin-header no-print">
        <div className="admin-bar">
          <h1>หลังร้าน</h1>
          <nav className="admin-nav" aria-label="เมนูหลังร้าน">
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                <Icon name={k} size={22} />
                <span>{label}</span>
                {k === 'tables' && billCount > 0 && <span className="alert-count" title="โต๊ะที่ขอเช็คบิล">{billCount}</span>}
              </button>
            ))}
          </nav>
          <div className="row gap">
            <a className="btn ghost" href="/kitchen" target="_blank" rel="noreferrer" aria-label="เปิดจอครัว">
              <Icon name="kitchen" /><span className="desktop-text">จอครัว</span>
            </a>
            <button className="btn ghost" aria-label="ออกจากระบบ" onClick={logout}>
              <Icon name="logout" /><span className="desktop-text">ออกจากระบบ</span>
            </button>
          </div>
        </div>
      </header>
      <main className="admin-main">
        {tab === 'menu' && <MenuAdmin />}
        {tab === 'categories' && <CategoryAdmin />}
        {tab === 'tables' && <TableAdmin tables={tables} reload={loadTables} />}
        {tab === 'sales' && <Reports />}
        {tab === 'settings' && <Settings />}
      </main>
    </div>
  );
}

const useLoad = (path) => {
  const [data, setData] = useState(null);
  const reload = () => api(path, { staff: true }).then(setData).catch((e) => alertDialog(e.message));
  useEffect(() => { reload(); }, [path]);
  return [data, reload];
};

// ---------------- Menu ----------------
function MenuAdmin() {
  const [menu, setMenu] = useState(null);
  const [cats] = useLoad('/admin/categories');
  const [editing, setEditing] = useState(null);
  const reload = () => api('/menu').then(setMenu);
  useEffect(() => { reload(); }, []);
  if (!menu || !cats) return <div className="spinner" />;

  const catName = (id) => cats.find((c) => c.id === id)?.name || '—';
  const toggle = async (item) => {
    await api(`/admin/items/${item.id}/available`, { method: 'PATCH', body: { available: !item.available }, staff: true });
    reload();
  };
  const remove = async (item) => {
    if (!(await confirmDialog(`ลบเมนู "${item.name}"?`, { danger: true, okText: 'ลบเมนู' }))) return;
    await api(`/admin/items/${item.id}`, { method: 'DELETE', staff: true });
    reload();
  };

  return (
    <>
      <div className="page-head">
        <h2>เมนูทั้งหมด ({menu.items.length})</h2>
        <button className="btn primary" onClick={() => setEditing(newItem(cats[0]?.id))}>+ เพิ่มเมนู</button>
      </div>
      <table className="grid item-table">
        <thead><tr><th>เมนู</th><th>หมวดหมู่</th><th className="num">ราคา</th><th className="desktop-cell">ตัวเลือก</th><th>สถานะ</th><th /></tr></thead>
        <tbody>
          {menu.items.map((i) => (
            <tr key={i.id} className={i.available ? '' : 'dim'}>
              <td className="item-cell">
                <div className="row gap">
                  <MenuImage className="thumb" src={i.image_url} name={i.name} />
                  <div className="grow">
                    <strong className="one-line" title={i.name}>{i.name}</strong>
                    <div className="muted small one-line" title={i.description}>{i.description}</div>
                  </div>
                </div>
              </td>
              <td className="nowrap">{catName(i.category_id)}</td>
              <td className="num">{baht(i.price)}</td>
              <td className="small desktop-cell">{i.options.map((g) => g.name).join(', ') || '—'}</td>
              <td>
                <button className={`pill ${i.available ? 'on' : 'off'}`} onClick={() => toggle(i)}>{i.available ? 'ขายอยู่' : 'หมด'}</button>
              </td>
              <td>
                <div className="row gap end">
                  <button className="btn ghost small" onClick={() => setEditing(structuredClone(i))}>แก้ไข</button>
                  <button className="btn ghost small danger" onClick={() => remove(i)}>ลบ</button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="item-cards">
        {menu.items.map((i) => (
          <article key={i.id} className={`item-card ${i.available ? '' : 'sold-out'}`}>
            <div className="item-card-top">
              <MenuImage className="item-card-img" src={i.image_url} name={i.name} />
              <div className="item-card-body">
                <div className="item-card-title">
                  <strong>{i.name}</strong>
                  <span className="item-card-price">{baht(i.price)}</span>
                </div>
                {i.description && <div className="muted small clamp">{i.description}</div>}
                <div className="chips">
                  <span className="chip cat">{catName(i.category_id)}</span>
                  {i.options.map((g, gi) => <span key={gi} className="chip">{g.name}</span>)}
                </div>
              </div>
            </div>
            <div className="item-card-actions">
              <button className={`pill ${i.available ? 'on' : 'off'}`} onClick={() => toggle(i)}>{i.available ? '● ขายอยู่' : '● หมด'}</button>
              <div className="row gap">
                <button className="btn ghost small" onClick={() => setEditing(structuredClone(i))}>แก้ไข</button>
                <button className="btn ghost small danger" onClick={() => remove(i)}>ลบ</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {editing && <ItemEditor item={editing} cats={cats} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

// ---------------- Categories ----------------
function CategoryAdmin() {
  const [cats, reload] = useLoad('/admin/categories');
  const [name, setName] = useState('');
  if (!cats) return <div className="spinner" />;

  const add = async (e) => {
    e.preventDefault();
    await api('/admin/categories', { method: 'POST', body: { name }, staff: true }).catch((err) => alertDialog(err.message));
    setName('');
    reload();
  };
  const update = async (c, patch) => {
    await api(`/admin/categories/${c.id}`, { method: 'PUT', body: { ...c, ...patch }, staff: true }).catch((err) => alertDialog(err.message));
    reload();
  };
  const remove = async (c) => {
    if (!(await confirmDialog(`ลบหมวดหมู่ "${c.name}"? เมนูในหมวดนี้จะไม่ถูกลบ`, { danger: true, okText: 'ลบหมวดหมู่' }))) return;
    await api(`/admin/categories/${c.id}`, { method: 'DELETE', staff: true });
    reload();
  };

  return (
    <>
      <h2>หมวดหมู่</h2>
      <form className="add-form" onSubmit={add}>
        <input required placeholder="ชื่อหมวดหมู่ใหม่" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่ม</button>
      </form>
      {/* Rows like a table on wide screens, cards on phones. */}
      <div className="cat-list">
        <div className="cat-head"><span>ลำดับ</span><span>ชื่อ</span></div>
        {cats.map((c) => (
          <div key={c.id} className="cat-row">
            <label className="cat-order">
              <span>ลำดับ</span>
              <input type="number" defaultValue={c.sort_order} onBlur={(e) => Number(e.target.value) !== c.sort_order && update(c, { sort_order: Number(e.target.value) })} />
            </label>
            <input className="cat-name" aria-label="ชื่อหมวดหมู่" defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && update(c, { name: e.target.value })} />
            <button className="btn ghost small danger" onClick={() => remove(c)}>ลบ</button>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------- Tables & QR ----------------
function TableAdmin({ tables, reload }) {
  const [name, setName] = useState('');
  const [qrs, setQrs] = useState({});
  const [billFor, setBillFor] = useState(null);
  const [now, setNow] = useState(Date.now());
  const origin = window.location.origin;
  const tokens = (tables || []).map((t) => `${t.id}:${t.token}`).join(',');

  useEffect(() => {
    if (!tables) return;
    Promise.all(tables.map(async (t) => [t.id, await QRCode.toDataURL(`${origin}/t/${t.token}`, { width: 360, margin: 1 })]))
      .then((pairs) => setQrs(Object.fromEntries(pairs)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens, origin]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  if (!tables) return <div className="spinner" />;

  const call = async (path, method = 'POST', body) => {
    await api(path, { method, body, staff: true }).catch((e) => alertDialog(e.message));
    reload();
  };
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
    } catch (e) {
      alertDialog(e.message);
    }
    reload();
  };
  const requested = tables.filter((t) => t.bill_requested_at);

  return (
    <>
      <div className="page-head no-print">
        <h2>โต๊ะและ QR Code</h2>
        <button className="btn ghost" onClick={() => printLater()}>พิมพ์ QR ทั้งหมด</button>
      </div>
      {requested.length > 0 && (
        <div className="bill-alert no-print">
          🧾 ขอเช็คบิล:{' '}
          {requested.map((t) => (
            <button key={t.id} className="btn small primary" onClick={() => setBillFor(t)}>{t.name}</button>
          ))}
        </div>
      )}
      <form className="add-form no-print" onSubmit={(e) => { e.preventDefault(); call('/admin/tables', 'POST', { name }); setName(''); }}>
        <input required placeholder="ชื่อโต๊ะ เช่น โต๊ะ 6" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่มโต๊ะ</button>
      </form>
      <div className="qr-grid">
        {tables.map((t) => (
          <div key={t.id} className={`qr-card ${t.active ? '' : 'dim'} ${t.bill_requested_at ? 'wants-bill' : ''}`}>
            <h3>{t.name}</h3>
            {(t.bill_requested_at || t.waiter_requested_at) && (
              <div className="no-print req-badges">
                {t.bill_requested_at && <span className="req-badge bill">🧾 ขอเช็คบิล · {timeAgo(t.bill_requested_at, now)}</span>}
                {t.waiter_requested_at && (
                  <span className="req-badge waiter">
                    🔔 เรียกพนักงาน · {timeAgo(t.waiter_requested_at, now)}
                    <button className="link" onClick={() => call(`/admin/tables/${t.id}/ack`, 'POST', { type: 'waiter' })}>รับทราบ</button>
                  </span>
                )}
              </div>
            )}
            {qrs[t.id] && <img src={qrs[t.id]} alt={`QR ${t.name}`} />}
            <div className="print-only small">สแกนเพื่อสั่งอาหาร</div>
            <a className="qr-link small mono no-print" href={`/t/${t.token}`} target="_blank" rel="noreferrer">/t/{t.token}</a>
            <div className="no-print small">
              บิลปัจจุบัน: {t.order_count} ออเดอร์ · <strong>{baht(t.bill_total)}</strong>
            </div>
            <button
              className={`btn block-sm no-print ${t.bill_requested_at ? 'primary' : 'ghost'}`}
              disabled={!t.order_count && !t.bill_requested_at}
              onClick={() => setBillFor(t)}
            >
              🧾 เช็คบิล
            </button>
            <div className="row gap wrap center no-print">
              <button className="btn ghost small" onClick={() => clearTable(t)}>เคลียร์โต๊ะ</button>
              <button className="btn ghost small" onClick={async () => { const n = await promptDialog('ชื่อโต๊ะใหม่', { title: 'เปลี่ยนชื่อโต๊ะ', defaultValue: t.name, okText: 'บันทึก' }); if (n && n !== t.name) call(`/admin/tables/${t.id}`, 'PUT', { name: n, active: t.active }); }}>เปลี่ยนชื่อ</button>
              <button className="btn ghost small" onClick={() => call(`/admin/tables/${t.id}`, 'PUT', { name: t.name, active: !t.active })}>{t.active ? 'ปิดโต๊ะ' : 'เปิดโต๊ะ'}</button>
              <button className="btn ghost small" onClick={async () => (await confirmDialog('QR เดิมของโต๊ะนี้จะสแกนไม่ได้อีก ต้องพิมพ์ QR ใหม่ไปวางที่โต๊ะ', { title: `สร้าง QR ใหม่ให้${t.name}?`, okText: 'สร้าง QR ใหม่' })) && call(`/admin/tables/${t.id}/regenerate`)}>สร้าง QR ใหม่</button>
              <button className="btn ghost small danger" onClick={async () => (await confirmDialog('QR ของโต๊ะนี้จะใช้ไม่ได้อีก (โต๊ะที่เคยมีออเดอร์จะลบไม่ได้ เพื่อไม่ให้ยอดขายหาย ให้ใช้ "ปิดโต๊ะ" แทน)', { title: `ลบ${t.name}?`, danger: true, okText: 'ลบโต๊ะ' })) && call(`/admin/tables/${t.id}`, 'DELETE')}>ลบ</button>
            </div>
          </div>
        ))}
      </div>
      {billFor && <BillModal table={billFor} onClose={() => setBillFor(null)} onPaid={() => { setBillFor(null); reload(); }} />}
    </>
  );
}
