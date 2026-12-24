import { useState } from 'react';
import { api, getPin, setPin } from '../api.js';
import Button from './Button.jsx';
import HomeScreenApp from './HomeScreenApp.jsx';

// Asks for the staff PIN once per device and remembers it. The page behind it
// opens right away with a remembered PIN: the server checks the PIN with every
// request, and the page calls `expired` when it is no longer the right one.
// `app` ('kitchen' or 'admin') is the app that lands on the home screen, also when
// somebody adds it before signing in.
export default function StaffGate({ title, app, children }) {
  const [signedIn, setSignedIn] = useState(() => Boolean(getPin()));
  const [pin, setPinInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const signOut = (why) => {
    setPin('');
    setPinInput('');
    setError(why);
    setSignedIn(false);
  };
  if (signedIn) {
    return (
      <>
        <HomeScreenApp name={app} />
        {children({ logout: () => signOut(''), expired: () => signOut('PIN นี้ใช้ไม่ได้แล้ว กรุณาใส่ PIN ใหม่') })}
      </>
    );
  }

  const signIn = async (e) => {
    e.preventDefault();
    setChecking(true);
    setPin(pin);
    try {
      await api('/staff/login', { method: 'POST', staff: true });
      setSignedIn(true);
    } catch (err) {
      setPin('');
      setError(err.message);
    }
    setChecking(false);
  };

  return (
    <div className="center-msg">
      <HomeScreenApp name={app} />
      <form className="pin-box" onSubmit={signIn}>
        <h2>{title}</h2>
        <p className="muted">ใส่ PIN พนักงาน</p>
        <input type="password" inputMode="numeric" aria-label="PIN พนักงาน" autoFocus value={pin} onChange={(e) => setPinInput(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <Button kind="primary" type="submit" className="block" loading={checking}>เข้าสู่ระบบ</Button>
      </form>
    </div>
  );
}
