import { useRef, useState } from 'react';
import { api } from './api.js';
import { alertDialog } from './components/Dialog.jsx';
import { usePolling } from './usePolling.js';

// Data that several staff screens share and change: asks for `path` every `ms`
// while the page is visible.
export function useLiveData(path, ms, { initial, onData, onSignedOut }) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const newest = useRef(0);
  const saving = useRef(0);

  const reload = async () => {
    const request = ++newest.current;
    try {
      const next = await api(path, { staff: true });
      // Too old: asked again since, or a change is just being saved.
      if (request !== newest.current || saving.current) return;
      onData(next);
      setData(next);
      setOffline(false);
    } catch (e) {
      if (e.status === 401) onSignedOut();
      else setOffline(true);
    }
  };
  usePolling(reload, ms);

  // Shows a change right away, saves it, then asks for the real state.
  const change = async (update, save) => {
    setData(update);
    saving.current++;
    try {
      await save();
    } catch (e) {
      alertDialog(e.message);
    }
    saving.current--;
    await reload();
  };

  return { data, offline, reload, change };
}
