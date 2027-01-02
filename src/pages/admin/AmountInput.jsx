import { inPacks, inUnits, parseAmount, totalOf } from '../../../shared/stock.js';

// What the two fields make together. They are easily read as the same amount in
// two units (2 packs, 24 bottles), so it says that they are added up.
function Sum({ item, value }) {
  const unit = item.unit?.trim() || 'หน่วย';
  const thing = { ...item, unit, pack_size: parseAmount(item.pack_size) };
  const total = totalOf(item, value);
  const sum = total > 0 && thing.pack_size > 1;
  if (sum && parseAmount(value.packs) > 0 && parseAmount(value.units) >= thing.pack_size) {
    return <p className="amount-sum warn">สองช่องนี้บวกกัน รวมเป็น {inUnits(thing, total)} ({inPacks(thing, total)}) ถ้ามีแค่ {inPacks(thing, totalOf(item, { packs: value.packs }))} ให้เว้นช่อง{unit}ว่างไว้</p>;
  }
  return <p className="amount-sum">{sum ? <>รวม <strong>{inUnits(thing, total)}</strong></> : `ช่อง${unit}ใส่เฉพาะเศษที่ไม่เต็ม${item.pack_name.trim()}`}</p>;
}

// An amount of something in stock. What is bought in a bigger unit gets two
// fields, "5 ลัง + 3 ขวด". `value` is { packs, units } as typed.
export default function AmountInput({ label, item, value, onChange, error = {}, autoFocus }) {
  const hasPacks = Boolean(item.pack_name?.trim());
  const set = (patch) => onChange({ ...value, ...patch });
  const focus = autoFocus ? { 'data-autofocus': true } : {};
  return (
    <fieldset className="amount">
      <legend>{label}</legend>
      {hasPacks && (
        <label>
          <input inputMode="decimal" autoComplete="off" aria-label={`${label} (${item.pack_name})`} value={value.packs} {...focus} {...error} onChange={(e) => set({ packs: e.target.value })} />
          <span>{item.pack_name}</span>
        </label>
      )}
      {hasPacks && <span className="plus">+</span>}
      <label>
        <input inputMode="decimal" autoComplete="off" aria-label={`${label} (${item.unit || 'หน่วย'})`} value={value.units} {...(hasPacks ? {} : focus)} {...error} onChange={(e) => set({ units: e.target.value })} />
        <span>{item.unit || 'หน่วย'}</span>
      </label>
      {hasPacks && <div role="status"><Sum item={item} value={value} /></div>}
    </fieldset>
  );
}

export const NO_AMOUNT = { packs: '', units: '' };
