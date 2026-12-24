import { useRef, useState } from 'react';
import { apiIfNew } from './api.js';
import { alertDialog } from './components/Dialog.jsx';
import { toast } from './components/Toast.jsx';
import { usePolling } from './usePolling.js';

// Data that other people change too: asks for `path` every `ms` while the page
// is visible. `data` is `initial` until the first answer. `error` is why the
// last try failed, or null.
export function useLiveData(path, ms, { initial = null, staff = false, onData, onSignedOut } = {}) {
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState([]); // changes on their way to the server
  const [error, setError] = useState(null);
  const newest = useRef(0);
  const version = useRef(null); // of `saved`

  const reload = async () => {
    const request = ++newest.current;
    try {
      const answer = await apiIfNew(path, version.current, { staff });
      if (request !== newest.current) return; // asked again since: this one is too old
      setError(null);
      if (!answer) return;
      version.current = answer.version;
      onData?.(answer.data);
      setSaved(answer.data);
    } catch (e) {
      if (request !== newest.current) return;
      if (e.status === 401 && onSignedOut) onSignedOut();
      else setError(e);
    }
  };
  usePolling(reload, ms, [path]);

  // Shows a change right away and saves it. When that fails, the change is
  // taken back and the person is told. Returns whether it was saved.
  const change = async (update, save, done) => {
    setSaving((list) => [...list, update]);
    let ok = true;
    try {
      await save();
      version.current = null; // whatever comes next is news
      setSaved(update);
      if (done) toast(done);
    } catch (e) {
      ok = false;
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
    }
    setSaving((list) => list.filter((u) => u !== update));
    reload();
    return ok;
  };

  const data = saved && saving.reduce((shown, update) => update(shown), saved);
  return { data, error, reload, change };
}
