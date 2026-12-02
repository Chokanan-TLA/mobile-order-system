import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// In-page replacements for window.confirm / alert / prompt. The browser's own
// dialogs look out of place and freeze the page while open (Vercel's toolbar
// reports that as a slow interaction), so every dialog goes through here.
// Each call returns a Promise: confirm -> true/false, prompt -> text or null.
let show;
const waiting = [];

function open(options) {
  return new Promise((resolve) => {
    const dialog = { ...options, resolve };
    if (show) show(dialog);
    else waiting.push(dialog);
  });
}

export const confirmDialog = (message, options = {}) => open({ kind: 'confirm', message, ...options });
export const alertDialog = (message, options = {}) => open({ kind: 'alert', message, ...options });
export const promptDialog = (message, options = {}) => open({ kind: 'prompt', message, ...options });

export function DialogHost() {
  const [queue, setQueue] = useState([]);
  const [text, setText] = useState('');
  const inputRef = useRef(null);
  const current = queue[0];

  useEffect(() => {
    show = (dialog) => setQueue((q) => [...q, dialog]);
    waiting.splice(0).forEach(show);
    return () => { show = undefined; };
  }, []);

  useEffect(() => {
    if (current?.kind === 'prompt') {
      setText(current.defaultValue ?? '');
      setTimeout(() => inputRef.current?.select(), 0);
    }
  }, [current]);

  if (!current) return null;

  const close = (ok) => {
    const value = current.kind === 'prompt' ? (ok ? text.trim() || null : null) : current.kind === 'confirm' ? ok : undefined;
    current.resolve(value);
    setQueue((q) => q.slice(1));
  };
  const cancellable = current.kind !== 'alert';

  return createPortal(
    <div
      className="modal-backdrop dialog-backdrop no-print"
      onClick={() => close(!cancellable)}
      onKeyDown={(e) => { if (e.key === 'Escape') close(!cancellable); }}
    >
      <form
        className="modal dialog"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); close(true); }}
      >
        {current.icon && <div className="dialog-icon">{current.icon}</div>}
        {current.title && <h2>{current.title}</h2>}
        {current.message && <p className="dialog-msg">{current.message}</p>}
        {current.kind === 'prompt' && (
          <input ref={inputRef} autoFocus value={text} placeholder={current.placeholder} maxLength={current.maxLength ?? 100} onChange={(e) => setText(e.target.value)} />
        )}
        <div className="row gap end">
          {cancellable && <button type="button" className="btn ghost" onClick={() => close(false)}>{current.cancelText ?? 'ยกเลิก'}</button>}
          <button className={`btn ${current.danger ? 'danger-solid' : 'primary'}`} autoFocus={current.kind !== 'prompt'}>
            {current.okText ?? (current.kind === 'alert' ? 'ตกลง' : 'ยืนยัน')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
