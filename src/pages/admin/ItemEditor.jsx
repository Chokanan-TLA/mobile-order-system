import { useState } from 'react';
import { api } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import Switch from '../../components/Switch.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { useUnsavedWarning } from '../../useUnsavedWarning.js';
import { itemErrors } from '../../../shared/menuItem.js';
import { parseMoney } from '../../../shared/money.js';
import PicturePicker from './PicturePicker.jsx';

const newChoice = () => ({ name: '', price: '' });
const newGroup = () => ({ name: '', required: false, max: 1, choices: [newChoice()] });

export const newItem = (categoryId) => ({
  name: '', price: '', description: '', image_url: '', category_id: categoryId ?? '', available: true, options: [], sort_order: '',
});

export default function ItemEditor({ item, cats, onClose, onSaved }) {
  const [f, setF] = useState(item);
  const [saving, setSaving] = useState(false);
  const errors = useFormErrors(itemErrors(f));
  const leave = useUnsavedWarning(JSON.stringify(f) !== JSON.stringify(item));
  const close = () => leave(onClose);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setGroup = (gi, patch) => set('options', f.options.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
  const setChoice = (gi, ci, patch) => setGroup(gi, { choices: f.options[gi].choices.map((c, i) => (i === ci ? { ...c, ...patch } : c)) });

  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    const free = parseMoney(f.price) === 0;
    if (free && !(await confirmDialog('ลูกค้าจะสั่งเมนูนี้ได้โดยไม่เสียเงิน', { title: 'ราคา 0 บาท ถูกต้องไหม?', okText: 'บันทึกราคา 0' }))) return;
    setSaving(true);
    try {
      await api(f.id ? `/admin/items/${f.id}` : '/admin/items', { method: f.id ? 'PUT' : 'POST', body: f, staff: true });
      toast(`${f.id ? 'บันทึก' : 'เพิ่ม'} "${f.name.trim()}" แล้ว`);
      onSaved();
    } catch (err) {
      alertDialog(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      size="lg"
      title={f.id ? 'แก้ไขเมนู' : 'เพิ่มเมนู'}
      onClose={close}
      onSubmit={save}
      footer={(
        <>
          <Button onClick={close}>ยกเลิก</Button>
          <Button kind="primary" type="submit" loading={saving}>บันทึก</Button>
        </>
      )}
    >
      <div className="form-grid">
        <label className="field"><span>ชื่อเมนู *</span><input value={f.name} {...errors.input('name')} onChange={(e) => set('name', e.target.value)} />{errors.message('name')}</label>
        <label className="field"><span>ราคา (บาท) *</span><input inputMode="decimal" autoComplete="off" placeholder="เช่น 60 หรือ 59.50" value={f.price} {...errors.input('price')} onChange={(e) => set('price', e.target.value)} />{errors.message('price')}</label>
        <label className="field"><span>หมวดหมู่</span>
          <select value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">— ไม่มี —</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field"><span>ลำดับการแสดง (ในหมวด)</span>
          <input inputMode="numeric" value={f.sort_order} placeholder={f.id ? '' : 'ต่อท้ายหมวด'} {...errors.input('sort_order')} onChange={(e) => set('sort_order', e.target.value)} />
          {errors.message('sort_order')}
        </label>
        <label className="field span2"><span>คำอธิบาย</span><input value={f.description} onChange={(e) => set('description', e.target.value)} /></label>
        <Switch checked={f.available} onChange={(on) => set('available', on)} label="เปิดขาย" on="ขายอยู่" off="หมด" />
      </div>
      <PicturePicker url={f.image_url} upload={f.image_data} errors={errors} onChange={(picture) => setF((x) => ({ ...x, ...picture }))} />

      <h3>ตัวเลือกเสริม</h3>
      {f.options.map((g, gi) => (
        <div key={gi} className="opt-editor">
          <input aria-label="ชื่อกลุ่มตัวเลือก" placeholder="ชื่อกลุ่ม เช่น ระดับความเผ็ด" value={g.name} {...errors.input(`options.${gi}.name`)} onChange={(e) => setGroup(gi, { name: e.target.value })} />
          {errors.message(`options.${gi}.name`)}
          <div className="opt-rules">
            <label className="check"><input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} /> ต้องเลือก</label>
            <label className="check">สูงสุด <input inputMode="numeric" className="w60" value={g.max} {...errors.input(`options.${gi}.max`)} onChange={(e) => setGroup(gi, { max: e.target.value })} /></label>
            <Button kind="ghost" icon="trash" className="small" aria-label={`ลบกลุ่ม ${g.name}`} onClick={() => set('options', f.options.filter((_, i) => i !== gi))}><span className="desktop-text">ลบกลุ่ม</span></Button>
          </div>
          {errors.message(`options.${gi}.max`)}
          {g.choices.map((c, ci) => (
            <div key={ci} className="opt-choice">
              <input aria-label="ชื่อตัวเลือก" placeholder="ชื่อตัวเลือก" value={c.name} {...errors.input(`options.${gi}.choices.${ci}.name`)} onChange={(e) => setChoice(gi, ci, { name: e.target.value })} />
              <label className="check">+฿ <input inputMode="decimal" autoComplete="off" aria-label="ราคาเพิ่ม" className="w80" placeholder="0" value={c.price} {...errors.input(`options.${gi}.choices.${ci}.price`)} onChange={(e) => setChoice(gi, ci, { price: e.target.value })} /></label>
              <Button kind="ghost" icon="close" className="only-icon" aria-label={`ลบตัวเลือก ${c.name}`} onClick={() => setGroup(gi, { choices: g.choices.filter((_, i) => i !== ci) })} />
              {errors.message(`options.${gi}.choices.${ci}.name`)}
              {errors.message(`options.${gi}.choices.${ci}.price`)}
            </div>
          ))}
          {errors.message(`options.${gi}.choices`)}
          <Button icon="plus" className="small" onClick={() => setGroup(gi, { choices: [...g.choices, newChoice()] })}>เพิ่มตัวเลือก</Button>
        </div>
      ))}
      <Button icon="plus" onClick={() => set('options', [...f.options, newGroup()])}>เพิ่มกลุ่มตัวเลือก</Button>
    </Modal>
  );
}
