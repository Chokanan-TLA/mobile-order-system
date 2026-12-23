import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// Loads what a staff page shows. While another path is loading, `data` is still
// the previous answer and `loading` is true.
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const newest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++newest.current;
    setState((s) => ({ ...s, loading: true }));
    let next;
    try {
      next = { data: await api(path, { staff: true }), error: '', loading: false };
    } catch (e) {
      next = { error: e.message, loading: false };
    }
    // An older answer may arrive after a newer one.
    if (request === newest.current) setState((s) => ({ ...s, ...next }));
  }, [path]);

  useEffect(() => { reload(); }, [reload]);
  const setData = useCallback((change) => setState((s) => ({ ...s, data: change(s.data) })), []);
  return { ...state, reload, setData };
}
