import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { alertDialog } from './Dialog.jsx';
import { knownSession, forgetSession, loadSession, signOut } from '../session.js';
import HomeScreenApp from './HomeScreenApp.jsx';
import Loading from './Loading.jsx';
import SignIn from './SignIn.jsx';

// Shows a staff page to who is signed in, and otherwise the page to sign in.
// `app` ('kitchen' or 'admin') is the app that lands on the home screen, also when
// somebody adds it before signing in. The children get { me, info, logout, expired }:
// `info` is what the server says (sessionInfo in accounts.js), `me` the person in
// it, and the page calls `expired` when the server no longer lets it in.
export default function StaffGate(props) {
  // Another shop is another start.
  return <Gate key={useParams().slug ?? ''} {...props} />;
}

function Gate({ title, app, onlyEmail, children }) {
  const [info, setInfo] = useState(knownSession);
  const [error, setError] = useState('');
  const [why, setWhy] = useState(''); // why somebody has to sign in again

  const load = async (reason = '') => {
    setError('');
    try {
      const next = await loadSession();
      setWhy(next.user ? '' : reason);
      setInfo(next);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => { if (!info) load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const logout = async () => {
    try {
      await signOut();
      await load();
    } catch (e) {
      alertDialog(e.message, { title: 'ออกจากระบบไม่สำเร็จ' });
    }
  };
  const expired = () => {
    forgetSession();
    load('หมดเวลาเข้าใช้งานแล้ว กรุณาเข้าสู่ระบบอีกครั้ง');
  };

  return (
    <>
      {app && <HomeScreenApp name={app} />}
      {!info && <div className="center-msg"><Loading error={error} onRetry={() => load()} /></div>}
      {info?.user && children({ me: info.user, info, logout, expired })}
      {info && !info.user && <SignIn title={title} info={onlyEmail ? { ...info, device: null, shared_pin: false, setup: false } : info} why={why} onSignedIn={() => loadSession().then(setInfo)} />}
    </>
  );
}
