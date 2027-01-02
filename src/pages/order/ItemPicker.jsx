import { useState } from 'react';
import { baht } from '../../api.js';
import Button from '../../components/Button.jsx';
import MenuImage from '../../components/MenuImage.jsx';
import Modal from '../../components/Modal.jsx';
import Stepper from '../../components/Stepper.jsx';
import { unitPrice } from './useCart.js';

// One dish: its options, a note for the kitchen and how many. `max`: how many more
// of it can be ordered.
export default function ItemPicker({ item, max, onClose, onAdd }) {
  const groups = item.options;
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(groups.map((g, gi) => [gi, g.required && g.max === 1 ? [g.choices.findIndex((c) => !c.out)].filter((ci) => ci >= 0) : []])),
  );
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  const toggle = (gi, ci) => {
    const g = groups[gi];
    setChoices((c) => {
      const chosen = c[gi];
      if (g.max === 1) return { ...c, [gi]: chosen[0] === ci && !g.required ? [] : [ci] };
      if (chosen.includes(ci)) return { ...c, [gi]: chosen.filter((x) => x !== ci) };
      return chosen.length < g.max ? { ...c, [gi]: [...chosen, ci] } : c;
    });
  };
  const missing = groups.find((g, gi) => g.required && !choices[gi].length);

  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={(
        <>
          <Stepper value={qty} min={1} max={Math.max(1, max)} onChange={setQty} />
          <Button kind="primary" className="grow" disabled={!!missing || qty > max} onClick={() => onAdd(item, { qty, choices, note: note.trim() })}>
            {qty > max ? (max ? `เพิ่มได้อีก ${max}` : 'อยู่ในตะกร้าครบแล้ว') : missing ? `เลือก${missing.name}` : `เพิ่มลงตะกร้า ${baht(unitPrice(item, choices) * qty)}`}
          </Button>
        </>
      )}
    >
      <MenuImage className="picker-img" src={item.image_url} placeholder={false} />
      <div>
        <div className="menu-price">{baht(item.price)}{item.left > 0 && <span className="menu-left">เหลือ {item.left}</span>}</div>
        {item.description && <p className="muted">{item.description}</p>}
      </div>
      {groups.map((g, gi) => (
        <fieldset key={gi} className="opt-group">
          <legend>
            {g.name}{' '}
            <span className={`tag ${g.required ? 'req' : ''}`}>{g.required ? 'ต้องเลือก' : 'ไม่บังคับ'}</span>
            {g.max > 1 && <span className="muted small"> เลือกได้สูงสุด {g.max}</span>}
          </legend>
          {g.choices.map((c, ci) => {
            const on = choices[gi].includes(ci);
            return (
              <label key={ci} className={`opt ${c.out ? 'opt-out' : ''}`}>
                {/* A chosen radio button only reacts to onClick. */}
                <input type={g.max === 1 ? 'radio' : 'checkbox'} name={`g${gi}`} checked={on} disabled={c.out} onChange={() => toggle(gi, ci)} onClick={() => g.max === 1 && !g.required && on && toggle(gi, ci)} />
                <span className="grow">{c.name}</span>
                {c.out && <span className="muted small">หมด</span>}
                {c.price > 0 && <span className="muted">+{baht(c.price)}</span>}
              </label>
            );
          })}
        </fieldset>
      ))}
      <label className="field">
        <span>หมายเหตุถึงครัว</span>
        <input value={note} maxLength={200} placeholder="เช่น ไม่ใส่ผักชี" onChange={(e) => setNote(e.target.value)} />
      </label>
    </Modal>
  );
}
