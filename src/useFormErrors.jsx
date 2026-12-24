import { useEffect, useId, useRef, useState } from 'react';

// Shows what is wrong in a form under its fields, instead of the browser's own
// popups. `problems` is { field: message } for what is filled in right now. It
// stays hidden until the form is submitted, and then follows what is typed.
export function useFormErrors(problems) {
  const id = useId();
  const form = useRef(null);
  const [refused, setRefused] = useState(0); // how often it was submitted with problems
  const shown = refused ? problems : {};

  useEffect(() => {
    if (!refused) return;
    const first = form.current.querySelector('[aria-invalid="true"], .field-error');
    first?.focus();
    first?.scrollIntoView({ block: 'center' });
  }, [refused]);

  return {
    // For onSubmit: true when nothing is wrong.
    check(e) {
      form.current = e.currentTarget;
      const ok = !Object.keys(problems).length;
      setRefused((n) => (ok ? 0 : n + 1));
      return ok;
    },
    // What the input of a field needs, and the message to put under it.
    input: (field) => (shown[field] ? { 'aria-invalid': true, 'aria-describedby': `${id}${field}` } : {}),
    message: (field) => shown[field] && <small id={`${id}${field}`} className="field-error">{shown[field]}</small>,
  };
}
