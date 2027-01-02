import { useState } from 'react';
import { api } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import Switch from '../../components/Switch.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { useUnsavedWarning } from '../../useUnsavedWarning.js';
import { inPacks, inUnits, parseAmount, repacked, STOCK_GROUPS, stockItemErrors, totalOf, unitLocked } from '../../../shared/stock.js';
import AmountInput, { NO_AMOUNT } from './AmountInput.jsx';

const UNITS = ['ขวด', 'กระป๋อง', 'ตัว', 'ชิ้น', 'ฟอง', 'กรัม', 'กก.', 'ลิตร', 'ถุง', 'แพ็ก'];
const newUse = () => ({ menu_item_id: '', option_group: '', option_choice: '', qty: '1' });
export const newStockItem = () => ({ name: '', category: STOCK_GROUPS[0], unit: '', pack_name: '', pack_size: '', low_at: '', stops_sale: true, uses: [] });

// Which choice of the dish takes this, as the value of a <select>.
const choiceKey = (group, choice) => (group ? JSON.stringify([group, choice]) : '');
function choicesOf(dish, use) {
  const all = (dish?.options ?? []).flatMap((g) => g.choices.map((c) => [choiceKey(g.name, c.name), `เมื่อเลือก ${c.name}`]));
  const now = choiceKey(use.option_group, use.option_choice);
  // The options of the dish were changed since.
  return now && !all.some(([key]) => key === now) ? [...all, [now, `${use.option_choice} (ไม่มีตัวเลือกนี้แล้ว)`]] : all;
}

