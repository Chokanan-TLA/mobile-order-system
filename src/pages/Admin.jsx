import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { api, baht, timeAgo, beep } from '../api.js';
import { usePolling } from '../usePolling.js';
import StaffGate from '../components/StaffGate.jsx';
import MenuImage from '../components/MenuImage.jsx';
import Reports from './Reports.jsx';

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
        <h1>หลังร้าน</h1>
        <nav className="tabs">
          {[['menu', 'เมนู'], ['categories', 'หมวดหมู่'], ['tables', 'โต๊ะ & QR Code'], ['reports', 'ยอดขาย']].map(([k, label]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              {label}
              {k === 'tables' && billCount > 0 && <span className="alert-count" title="โต๊ะที่ขอเช็คบิล">{billCount}</span>}
            </button>
          ))}
        </nav>
        <div className="row gap">
          <a className="btn ghost" href="/kitchen" target="_blank" rel="noreferrer">เปิดจอครัว</a>
          <button className="btn ghost" onClick={logout}>ออกจากระบบ</button>
        </div>
      </header>
      <main className="admin-main">
        {tab === 'menu' && <MenuAdmin />}
        {tab === 'categories' && <CategoryAdmin />}
        {tab === 'tables' && <TableAdmin tables={tables} reload={loadTables} />}
        {tab === 'reports' && <Reports />}
      </main>
    </div>
  );
}

