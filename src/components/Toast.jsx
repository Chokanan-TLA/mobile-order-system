import { useEffect, useRef, useState } from 'react';

let show = () => {};

// A short notice that something worked. It goes away by itself, so whatever
// needs an answer or must not be missed belongs in a dialog instead.
export const toast = (message) => show(message);

export function ToastHost() {
  const [current, setCurrent] = useState(null);
  const shown = useRef(0);

  useEffect(() => {
    show = (message) => setCurrent({ message, key: ++shown.current });
    return () => { show = () => {}; };
  }, []);
  useEffect(() => {
    if (!current) return undefined;
    const timer = setTimeout(() => setCurrent(null), Math.max(2500, current.message.length * 80));
    return () => clearTimeout(timer);
  }, [current]);

  return <div className="toast-area no-print" role="status">{current && <div key={current.key} className="toast">{current.message}</div>}</div>;
}
