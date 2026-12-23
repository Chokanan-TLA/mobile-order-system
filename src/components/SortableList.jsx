import { useEffect, useRef, useState } from 'react';

const moved = (items, from, to) => {
  const next = items.filter((_, i) => i !== from);
  next.splice(to, 0, items[from]);
  return next;
};

// A list whose rows can be put in another order: drag a row by its handle (mouse
// or finger), or press the up and down keys while the handle has the focus.
// renderItem(item, handleProps) gives the row; put handleProps on its handle.
export default function SortableList({ items, onSort, renderItem, className = '', rowClass = () => '' }) {
  const listRef = useRef(null);
  const [drag, setDrag] = useState(null); // { from, to, offset, height }
  const [spoken, setSpoken] = useState('');
  const focusId = useRef(null);

  // Moving a row takes the focus off its handle; give it back.
  useEffect(() => {
    if (focusId.current === null) return;
    listRef.current.querySelector(`[data-handle="${focusId.current}"]`)?.focus();
    focusId.current = null;
  }, [items]);

  const startDrag = (e, from) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const handle = e.currentTarget;
    const { pointerId } = e;
    handle.setPointerCapture(pointerId);

    const rows = [...listRef.current.children].map((el) => el.getBoundingClientRect());
    const middles = rows.map((r) => r.top + r.height / 2 + window.scrollY);
    const startY = e.clientY + window.scrollY;
    const height = rows.length > 1 ? Math.abs(rows[1].top - rows[0].top) - rows[0].height + rows[from].height : 0; // with the gap
    let pointerY = e.clientY;
    let to = from;
    let frame;

    const place = () => {
      const offset = pointerY + window.scrollY - startY;
      to = middles.filter((middle, i) => i !== from && middle < middles[from] + offset).length;
      setDrag({ from, to, offset, height });
    };
    // Runs every frame: near the top or bottom of the screen the page scrolls
    // along, also when the pointer itself holds still.
    const follow = () => {
      const speed = pointerY < 110 ? pointerY - 110 : Math.max(0, pointerY - (window.innerHeight - 110));
      if (speed) window.scrollBy(0, Math.max(-14, Math.min(14, speed / 6)));
      place();
      frame = requestAnimationFrame(follow);
    };
    const onMove = (ev) => { pointerY = ev.clientY; };
    const finish = (save) => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey);
      setDrag(null);
      if (save && to !== from) onSort(moved(items, from, to));
    };
    const onUp = (ev) => { pointerY = ev.clientY; place(); finish(true); };
    const onCancel = () => finish(false);
    const onKey = (ev) => ev.key === 'Escape' && finish(false);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKey);
    follow();
  };

  const moveByKey = (e, from) => {
    const to = from + { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (Number.isNaN(to)) return;
    e.preventDefault();
    if (to < 0 || to >= items.length) return;
    focusId.current = items[from].id;
    setSpoken(`${items[from].name} อยู่ลำดับที่ ${to + 1} จาก ${items.length}`);
    onSort(moved(items, from, to));
  };

  const shift = (i) => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${drag.offset}px)` };
    if (i > drag.from && i <= drag.to) return { transform: `translateY(${-drag.height}px)` };
    if (i < drag.from && i >= drag.to) return { transform: `translateY(${drag.height}px)` };
    return undefined;
  };

  return (
    <>
      <ul ref={listRef} className={`${className} ${drag ? 'sorting' : ''}`}>
        {items.map((item, i) => (
          <li key={item.id} style={shift(i)} className={`${rowClass(item)} ${drag?.from === i ? 'dragged' : ''}`}>
            {renderItem(item, onSort && {
              'data-handle': item.id,
              'aria-label': `เปลี่ยนลำดับ ${item.name} (ลาก หรือกดปุ่มลูกศรขึ้น/ลง)`,
              onPointerDown: (e) => startDrag(e, i),
              onKeyDown: (e) => moveByKey(e, i),
            })}
          </li>
        ))}
      </ul>
      <div className="sr-only" aria-live="polite">{spoken}</div>
    </>
  );
}