const useLoad = (path) => {
  const [data, setData] = useState(null);
  const reload = () => api(path, { staff: true }).then(setData).catch((e) => alert(e.message));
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
    if (!confirm(`ลบเมนู "${item.name}"?`)) return;
    await api(`/admin/items/${item.id}`, { method: 'DELETE', staff: true });
    reload();
  };

  return (
    <>
      <div className="row between">
        <h2>เมนูทั้งหมด ({menu.items.length})</h2>
        <button className="btn primary" onClick={() => setEditing({ name: '', price: 0, description: '', image_url: '', category_id: cats[0]?.id ?? '', available: true, options: [], sort_order: menu.items.length })}>+ เพิ่มเมนู</button>
      </div>
      <table className="grid">
        <thead><tr><th>เมนู</th><th>หมวดหมู่</th><th>ราคา</th><th>ตัวเลือก</th><th>สถานะ</th><th /></tr></thead>
        <tbody>
          {menu.items.map((i) => (
            <tr key={i.id} className={i.available ? '' : 'dim'}>
              <td>
                <div className="row gap">
                  <MenuImage className="thumb" src={i.image_url} name={i.name} />
                  <div><strong>{i.name}</strong><div className="muted small clamp">{i.description}</div></div>
                </div>
              </td>
              <td>{catName(i.category_id)}</td>
              <td>{baht(i.price)}</td>
              <td className="small">{i.options.map((g) => g.name).join(', ') || '—'}</td>
              <td>
                <button className={`pill ${i.available ? 'on' : 'off'}`} onClick={() => toggle(i)}>{i.available ? 'ขายอยู่' : 'หมด'}</button>
              </td>
              <td className="nowrap">
                <button className="btn ghost" onClick={() => setEditing(structuredClone(i))}>แก้ไข</button>
                <button className="btn ghost danger" onClick={() => remove(i)}>ลบ</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <ItemEditor item={editing} cats={cats} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function ItemEditor({ item, cats, onClose, onSaved }) {
  const [f, setF] = useState(item);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setGroup = (gi, patch) => set('options', f.options.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
  const setChoice = (gi, ci, patch) => setGroup(gi, { choices: f.options[gi].choices.map((c, i) => (i === ci ? { ...c, ...patch } : c)) });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api(f.id ? `/admin/items/${f.id}` : '/admin/items', { method: f.id ? 'PUT' : 'POST', body: f, staff: true });
      onSaved();
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{f.id ? 'แก้ไขเมนู' : 'เพิ่มเมนู'}</h2>
        <div className="form-grid">
          <label className="field"><span>ชื่อเมนู *</span><input required value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
          <label className="field"><span>ราคา (บาท) *</span><input required type="number" min="0" value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
          <label className="field"><span>หมวดหมู่</span>
            <select value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value)}>
              <option value="">— ไม่มี —</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>ลำดับการแสดง</span><input type="number" value={f.sort_order} onChange={(e) => set('sort_order', e.target.value)} /></label>
          <label className="field span2"><span>คำอธิบาย</span><input value={f.description} onChange={(e) => set('description', e.target.value)} /></label>
          <label className="field span2"><span>URL รูปภาพ</span><input value={f.image_url} placeholder="https://..." onChange={(e) => set('image_url', e.target.value.trim())} /></label>
          {f.image_url && <ImagePreview url={f.image_url} />}
          <label className="row gap"><input type="checkbox" checked={f.available} onChange={(e) => set('available', e.target.checked)} /> พร้อมขาย</label>
        </div>

        <h3>ตัวเลือกเสริม</h3>
        {f.options.map((g, gi) => (
          <div key={gi} className="opt-editor">
            <div className="row gap wrap">
              <input className="grow" placeholder="ชื่อกลุ่ม เช่น ระดับความเผ็ด" value={g.name} onChange={(e) => setGroup(gi, { name: e.target.value })} />
              <label className="row gap small"><input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} /> ต้องเลือก</label>
              <label className="row gap small">เลือกได้สูงสุด <input type="number" min="1" className="w60" value={g.max} onChange={(e) => setGroup(gi, { max: e.target.value })} /></label>
              <button type="button" className="btn ghost danger" onClick={() => set('options', f.options.filter((_, i) => i !== gi))}>ลบกลุ่ม</button>
            </div>
            {g.choices.map((c, ci) => (
              <div key={ci} className="row gap choice-row">
                <input className="grow" placeholder="ชื่อตัวเลือก" value={c.name} onChange={(e) => setChoice(gi, ci, { name: e.target.value })} />
                <span className="small">+฿</span>
                <input type="number" className="w80" value={c.price} onChange={(e) => setChoice(gi, ci, { price: e.target.value })} />
                <button type="button" className="btn ghost" onClick={() => setGroup(gi, { choices: g.choices.filter((_, i) => i !== ci) })}>×</button>
              </div>
            ))}
            <button type="button" className="btn ghost small" onClick={() => setGroup(gi, { choices: [...g.choices, { name: '', price: 0 }] })}>+ เพิ่มตัวเลือก</button>
          </div>
        ))}
        <button type="button" className="btn ghost" onClick={() => set('options', [...f.options, { name: '', required: false, max: 1, choices: [{ name: '', price: 0 }] }])}>+ เพิ่มกลุ่มตัวเลือก</button>

        <div className="row gap end modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button>
          <button className="btn primary" disabled={saving}>{saving ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </div>
  );
}

// ---------------- Categories ----------------
function CategoryAdmin() {
  const [cats, reload] = useLoad('/admin/categories');
  const [name, setName] = useState('');
  if (!cats) return <div className="spinner" />;

  const add = async (e) => {
    e.preventDefault();
    await api('/admin/categories', { method: 'POST', body: { name, sort_order: cats.length + 1 }, staff: true }).catch((err) => alert(err.message));
    setName('');
    reload();
  };
  const update = async (c, patch) => {
    await api(`/admin/categories/${c.id}`, { method: 'PUT', body: { ...c, ...patch }, staff: true }).catch((err) => alert(err.message));
    reload();
  };
  const remove = async (c) => {
    if (!confirm(`ลบหมวดหมู่ "${c.name}"? (เมนูในหมวดจะไม่ถูกลบ)`)) return;
    await api(`/admin/categories/${c.id}`, { method: 'DELETE', staff: true });
    reload();
  };

  return (
    <>
      <h2>หมวดหมู่</h2>
      <form className="row gap" onSubmit={add}>
        <input required placeholder="ชื่อหมวดหมู่ใหม่" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่ม</button>
      </form>
      <table className="grid">
        <thead><tr><th>ลำดับ</th><th>ชื่อ</th><th /></tr></thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.id}>
              <td><input type="number" className="w60" defaultValue={c.sort_order} onBlur={(e) => Number(e.target.value) !== c.sort_order && update(c, { sort_order: Number(e.target.value) })} /></td>
              <td><input defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && update(c, { name: e.target.value })} /></td>
              <td><button className="btn ghost danger" onClick={() => remove(c)}>ลบ</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function ImagePreview({ url }) {
  const [state, setState] = useState('loading');
  useEffect(() => setState('loading'), [url]);
  const bad = !/^https?:\/\//i.test(url);
  return (
    <div className="span2 img-preview">
      {!bad && (
        <img src={url} alt="" referrerPolicy="no-referrer" onLoad={() => setState('ok')} onError={() => setState('error')} style={{ display: state === 'ok' ? 'block' : 'none' }} />
      )}
      <div className="small">
        {bad && <span className="error">ลิงก์ต้องขึ้นต้นด้วย https://</span>}
        {!bad && state === 'loading' && <span className="muted">กำลังโหลดรูป...</span>}
        {!bad && state === 'ok' && <span className="ok">✓ รูปนี้แสดงได้</span>}
        {!bad && state === 'error' && (
          <span className="error">
            โหลดรูปจากลิงก์นี้ไม่ได้ ลิงก์ต้องเป็นไฟล์รูปโดยตรง (เปิดแล้วเห็นแค่รูป) และเว็บต้นทางต้องอนุญาตให้เว็บอื่นแสดงรูป
            ลองคลิกขวาที่รูป → "คัดลอกที่อยู่รูปภาพ" หรือใช้ลิงก์จากที่ฝากรูป เช่น Google Drive แบบสาธารณะ / Imgur
          </span>
        )}
      </div>
    </div>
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
    await api(path, { method, body, staff: true }).catch((e) => alert(e.message));
    reload();
  };
  const requested = tables.filter((t) => t.bill_requested_at);

  return (
    <>
      <div className="row between no-print">
        <h2>โต๊ะ & QR Code</h2>
        <button className="btn ghost" onClick={() => window.print()}>พิมพ์ QR ทั้งหมด</button>
      </div>
      {requested.length > 0 && (
        <div className="bill-alert no-print">
          🧾 ขอเช็คบิล:{' '}
          {requested.map((t) => (
            <button key={t.id} className="btn small primary" onClick={() => setBillFor(t)}>{t.name}</button>
          ))}
        </div>
      )}
      <form className="row gap no-print" onSubmit={(e) => { e.preventDefault(); call('/admin/tables', 'POST', { name }); setName(''); }}>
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
            <a className="small mono no-print" href={`/t/${t.token}`} target="_blank" rel="noreferrer">/t/{t.token}</a>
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
              <button className="btn ghost small" onClick={() => confirm(`เคลียร์โต๊ะ ${t.name} โดยไม่บันทึกยอดขาย? (ถ้าลูกค้าชำระเงินแล้ว ให้ใช้ปุ่ม "เช็คบิล")`) && call(`/admin/tables/${t.id}/clear`)}>เคลียร์โต๊ะ</button>
              <button className="btn ghost small" onClick={() => { const n = prompt('ชื่อโต๊ะ', t.name); if (n) call(`/admin/tables/${t.id}`, 'PUT', { name: n, active: t.active }); }}>เปลี่ยนชื่อ</button>
              <button className="btn ghost small" onClick={() => call(`/admin/tables/${t.id}`, 'PUT', { name: t.name, active: !t.active })}>{t.active ? 'ปิดโต๊ะ' : 'เปิดโต๊ะ'}</button>
              <button className="btn ghost small" onClick={() => confirm('สร้าง QR ใหม่? QR เดิมจะใช้ไม่ได้อีก') && call(`/admin/tables/${t.id}/regenerate`)}>สร้าง QR ใหม่</button>
              <button className="btn ghost small danger" onClick={() => confirm(`ลบ ${t.name}?`) && call(`/admin/tables/${t.id}`, 'DELETE')}>ลบ</button>
            </div>
          </div>
        ))}
      </div>
      {billFor && <BillModal table={billFor} onClose={() => setBillFor(null)} onPaid={() => { setBillFor(null); reload(); }} />}
    </>
  );
}

