import { useState } from 'react';
import { api } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';

export default function CategoriesPage() {
  const { data: categories, error, reload } = useLoad('/admin/categories');
  const [name, setName] = useState('');
  if (!categories) return <Loading error={error} onRetry={reload} />;

  const send = async (path, options) => {
    await api(path, { ...options, staff: true }).catch((e) => alertDialog(e.message));
    reload();
  };
  const add = (e) => {
    e.preventDefault();
    send('/admin/categories', { method: 'POST', body: { name } });
    setName('');
  };
  const update = (c, patch) => send(`/admin/categories/${c.id}`, { method: 'PUT', body: { ...c, ...patch } });
  const remove = async (c) => {
    if (!(await confirmDialog(`ลบหมวดหมู่ "${c.name}"? เมนูในหมวดนี้จะไม่ถูกลบ`, { danger: true, okText: 'ลบหมวดหมู่' }))) return;
    send(`/admin/categories/${c.id}`, { method: 'DELETE' });
  };

  return (
    <>
      <h2>หมวดหมู่</h2>
      <form className="add-form" onSubmit={add}>
        <input required aria-label="ชื่อหมวดหมู่ใหม่" placeholder="ชื่อหมวดหมู่ใหม่" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่ม</button>
      </form>
      {/* Rows like a table on wide screens, cards on phones. */}
      <div className="cat-list">
        <div className="cat-head"><span>ลำดับ</span><span>ชื่อ</span></div>
        {categories.map((c) => (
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
