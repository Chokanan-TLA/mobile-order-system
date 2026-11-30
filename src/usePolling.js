import { useEffect, useRef } from 'react';

// Calls fn now and then every `ms` while the tab is visible. Used for the
// near real-time updates on the kitchen screen and the customer's order status.
export function usePolling(fn, ms, deps = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let timer;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') {
        try { await ref.current(); } catch { /* shown by caller */ }
      }
      if (!stopped) timer = setTimeout(tick, ms);
    };
    tick();
    const onVis = () => document.visibilityState === 'visible' && (clearTimeout(timer), tick());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
