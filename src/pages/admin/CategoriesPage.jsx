import { useState } from 'react';
import { api } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';

const sameName = (categories, name) => categories.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
const taken = (category) => `มีหมวดหมู่ "${category.name}" อยู่แล้ว`;

export default function CategoriesPage() {
  const { data: categories, error, reload } = useLoad('/admin/categories');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const twin = sameName(categories ?? [], name);
  const errors = useFormErrors(!name.trim() ? { name: 'ใส่ชื่อหมวดหมู่' } : twin ? { name: taken(twin) } : {});
  if (!categories) return <><h2>หมวดหมู่</h2><Loading error={error} onRetry={reload}><Skeleton className="item-list" count={5} height={62} /></Loading></>;

  // Returns whether it was saved.
  const send = async (path, options, done) => {
    try {
      await api(`/admin/categories${path}`, { ...options, staff: true });
      toast(done);
      return true;
    } catch (e) {
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
      return false;
    } finally {
      reload();
    }
  };
  const update = (c, patch, done) => send(`/${c.id}`, { method: 'PUT', body: patch }, done);

  const add = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    setAdding(true);
    if (await send('', { method: 'POST', body: { name } }, `เพิ่มหมวดหมู่ "${name.trim()}" แล้ว`)) setName('');
    setAdding(false);
  };
  // Leaving a field saves it. What cannot be used goes back to what it was.
  const rename = async (c, input) => {
    const next = input.value.trim();
    const other = sameName(categories.filter((x) => x.id !== c.id), next);
    if (!next || other) {
      input.value = c.name;
      toast(`${next ? taken(other) : 'ชื่อหมวดหมู่ว่างไม่ได้'} จึงใช้ชื่อเดิม "${c.name}"`);
    } else if (next !== c.name && !(await update(c, { name: next }, `เปลี่ยนชื่อเป็น "${next}" แล้ว`))) {
      input.value = c.name;
    }
  };
  const move = async (c, input) => {
    const next = Number(input.value);
    if (!input.value.trim() || !Number.isSafeInteger(next)) {
      input.value = c.sort_order;
      toast(`ลำดับต้องเป็นจำนวนเต็ม จึงใช้ลำดับเดิม ${c.sort_order}`);
    } else if (next !== c.sort_order && !(await update(c, { sort_order: next }, 'บันทึกลำดับแล้ว'))) {
      input.value = c.sort_order;
    }
  };
  const saveOnEnter = (e) => { if (e.key === 'Enter') e.currentTarget.blur(); };
  const remove = async (c) => {
    if (!(await confirmDialog(`ลบหมวดหมู่ "${c.name}"? เมนูในหมวดนี้จะไม่ถูกลบ`, { danger: true, okText: 'ลบหมวดหมู่' }))) return;
    send(`/${c.id}`, { method: 'DELETE' }, `ลบหมวดหมู่ "${c.name}" แล้ว`);
  };

  return (
    <>
      <h2>หมวดหมู่</h2>
      <form className="add-form" noValidate onSubmit={add}>
        <input aria-label="ชื่อหมวดหมู่ใหม่" placeholder="ชื่อหมวดหมู่ใหม่" value={name} {...errors.input('name')} onChange={(e) => setName(e.target.value)} />
        <Button kind="primary" type="submit" icon="plus" loading={adding}>เพิ่ม</Button>
        {errors.message('name')}
      </form>
      {/* Rows like a table on wide screens, cards on phones. */}
      <div className="card cat-list">
        <div className="cat-head"><span>ลำดับ</span><span>ชื่อ</span></div>
        {categories.map((c) => (
          <div key={c.id} className="cat-row">
            <label className="cat-order">
              <span>ลำดับ</span>
              <input inputMode="numeric" defaultValue={c.sort_order} onKeyDown={saveOnEnter} onBlur={(e) => move(c, e.target)} />
            </label>
            <input className="cat-name" aria-label="ชื่อหมวดหมู่" defaultValue={c.name} onKeyDown={saveOnEnter} onBlur={(e) => rename(c, e.target)} />
            <Button kind="ghost" icon="trash" className="small" onClick={() => remove(c)}>ลบ</Button>
          </div>
        ))}
      </div>
    </>
  );
}
