import { useEffect, useState } from 'react';
import { api, getPin, setPin } from '../api.js';

// Asks for the staff PIN once per device and remembers it.
export default function StaffGate({ title, children }) {
  const [ok, setOk] = useState(null);
  const [pin, setPinInput] = useState('');
  const [error, setError] = useState('');

  const signIn = async (staffPin) => {
    setPin(staffPin);
    try {
      await api('/staff/login', { method: 'POST', staff: true });
      setOk(true);
      setError('');
    } catch (e) {
      if (e.status === 401) setPin(''); // a bad connection does not sign this device out
      setError(e.message);
      setOk(false);
    }
  };

  useEffect(() => {
    if (getPin()) signIn(getPin());
    else setOk(false);
  }, []);

  if (ok === null) return <div className="center-msg"><div className="spinner" /></div>;
  if (ok) return children({ logout: () => { setPin(''); setOk(false); } });

  return (
    <div className="center-msg">
      <form className="pin-box" onSubmit={(e) => { e.preventDefault(); signIn(pin); }}>
        <h2>{title}</h2>
        <p className="muted">ใส่ PIN พนักงาน</p>
        <input type="password" inputMode="numeric" aria-label="PIN พนักงาน" autoFocus value={pin} onChange={(e) => setPinInput(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block">เข้าสู่ระบบ</button>
      </form>
    </div>
  );
}