// Adds something to the stock, or changes what it is and which dishes use it.
export default function StockEditor({ item, dishes, onClose, onSaved, onRetire, onChangeAmount }) {
  const [f, setF] = useState(() => ({ ...item, pack_size: item.pack_size ?? '', low_at: item.low_at || '' }));
  const [start] = useState(f);
  const [amount, setAmount] = useState(NO_AMOUNT);
  const [saving, setSaving] = useState(false);
  const total = totalOf(f, amount);
  const errors = useFormErrors({
    ...stockItemErrors(f),
    ...(Number.isNaN(total) || total < 0 ? { qty: 'ใส่ตัวเลข 0 ขึ้นไป' } : {}),
  });
  const leave = useUnsavedWarning(JSON.stringify([f, amount]) !== JSON.stringify([start, NO_AMOUNT]));
  const close = () => leave(onClose);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setUse = (i, patch) => set({ uses: f.uses.map((u, n) => (n === i ? { ...u, ...patch } : u)) });
  const unit = f.unit.trim() || 'หน่วย';
  const size = parseAmount(f.pack_size);
  const pack = { ...f, unit, pack_name: f.pack_name.trim(), pack_size: size || null };
  const packDone = size > 1 ? pack.pack_name : !pack.pack_name && !String(f.pack_size).trim();
  const newPack = f.id && packDone && (pack.pack_name !== item.pack_name || pack.pack_size !== item.pack_size) ? pack : null;

  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    setSaving(true);
    try {
      await api(f.id ? `/admin/stock/${f.id}` : '/admin/stock', { method: f.id ? 'PUT' : 'POST', body: f.id ? f : { ...f, qty: total } });
      toast(`${f.id ? 'บันทึก' : 'เพิ่ม'} "${f.name.trim()}" แล้ว`);
      onSaved();
    } catch (err) {
      alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
      setSaving(false);
    }
  };
  const retire = async () => {
    const what = 'จะซ่อนจากรายการ ไม่ตัดสต็อกเมื่อลูกค้าสั่ง และไม่ปิดขายเมนู ยอดและประวัติยังอยู่ นำกลับมาใช้ได้ที่ตัวกรอง "เลิกใช้แล้ว"';
    if (await confirmDialog(what, { title: `เลิกใช้ "${item.name}"?`, okText: 'เลิกใช้' })) onRetire(item);
  };

  return (
    <Modal
      size="lg"
      title={f.id ? 'แก้ไขรายการสต็อก' : 'เพิ่มของเข้าสต็อก'}
      onClose={close}
      onSubmit={save}
      footer={(
        <>
          {f.id && <Button kind="ghost" onClick={retire}>เลิกใช้</Button>}
          <Button onClick={close}>ยกเลิก</Button>
          <Button kind="primary" type="submit" loading={saving}>บันทึก</Button>
        </>
      )}
    >
      <div className="form-grid">
        <label className="field"><span>ชื่อ *</span><input maxLength={100} placeholder="เช่น ปลานิล เบียร์ พริก" value={f.name} {...errors.input('name')} onChange={(e) => set({ name: e.target.value })} />{errors.message('name')}</label>
        <label className="field"><span>กลุ่ม</span>
          <select value={f.category} onChange={(e) => set({ category: e.target.value })}>{STOCK_GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
        </label>
        <label className="field"><span>นับเป็น *</span>
          <input className="lockable" maxLength={60} list="stock-units" placeholder="เช่น ขวด ตัว กรัม" disabled={f.unit_locked} value={f.unit} {...errors.input('unit')} onChange={(e) => set({ unit: e.target.value })} />
          <datalist id="stock-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          {f.unit_locked && <small className="muted small">{unitLocked(item)}</small>}
          {errors.message('unit')}
        </label>
        <div className="field">
          <span>ซื้อมาเป็นหน่วยใหญ่ (ไม่บังคับ)</span>
          <div className="pack">
            <span>1</span>
            <input aria-label="ชื่อหน่วยใหญ่" maxLength={60} placeholder="เช่น ลัง" value={f.pack_name} {...errors.input('pack_name')} onChange={(e) => set({ pack_name: e.target.value })} />
            <span>=</span>
            <input aria-label="หน่วยใหญ่มีกี่หน่วย" inputMode="decimal" autoComplete="off" placeholder="12" value={f.pack_size} {...errors.input('pack_size')} onChange={(e) => set({ pack_size: e.target.value })} />
            <span>{unit}</span>
          </div>
          <small className="muted small">ใช้แปลงหน่วยเท่านั้น ไม่ใช่จำนวนที่มีอยู่</small>
          {newPack && <p className="amount-sum" role="status"><strong>{repacked(item, newPack)}</strong></p>}
          {errors.message('pack_name')}{errors.message('pack_size')}
        </div>
        {f.id ? (
          <div className="field">
            <span>ตอนนี้มีอยู่</span>
            <div className="stock-now">
              <span><strong>{inPacks(item, item.qty)}</strong>{inPacks(item, item.qty) !== inUnits(item, item.qty) && ` (${inUnits(item, item.qty)})`}</span>
              <Button className="small" onClick={() => leave(() => onChangeAmount(item))}>ปรับสต็อก</Button>
            </div>
          </div>
        ) : (
          <div className="field">
            <AmountInput label="ตอนนี้มีอยู่" item={f} value={amount} error={errors.input('qty')} onChange={setAmount} />
            {errors.message('qty')}
          </div>
        )}
        <label className="field"><span>เตือนเมื่อเหลือไม่เกิน ({unit})</span>
          <input inputMode="decimal" autoComplete="off" placeholder="0" value={f.low_at} {...errors.input('low_at')} onChange={(e) => set({ low_at: e.target.value })} />
          <small className="muted small">{size > 1 && parseAmount(f.low_at) >= size && `เท่ากับ ${inPacks({ ...f, unit, pack_size: size }, parseAmount(f.low_at))} · `}เป็นแค่จุดเตือน ไม่ใช่จำนวนที่มีอยู่</small>
          {errors.message('low_at')}
        </label>
      </div>

      <h3>เมนูที่ใช้ของนี้</h3>
      <p className="muted small">เมื่อลูกค้าสั่ง ระบบจะตัดสต็อกให้ตามจำนวนนี้ ถ้าไม่ใส่เมนู ให้ปรับจำนวนเองที่หน้าสต็อก</p>
      {f.uses.map((use, i) => {
        const dish = dishes.find((d) => d.id === Number(use.menu_item_id));
        const choices = choicesOf(dish, use);
        return (
          <div key={i} className="opt-editor stock-use">
            <select aria-label="เมนู" value={use.menu_item_id} {...errors.input(`uses.${i}.menu_item_id`)} onChange={(e) => setUse(i, { menu_item_id: e.target.value, option_group: '', option_choice: '' })}>
              <option value="">— เลือกเมนู —</option>
              {dishes.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            {choices.length > 0 && (
              <select
                aria-label="ใช้เมื่อไร" value={choiceKey(use.option_group, use.option_choice)}
                onChange={(e) => { const [group, choice] = e.target.value ? JSON.parse(e.target.value) : ['', '']; setUse(i, { option_group: group, option_choice: choice }); }}
              >
                <option value="">ทุกครั้งที่สั่ง</option>
                {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            )}
            <label className="check">ใช้ <input className="w80" inputMode="decimal" autoComplete="off" aria-label="ใช้ต่อ 1 ที่" value={use.qty} {...errors.input(`uses.${i}.qty`)} onChange={(e) => setUse(i, { qty: e.target.value })} /> {unit}</label>
            <Button kind="ghost" icon="close" className="only-icon" aria-label={`ลบเมนู ${dish?.name ?? ''}`} onClick={() => set({ uses: f.uses.filter((_, n) => n !== i) })} />
            {errors.message(`uses.${i}.menu_item_id`)}{errors.message(`uses.${i}.qty`)}
          </div>
        );
      })}
      <div><Button icon="plus" onClick={() => set({ uses: [...f.uses, newUse()] })}>เพิ่มเมนูที่ใช้</Button></div>
      {f.uses.length > 0 && (
        <div>
          <Switch checked={f.stops_sale} onChange={(on) => set({ stops_sale: on })} label="เมื่อของหมด" on="ของหมดแล้วปิดขายเมนูให้เอง" off="ของหมดแล้วยังขายต่อได้ แค่เตือน" />
        </div>
      )}
    </Modal>
  );
}
