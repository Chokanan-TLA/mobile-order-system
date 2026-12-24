import { useEffect, useState } from 'react';

// The current time, renewed every 15 seconds, for "5 minutes ago" texts.
export function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  // Something may have happened since the last tick: never in the future.
  return Math.max(now, Date.now() - 15000);
}
