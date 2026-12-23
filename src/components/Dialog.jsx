import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';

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

export const confirmDialog = (message, options = {}) => open({ kind: 'confirm', title: 'ยืนยัน', message, ...options });
export const alertDialog = (message, options = {}) => open({ kind: 'alert', title: 'แจ้งเตือน', message, ...options });
export const promptDialog = (message, options = {}) => open({ kind: 'prompt', title: 'กรอกข้อมูล', message, ...options });

export function DialogHost() {
  const [queue, setQueue] = useState([]);
  const current = queue[0];
  const nextKey = useRef(0);

  useEffect(() => {
    show = (dialog) => setQueue((q) => [...q, { ...dialog, key: nextKey.current++ }]);
    waiting.splice(0).forEach(show);
    return () => { show = undefined; };
  }, []);

  if (!current) return null;
  const close = (result) => {
    current.resolve(result);
    setQueue((q) => q.slice(1));
  };
  return <DialogBox key={current.key} dialog={current} close={close} />;
}

function DialogBox({ dialog, close }) {
  const { kind, title, message, okText, cancelText = 'ยกเลิก', danger, defaultValue = '', placeholder, maxLength = 100 } = dialog;
  const [text, setText] = useState(defaultValue);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.select(), []);

  const cancel = () => close(kind === 'confirm' ? false : kind === 'prompt' ? null : undefined);
  const accept = () => close(kind === 'confirm' ? true : kind === 'prompt' ? text.trim() || null : undefined);

  return (
    <Modal
      className="dialog"
      backdropClass="no-print"
      title={title}
      onClose={cancel}
      onSubmit={(e) => { e.preventDefault(); accept(); }}
      footer={(
        <>
          {kind !== 'alert' && <button type="button" className="btn ghost" onClick={cancel}>{cancelText}</button>}
          <button className={`btn ${danger ? 'danger-solid' : 'primary'}`} data-autofocus={kind === 'prompt' ? undefined : true}>
            {okText ?? (kind === 'alert' ? 'ตกลง' : 'ยืนยัน')}
          </button>
        </>
      )}
    >
      {kind === 'prompt' ? (
        <label className="field">
          <span>{message}</span>
          <input ref={inputRef} data-autofocus value={text} placeholder={placeholder} maxLength={maxLength} onChange={(e) => setText(e.target.value)} />
        </label>
      ) : (
        <p className="dialog-msg">{message}</p>
      )}
    </Modal>
  );
}
