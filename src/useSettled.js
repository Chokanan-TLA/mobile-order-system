import { useEffect, useState } from 'react';

// `value`, but only after it stopped changing for a moment: a search box asks
// the server once per word, not once per letter.
export function useSettled(value, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
