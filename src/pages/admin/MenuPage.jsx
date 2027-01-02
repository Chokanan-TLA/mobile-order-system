import { useState } from 'react';
import { api, baht } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import MenuImage from '../../components/MenuImage.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import SortableList from '../../components/SortableList.jsx';
import Switch from '../../components/Switch.jsx';
import { toast } from '../../components/Toast.jsx';
import { isLow } from '../../../shared/stock.js';
import { useAdmin } from '../Admin.jsx';
import ItemEditor, { newItem } from './ItemEditor.jsx';

const NO_CATEGORY = { id: null, name: 'ไม่มีหมวดหมู่' };
const NO_FILTER = { text: '', category: 'all', status: 'all' };

const matches = (item, { text, category, status }) =>
  `${item.name} ${item.description}`.toLowerCase().includes(text.trim().toLowerCase())
  && (category === 'all' || String(item.category_id) === category)
  && (status === 'all' || item.available === (status === 'on'));

export default function MenuPage() {
  const mayEdit = useAdmin().me.can.includes('menu'); // the others only switch dishes on and off
  const { data: menu, setData: setMenu, error, reload } = useLoad('/admin/menu');
  const [filter, setFilter] = useState(NO_FILTER);
  const [editing, setEditing] = useState(null);
  if (!menu) return <><h2>เมนูทั้งหมด</h2><Loading error={error} onRetry={reload}><Skeleton className="item-list" count={7} height={74} /></Loading></>;

  const { categories, items } = menu;
  const change = (patch) => setFilter((f) => ({ ...f, ...patch }));
  const setItem = (id, patch) => setMenu((m) => ({ ...m, items: m.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  // The page already shows the change. Takes it back when it was not saved.
  const save = async (path, options, done, undo) => {
    try {
      await api(path, options);
      toast(done);
    } catch (e) {
      undo?.();
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
      reload();
    }
  };
  const setAvailable = (item, available) => {
    setItem(item.id, { available });
    save(`/admin/items/${item.id}/available`, { method: 'PATCH', body: { available } },
      `${item.name}: ${available ? 'ขายอยู่' : 'หมด'}`, () => setItem(item.id, { available: !available }));
  };
  const sort = (category, sorted) => {
    const ordered = sorted.map((i, n) => ({ ...i, sort_order: n + 1 }));
    const show = (list) => setMenu((m) => ({ ...m, items: [...m.items.filter((i) => i.category_id !== category.id), ...list] }));
    const before = items.filter((i) => i.category_id === category.id);
    show(ordered);
    save('/admin/menu-order', { method: 'PUT', body: { ids: sorted.map((i) => i.id) } }, 'บันทึกลำดับแล้ว', () => show(before));
  };
  const remove = async (item) => {
    if (!(await confirmDialog(`ลบเมนู "${item.name}"?`, { danger: true, okText: 'ลบเมนู' }))) return;
    await save(`/admin/items/${item.id}`, { method: 'DELETE' }, `ลบ "${item.name}" แล้ว`);
    reload();
  };

  const uncategorized = items.some((i) => i.category_id === null);
  const groups = (uncategorized ? [...categories, NO_CATEGORY] : categories)
    .map((category) => ({ category, items: items.filter((i) => i.category_id === category.id && matches(i, filter)) }));
  const filtered = JSON.stringify(filter) !== JSON.stringify(NO_FILTER);
  const shown = groups.reduce((n, g) => n + g.items.length, 0);
  // With some items hidden, "one place up" would not say where that is.
  const canSort = mayEdit && !filter.text.trim() && filter.status === 'all';

  return (
    <>
      <div className="page-head">
        <h2>เมนูทั้งหมด ({items.length})</h2>
        {mayEdit && <Button kind="primary" icon="plus" onClick={() => setEditing(newItem(filter.category === 'all' ? categories[0]?.id : filter.category))}>เพิ่มเมนู</Button>}
      </div>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" aria-label="ค้นหาเมนู" placeholder="ค้นหาชื่อเมนู" value={filter.text} onChange={(e) => change({ text: e.target.value })} />
        </label>
        <select aria-label="หมวดหมู่" value={filter.category} onChange={(e) => change({ category: e.target.value })}>
          <option value="all">ทุกหมวดหมู่</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {uncategorized && <option value="null">{NO_CATEGORY.name}</option>}
        </select>
        <select aria-label="สถานะ" value={filter.status} onChange={(e) => change({ status: e.target.value })}>
          <option value="all">ทุกสถานะ</option>
          <option value="on">ขายอยู่</option>
          <option value="off">หมด</option>
        </select>
      </div>

      {mayEdit && <p className="muted small">
        {canSort ? 'ลากปุ่มจุดหน้าเมนูเพื่อเรียงลำดับ ลูกค้าจะเห็นตามลำดับนี้' : 'ล้างคำค้นหาและสถานะก่อน จึงจะลากเรียงลำดับได้'}
      </p>}

      {groups.map(({ category, items: list }) => (list.length > 0 || !filtered) && (
        <section key={category.id} className="menu-group">
          <h3>{category.name} <span className="muted small">({list.length})</span></h3>
          {list.length === 0 && <p className="muted small">ยังไม่มีเมนูในหมวดนี้</p>}
          <SortableList
            className="item-list"
            items={list}
            onSort={canSort && list.length > 1 ? (sorted) => sort(category, sorted) : null}
            rowClass={(i) => `card item-row ${i.available ? '' : 'sold-out'}`}
            renderItem={(item, handle) => (
              <>
                {handle && <button type="button" className="drag-handle" {...handle}><Icon name="drag" size={22} /></button>}
                <MenuImage src={item.image_url} />
                <div className="item-text">
                  <strong className="one-line" title={item.name}>{item.name}</strong>
                  {item.description && <div className="muted small one-line" title={item.description}>{item.description}</div>}
                  {item.options.length > 0 && <div className="muted small one-line">ตัวเลือก: {item.options.map((g) => g.name).join(', ')}</div>}
                </div>
                {(item.stock ?? null) !== null && (
                  <span className={`tag ${item.stock === 0 ? 'void' : isLow(item) ? 'state-busy' : ''}`}>{item.stock === 0 ? 'หมดสต็อก' : `เหลือ ${item.stock.toLocaleString('th-TH')}`}</span>
                )}
                <span className="item-price">{baht(item.price)}</span>
                <div className="item-controls">
                  <Switch checked={item.available} onChange={(on) => setAvailable(item, on)} label={`เปิดขาย ${item.name}`} on="ขายอยู่" off="หมด" />
                  {mayEdit && <Button icon="edit" className="small" aria-label={`แก้ไข ${item.name}`} onClick={() => setEditing(structuredClone(item))}>แก้ไข</Button>}
                  {mayEdit && <Button kind="ghost" icon="trash" className="small" aria-label={`ลบ ${item.name}`} onClick={() => remove(item)}>ลบ</Button>}
                </div>
              </>
            )}
          />
        </section>
      ))}
      {filtered && shown === 0 && (
        <div className="empty">
          <p className="muted">ไม่พบเมนูที่ตรงกับที่ค้นหา</p>
          <Button onClick={() => setFilter(NO_FILTER)}>ล้างตัวกรอง</Button>
        </div>
      )}
      {editing && <ItemEditor item={editing} cats={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}
