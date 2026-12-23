import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { confirmDialog } from './components/Dialog.jsx';

const askToLeave = () =>
  confirmDialog('สิ่งที่แก้ไว้ยังไม่ได้บันทึก ถ้าออกตอนนี้จะหายไป', {
    title: 'ออกโดยไม่บันทึก?', danger: true, okText: 'ออกโดยไม่บันทึก', cancelText: 'แก้ไขต่อ',
  });

// Asks before unsaved changes are lost: by going to another page, by closing
// the tab, and by closing a window with the function this returns.
export function useUnsavedWarning(dirty) {
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    askToLeave().then((leave) => (leave ? blocker.proceed() : blocker.reset()));
  }, [blocker]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault(); // the browser asks in its own words
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return async (close) => { if (!dirty || (await askToLeave())) close(); };
}
