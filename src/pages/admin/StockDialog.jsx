import { useState } from 'react';
import { api } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { parseCount, stockErrors } from '../../../shared/stock.js';

const KINDS = [['in', 'รับเข้า', 'จำนวนที่รับเข้า'], ['out', 'ตัดออก', 'จำนวนที่เสีย หาย หรือใช้เอง'], ['count', 'นับใหม่', 'จำนวนที่นับได้จริง']];

// Changes how many of a dish are left, or starts counting it.
export default function StockDialog({ item, onClose, onSaved }) {
  const starting = item.stock === null;
  const [kind, setKind] = useState(starting ? 'count' : 'in');
  const [qty, setQty] = useState('');
  const [lowAt, setLowAt] = useState(String(item.low_at ?? 5));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const newLowAt = parseCount(lowAt);
  const lowChanged = newLowAt !== (item.low_at ?? 5);
  // Only the warning may be changed as well: then the number stays empty.
  const onlyLowAt = !starting && !qty.trim() && lowChanged;
  const problems = {
    ...(onlyLowAt ? {} : stockErrors({ kind, qty, stock: item.stock ?? 0 })),
    ...(Number.isNaN(newLowAt) ? { low_at: 'ใส่จำนวนเต็ม 0 ขึ้นไป' } : {}),
  };
  const errors = useFormErrors(problems);
  const n = parseCount(qty);
  const after = { in: item.stock + n, out: item.stock - n, count: n }[kind];

  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    setSaving(true);
    try {
      let { stock } = item;
      if (!onlyLowAt) ({ stock } = await api(`/admin/stock/${item.id}/moves`, { method: 'POST', body: { kind, qty, note } }));
      if (lowChanged) await api(`/admin/stock/${item.id}`, { method: 'PUT', body: { low_at: newLowAt } });
      toast(`${item.name}: เหลือ ${stock.toLocaleString('th-TH')}`);
      onSaved();
    } catch (err) {
      alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`${starting ? 'เริ่มนับสต็อก' : 'ปรับสต็อก'} ${item.name}`}
      onClose={onClose}
      onSubmit={save}
      footer={(
        <>
          <Button onClick={onClose}>ยกเลิก</Button>
          <Button kind="primary" type="submit" loading={saving}>บันทึก</Button>
        </>
      )}
    >
      {!starting && (
        <div className="seg stock-kinds" role="group" aria-label="ปรับอย่างไร">
          {KINDS.map(([key, label]) => <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
        </div>
      )}
      <label className="field">
        <span>{starting ? 'ตอนนี้มีอยู่กี่ชิ้นหรือกี่จาน' : KINDS.find(([key]) => key === kind)[2]}</span>
        <input data-autofocus inputMode="numeric" autoComplete="off" value={qty} {...errors.input('qty')} onChange={(e) => setQty(e.target.value)} />
        {errors.message('qty')}
      </label>
      {!starting && (
        <p>มีอยู่ {item.stock.toLocaleString('th-TH')}{!onlyLowAt && !problems.qty && <> เปลี่ยนเป็น <strong>{after.toLocaleString('th-TH')}</strong></>}</p>
      )}
      <label className="field">
        <span>เตือนเมื่อเหลือไม่เกิน</span>
        <input inputMode="numeric" autoComplete="off" value={lowAt} {...errors.input('low_at')} onChange={(e) => setLowAt(e.target.value)} />
        {errors.message('low_at')}
      </label>
      {!starting && (
        <label className="field">
          <span>หมายเหตุ (ไม่บังคับ)</span>
          <input maxLength={200} placeholder="เช่น ของมาส่งรอบเช้า" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
    </Modal>
  );
}
