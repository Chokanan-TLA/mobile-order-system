import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import Button from './Button.jsx';

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

// Open windows, the last one on top. Only that one reacts to the keyboard, so
// Esc in a confirm dialog does not also close the form behind it.
const stack = [];

function lockPageScroll(locked) {
  // Without the padding the page would jump sideways when its scrollbar goes.
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  document.documentElement.classList.toggle('modal-open', locked);
  document.body.style.paddingRight = locked && scrollbar ? `${scrollbar}px` : '';
}

function keepFocusInside(e, box) {
  const items = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
  const edge = e.shiftKey ? items[0] : items.at(-1);
  const active = document.activeElement;
  if (box.contains(active) && active !== edge && !(e.shiftKey && active === box)) return;
  e.preventDefault();
  (e.shiftKey ? items.at(-1) : items[0])?.focus();
}

// A window over the page. It closes with Esc, the X button or a click outside,
// keeps the keyboard focus inside and gives it back when it closes. The title
// and the footer stay in view while the content scrolls.
// With onSubmit the window is a form. Mark the element that should get the
// focus first with data-autofocus. `size`: 'sm' for a short question, 'lg' for
// a long form, which fills the whole screen of a phone.
export default function Modal({ title, onClose, onSubmit, footer, size = 'md', className = '', backdropClass = '', children }) {
  const titleId = useId();
  const boxRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pressedOutside = useRef(false);

  useEffect(() => {
    const box = boxRef.current;
    const focusedBefore = document.activeElement;
    const isTop = () => stack.at(-1) === box;
    if (!stack.length) lockPageScroll(true);
    stack.push(box);
    (box.querySelector('[data-autofocus]') ?? box).focus({ preventScroll: true });

    const onKeyDown = (e) => {
      if (!isTop() || e.isComposing) return;
      if (e.key === 'Tab') keepFocusInside(e, box);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeRef.current();
      }
    };
    const onFocusIn = (e) => { if (isTop() && !box.contains(e.target)) box.focus({ preventScroll: true }); };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      stack.splice(stack.indexOf(box), 1);
      if (!stack.length) lockPageScroll(false);
      focusedBefore?.focus?.({ preventScroll: true });
    };
  }, []);

  const Box = onSubmit ? 'form' : 'div';
  return createPortal(
    <div
      className={`modal-backdrop ${backdropClass}`}
      // Only a click that starts outside closes the window, not a text
      // selection that is dragged out of it.
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && pressedOutside.current) onClose(); }}
    >
      <Box
        ref={boxRef}
        className={`modal modal-${size} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onSubmit={onSubmit}
        noValidate={onSubmit ? true : undefined} // errors are shown under the fields
      >
        <header className="modal-head no-print">
          <h2 id={titleId}>{title}</h2>
          <Button kind="ghost" icon="close" className="only-icon" aria-label="ปิด" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot no-print">{footer}</footer>}
      </Box>
    </div>,
    document.body,
  );
}