const dateTime = (iso) =>
  new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });

// Bill for one table: review, print, then mark paid (saves the sale and clears the table).
function BillModal({ table, onClose, onPaid }) {
  const [bill, setBill] = useState(null);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(null);
  const [printedAt, setPrintedAt] = useState(new Date().toISOString());

  useEffect(() => {
    api(`/admin/tables/${table.id}/bill`, { staff: true }).then(setBill).catch((e) => { alert(e.message); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table.id]);

  const print = () => {
    setPrintedAt(new Date().toISOString());
    document.body.classList.add('print-bill');
    const done = () => { document.body.classList.remove('print-bill'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
  };

  const pay = async () => {
    if (!confirm(`ยืนยันรับชำระ ${baht(bill.total)} และเคลียร์ ${table.name}?`)) return;
    setPaying(true);
    try {
      setPaid(await api(`/admin/tables/${table.id}/checkout`, { method: 'POST', body: {}, staff: true }));
    } catch (e) {
      alert(e.message);
    } finally {
      setPaying(false);
    }
  };

  const shown = paid || bill;
  return createPortal(
    <div className="modal-backdrop bill-modal" onClick={paid ? onPaid : onClose}>
      <div className="modal receipt-wrap" onClick={(e) => e.stopPropagation()}>
        {!shown && <div className="spinner" />}
        {shown && (
          <>
            <div className="receipt">
              <div className="center">
                <h2>บิลค่าอาหาร</h2>
                <div className="receipt-table">{shown.table_name}</div>
                {paid?.id && <div className="small">เลขที่บิล #{String(paid.id).padStart(5, '0')}</div>}
                <div className="small muted">
                  เปิดโต๊ะ {dateTime(shown.opened_at)} · {paid?.paid_at ? `ชำระ ${dateTime(paid.paid_at)}` : `พิมพ์ ${dateTime(printedAt)}`}
                </div>
              </div>
              <table className="receipt-lines">
                <tbody>
                  {shown.items.map((l, i) => (
                    <tr key={i}>
                      <td className="nowrap">{l.qty}×</td>
                      <td>
                        {l.name}
                        {l.options.length > 0 && <div className="small muted">{l.options.map((x) => x.choice).join(', ')}</div>}
                      </td>
                      <td className="num">{baht(l.line_total)}</td>
                    </tr>
                  ))}
                  {shown.items.length === 0 && <tr><td colSpan={3} className="muted center">ไม่มีรายการ</td></tr>}
                </tbody>
              </table>
              <div className="row between receipt-total"><span>รวมทั้งหมด</span><strong>{baht(shown.total)}</strong></div>
              <div className="small muted center">{shown.order_count} ออเดอร์ · {shown.items.reduce((s, l) => s + l.qty, 0)} รายการ</div>
              {paid && <div className="center paid-stamp">ชำระเงินแล้ว</div>}
              <div className="center small print-only">ขอบคุณที่ใช้บริการ</div>
            </div>

            {!paid && shown.unserved > 0 && (
              <p className="warn-box no-print">มี {shown.unserved} ออเดอร์ที่ยังไม่ได้เสิร์ฟ (ยังอยู่ในครัว) ตรวจสอบกับลูกค้าก่อนรับเงิน</p>
            )}
            <div className="row gap end wrap no-print">
              {paid ? (
                <>
                  <button className="btn ghost" onClick={print}>พิมพ์ใบเสร็จ</button>
                  <button className="btn primary" onClick={onPaid}>เสร็จสิ้น</button>
                </>
              ) : (
                <>
                  <button className="btn ghost" onClick={onClose}>ปิด</button>
                  <button className="btn ghost" onClick={print} disabled={!bill.items.length}>พิมพ์บิล</button>
                  <button className="btn primary" onClick={pay} disabled={paying}>
                    {paying ? 'กำลังบันทึก...' : bill.items.length ? 'รับชำระแล้ว · เคลียร์โต๊ะ' : 'เคลียร์โต๊ะ'}
                  </button>
                </>
              )}
            </div>
            {paid && <p className="small muted no-print center">บันทึกยอดขายแล้ว และเคลียร์ {shown.table_name} พร้อมรับลูกค้าใหม่</p>}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
