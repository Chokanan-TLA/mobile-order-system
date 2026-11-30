import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, baht } from '../api.js';
import StaffGate from '../components/StaffGate.jsx';

export default function Admin() {
  return <StaffGate title="หลังร้าน (Admin)">{({ logout }) => <AdminPanel logout={logout} />}</StaffGate>;
}

function AdminPanel({ logout }) {
  const [tab, setTab] = useState('menu');
  return (
    <div className="admin">
      <header className="admin-header no-print">
        <h1>หลังร้าน</h1>
        <nav className="tabs">
          {[['menu', 'เมนู'], ['categories', 'หมวดหมู่'], ['tables', 'โต๊ะ & QR Code']].map(([k, label]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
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
        {tab === 'tables' && <TableAdmin />}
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
              <td><strong>{i.name}</strong><div className="muted small clamp">{i.description}</div></td>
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
          <label className="field span2"><span>URL รูปภาพ</span><input value={f.image_url} placeholder="https://..." onChange={(e) => set('image_url', e.target.value)} /></label>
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

// ---------------- Tables & QR ----------------
function TableAdmin() {
  const [tables, reload] = useLoad('/admin/tables');
  const [name, setName] = useState('');
  const [qrs, setQrs] = useState({});
  const origin = window.location.origin;

  useEffect(() => {
    if (!tables) return;
    Promise.all(tables.map(async (t) => [t.id, await QRCode.toDataURL(`${origin}/t/${t.token}`, { width: 360, margin: 1 })]))
      .then((pairs) => setQrs(Object.fromEntries(pairs)));
  }, [tables, origin]);

  if (!tables) return <div className="spinner" />;

  const call = async (path, method = 'POST', body) => {
    await api(path, { method, body, staff: true }).catch((e) => alert(e.message));
    reload();
  };

  return (
    <>
      <div className="row between no-print">
        <h2>โต๊ะ & QR Code</h2>
        <button className="btn ghost" onClick={() => window.print()}>พิมพ์ QR ทั้งหมด</button>
      </div>
      <form className="row gap no-print" onSubmit={(e) => { e.preventDefault(); call('/admin/tables', 'POST', { name }); setName(''); }}>
        <input required placeholder="ชื่อโต๊ะ เช่น โต๊ะ 6" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่มโต๊ะ</button>
      </form>
      <div className="qr-grid">
        {tables.map((t) => (
          <div key={t.id} className={`qr-card ${t.active ? '' : 'dim'}`}>
            <h3>{t.name}</h3>
            {qrs[t.id] && <img src={qrs[t.id]} alt={`QR ${t.name}`} />}
            <div className="print-only small">สแกนเพื่อสั่งอาหาร</div>
            <a className="small mono no-print" href={`/t/${t.token}`} target="_blank" rel="noreferrer">/t/{t.token}</a>
            <div className="no-print small">
              บิลปัจจุบัน: {t.order_count} ออเดอร์ · <strong>{baht(t.bill_total)}</strong>
            </div>
            <div className="row gap wrap center no-print">
              <button className="btn ghost small" onClick={() => confirm(`เคลียร์บิล ${t.name}? (เริ่มบิลใหม่หลังลูกค้าชำระเงิน)`) && call(`/admin/tables/${t.id}/clear`)}>เคลียร์โต๊ะ</button>
              <button className="btn ghost small" onClick={() => { const n = prompt('ชื่อโต๊ะ', t.name); if (n) call(`/admin/tables/${t.id}`, 'PUT', { name: n, active: t.active }); }}>เปลี่ยนชื่อ</button>
              <button className="btn ghost small" onClick={() => call(`/admin/tables/${t.id}`, 'PUT', { name: t.name, active: !t.active })}>{t.active ? 'ปิดโต๊ะ' : 'เปิดโต๊ะ'}</button>
              <button className="btn ghost small" onClick={() => confirm('สร้าง QR ใหม่? QR เดิมจะใช้ไม่ได้อีก') && call(`/admin/tables/${t.id}/regenerate`)}>สร้าง QR ใหม่</button>
              <button className="btn ghost small danger" onClick={() => confirm(`ลบ ${t.name}?`) && call(`/admin/tables/${t.id}`, 'DELETE')}>ลบ</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
