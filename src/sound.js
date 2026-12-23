import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

// Alert sounds. A browser keeps a page silent until somebody has tapped it, so
// the first tap unlocks one audio context that every beep reuses.
let audio;
const listeners = new Set();
const isReady = () => audio?.state === 'running';

async function unlock() {
  if (isReady()) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.onstatechange = () => listeners.forEach((f) => f());
    await audio.resume();
  } catch { /* this browser cannot play sounds */ }
}

function onReadyChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Short double beep.
function beep() {
  if (!isReady()) return;
  for (const delay of [0, 0.25]) {
    const start = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.25, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.2);
  }
}

// The alert sound of one screen ('admin' or 'kitchen'). This device remembers
// whether it is on. `waiting`: it is on, but the browser wants a tap first.
export function useAlertSound(screen) {
  const key = `sound:${screen}`;
  const [on, setOn] = useState(() => localStorage.getItem(key) !== 'off');
  const waiting = !useSyncExternalStore(onReadyChange, isReady) && on;
  const known = useRef(null);

  useEffect(() => {
    document.addEventListener('click', unlock);
    return () => document.removeEventListener('click', unlock);
  }, []);

  const toggle = async () => {
    const next = waiting || !on; // tapping it while it waits means "yes, sound"
    localStorage.setItem(key, next ? 'on' : 'off');
    setOn(next);
    if (!next) return;
    await unlock();
    beep();
  };

  // Beeps when one of these alerts was not there the last time.
  const announce = (ids) => {
    if (on && known.current && ids.some((id) => !known.current.has(id))) beep();
    known.current = new Set(ids);
  };

  return { on, waiting, toggle, announce };
}
