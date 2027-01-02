// An amount of something in stock. What is bought in a bigger unit gets two
// fields, "5 ลัง 3 ขวด". `value` is { packs, units } as typed.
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
      <label>
        <input inputMode="decimal" autoComplete="off" aria-label={`${label} (${item.unit || 'หน่วย'})`} value={value.units} {...(hasPacks ? {} : focus)} {...error} onChange={(e) => set({ units: e.target.value })} />
        <span>{item.unit || 'หน่วย'}</span>
      </label>
    </fieldset>
  );
}

export const NO_AMOUNT = { packs: '', units: '' };
