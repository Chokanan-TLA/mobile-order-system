import { useEffect, useRef } from 'react';

// Calls fn now and then every `ms` while the tab is visible. Used for the
// near real-time updates on the kitchen screen and the customer's order status.
export function usePolling(fn, ms, deps = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let timer;
    let newest = 0; // only this round starts another, however often somebody comes back
    const tick = async () => {
      const round = ++newest;
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try { await ref.current(); } catch { /* shown by caller */ }
      }
      if (round === newest) timer = setTimeout(tick, ms);
    };
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      newest = null;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
