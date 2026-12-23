import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { alertDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';

const newChoice = () => ({ name: '', price: 0 });
const newGroup = () => ({ name: '', required: false, max: 1, choices: [newChoice()] });

export const newItem = (categoryId) => ({
  name: '', price: 0, description: '', image_url: '', category_id: categoryId ?? '', available: true, options: [], sort_order: '',
});

export default function ItemEditor({ item, cats, onClose, onSaved }) {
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
      alertDialog(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      className="modal-full"
      title={f.id ? 'แก้ไขเมนู' : 'เพิ่มเมนู'}
      onClose={onClose}
      onSubmit={save}
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>ยกเลิก</button>
          <button className="btn primary" disabled={saving}>{saving ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </>
      )}
    >
      <div className="form-grid">
        <label className="field"><span>ชื่อเมนู *</span><input required value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className="field"><span>ราคา (บาท) *</span><input required type="number" min="0" value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
        <label className="field"><span>หมวดหมู่</span>
          <select value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">— ไม่มี —</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field"><span>ลำดับการแสดง (ในหมวด)</span>
          <input type="number" value={f.sort_order} placeholder={f.id ? '' : 'ต่อท้ายหมวด'} onChange={(e) => set('sort_order', e.target.value)} />
        </label>
        <label className="field span2"><span>คำอธิบาย</span><input value={f.description} onChange={(e) => set('description', e.target.value)} /></label>
        <label className="field span2"><span>URL รูปภาพ</span><input value={f.image_url} placeholder="https://..." onChange={(e) => set('image_url', e.target.value.trim())} /></label>
        {f.image_url && <ImagePreview url={f.image_url} />}
        <label className="check"><input type="checkbox" checked={f.available} onChange={(e) => set('available', e.target.checked)} /> พร้อมขาย</label>
      </div>

      <h3>ตัวเลือกเสริม</h3>
      {f.options.map((g, gi) => (
        <div key={gi} className="opt-editor">
          <input aria-label="ชื่อกลุ่มตัวเลือก" placeholder="ชื่อกลุ่ม เช่น ระดับความเผ็ด" value={g.name} onChange={(e) => setGroup(gi, { name: e.target.value })} />
          <div className="opt-rules">
            <label className="check"><input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} /> ต้องเลือก</label>
            <label className="check">สูงสุด <input type="number" min="1" className="w60" value={g.max} onChange={(e) => setGroup(gi, { max: e.target.value })} /></label>
            <button type="button" className="btn ghost small danger" onClick={() => set('options', f.options.filter((_, i) => i !== gi))}>ลบกลุ่ม</button>
          </div>
          {g.choices.map((c, ci) => (
            <div key={ci} className="opt-choice">
              <input aria-label="ชื่อตัวเลือก" placeholder="ชื่อตัวเลือก" value={c.name} onChange={(e) => setChoice(gi, ci, { name: e.target.value })} />
              <label className="check">+฿ <input type="number" aria-label="ราคาเพิ่ม" className="w80" value={c.price} onChange={(e) => setChoice(gi, ci, { price: e.target.value })} /></label>
              <button type="button" className="icon-btn" aria-label={`ลบตัวเลือก ${c.name}`} onClick={() => setGroup(gi, { choices: g.choices.filter((_, i) => i !== ci) })}>×</button>
            </div>
          ))}
          <button type="button" className="btn ghost small" onClick={() => setGroup(gi, { choices: [...g.choices, newChoice()] })}>+ เพิ่มตัวเลือก</button>
        </div>
      ))}
      <button type="button" className="btn ghost" onClick={() => set('options', [...f.options, newGroup()])}>+ เพิ่มกลุ่มตัวเลือก</button>
    </Modal>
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
