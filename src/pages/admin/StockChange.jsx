import { useState } from 'react';
import { api } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { changeError, inPacks, OUT_REASONS, reasonErrors, round3, totalOf } from '../../../shared/stock.js';
import AmountInput, { NO_AMOUNT } from './AmountInput.jsx';

const KINDS = [['in', 'รับเข้า', 'ซื้อมาเท่าไร'], ['out', 'ตัดออก', 'เสีย หาย หรือใช้ไปเท่าไร'], ['count', 'นับใหม่', 'นับได้จริงเท่าไร']];

// Goods came in, something was used up, or somebody counted what there is.
export default function StockChange({ item: opened, onClose: leave, onSaved }) {
  const [item, setItem] = useState(opened);
  const [changed, setChanged] = useState(''); // what the server says when the amount is another one by now
  const onClose = changed ? onSaved : leave;
  const [kind, setKind] = useState('in');
  const [amount, setAmount] = useState(NO_AMOUNT);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const total = totalOf(item, amount);
  const problem = changeError(item, kind, total);
  const errors = useFormErrors({ ...(problem ? { qty: problem } : {}), ...reasonErrors(kind, reason, note) });
  const tooMuch = kind === 'out' && total > item.qty; // said while it is typed
  const after = { in: item.qty + total, out: item.qty - total, count: total }[kind];

  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    setSaving(true);
    try {
      const saved = await api(`/admin/stock/${item.id}/moves`, { method: 'POST', body: { kind, qty: total, note, reason, seen: item.qty } });
      toast(`${item.name}: เหลือ ${inPacks(saved, saved.qty)}`);
      onSaved();
    } catch (err) {
      if (err.data?.item) {
        setItem(err.data.item);
        setChanged(err.message);
      } else {
        alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
      }
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`ปรับสต็อก ${item.name}`}
      onClose={onClose}
      onSubmit={save}
      footer={(
        <>
          <Button onClick={onClose}>ยกเลิก</Button>
          <Button kind="primary" type="submit" loading={saving}>บันทึก</Button>
        </>
      )}
    >
      <div className="seg" role="group" aria-label="ปรับอย่างไร">
        {KINDS.map(([key, label]) => <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
      </div>
      <div className="field">
        <AmountInput label={KINDS.find(([key]) => key === kind)[2]} item={item} value={amount} error={tooMuch ? { 'aria-invalid': true, 'aria-describedby': 'stock-too-much' } : errors.input('qty')} onChange={setAmount} autoFocus />
        {tooMuch ? <small id="stock-too-much" role="alert" className="field-error">{problem}</small> : errors.message('qty')}
      </div>
      {changed && kind === 'count' && <p role="alert" className="amount-sum warn">{changed}</p>}
      <p>ตอนนี้เหลือ {inPacks(item, item.qty)}{!problem && <> เปลี่ยนเป็น <strong>{inPacks(item, round3(after))}</strong></>}</p>
      {kind === 'out' && (
        <label className="field">
          <span>เหตุผล *</span>
          <select value={reason} {...errors.input('reason')} onChange={(e) => setReason(e.target.value)}>
            <option value="">— เลือกเหตุผล —</option>
            {OUT_REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
          {errors.message('reason')}
        </label>
      )}
      <label className="field">
        <span>{kind === 'out' && reason === OUT_REASONS.at(-1) ? 'หมายเหตุ *' : 'หมายเหตุ (ไม่บังคับ)'}</span>
        <input maxLength={200} placeholder={kind === 'in' ? 'เช่น ของมาส่งรอบเช้า' : ''} value={note} {...errors.input('note')} onChange={(e) => setNote(e.target.value)} />
        {errors.message('note')}
      </label>
    </Modal>
  );
}
