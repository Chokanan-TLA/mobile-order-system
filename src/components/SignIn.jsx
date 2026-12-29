import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { ROLE_LABEL } from '../session.js';
import Button from './Button.jsx';
import PasswordField from './PasswordField.jsx';

// The ways to sign in: a PIN of one's own on a device of the shop, or an email
// address with a password.
const WAYS = { people: 'เข้าด้วยชื่อและ PIN', email: 'เข้าด้วยอีเมล' };

// `info` is what the server says about this browser (session.js). `onlyEmail`: a
// page that nobody with a PIN has business on.
export default function SignIn({ title, info, why, onlyEmail, onSignedIn }) {
  const { device, setup } = onlyEmail ? {} : info;
  // Also where a PIN does not work yet: there it says what to do about it.
  const open = onlyEmail ? ['email'] : ['people', 'email'];
  const [way, setWay] = useState(device ? 'people' : 'email');
  const [error, setError] = useState(why);
  const [checking, setChecking] = useState(false);

  const signIn = async (path, body) => {
    setChecking(true);
    setError('');
    try {
      await api(`/staff/${path}`, { method: 'POST', body });
      await onSignedIn();
    } catch (e) {
      setError(e.message);
      setChecking(false);
      throw e;
    }
  };
  const Way = { people: People, email: Email }[way];

  return (
    <div className="center-msg">
      <div className="pin-box">
        <h1>{title}</h1>
        {device && <p className="muted">{device.shop_name || 'ร้านของคุณ'} · {device.name}</p>}
        <Way
          key={way} device={device} checking={checking} signIn={signIn} clearError={() => setError('')}
          error={error && <p className="error" role="alert">{error}</p>}
        />
        <div className="other-ways">
          {open.filter((w) => w !== way).map((w) => (
            <Button key={w} kind="ghost" onClick={() => { setWay(w); setError(''); }}>{WAYS[w]}</Button>
          ))}
          {setup && <Link className="btn ghost" to="/setup">ตั้งบัญชีเจ้าของร้าน</Link>}
        </div>
      </div>
    </div>
  );
}

function PinForm({ label, checking, error, onSubmit }) {
  const [pin, setPin] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!pin || checking) return;
    await onSubmit(pin).catch(() => setPin(''));
  };
  return (
    <form onSubmit={submit}>
      <input
        className="pin" type="password" inputMode="numeric" autoComplete="off" aria-label={label} autoFocus
        value={pin} onChange={(e) => setPin(e.target.value)}
      />
      {error}
      <Button kind="primary" type="submit" className="block" loading={checking}>เข้าสู่ระบบ</Button>
    </form>
  );
}

function People({ device, checking, error, signIn, clearError }) {
  const [person, setPerson] = useState(null);
  if (!device) return <>{error}<NotBound /></>;
  if (!device.people.length) return <>{error}<p className="muted">ยังไม่มีแคชเชียร์หรือพนักงานครัว ให้เจ้าของร้านเพิ่มที่ หลังร้าน &gt; พนักงาน</p></>;
  if (!person) {
    return (
      <>
        <p className="muted">แตะชื่อของคุณ</p>
        {error}
        <ul className="plain people-pick">
          {device.people.map((p) => (
            <li key={p.id}>
              <Button className="block" onClick={() => { setPerson(p); clearError(); }}>
                <span className="grow one-line">{p.name}</span><span className="muted small">{ROLE_LABEL[p.role]}</span>
              </Button>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <>
      <p>PIN ของ <strong>{person.name}</strong></p>
      <PinForm label={`PIN ของ ${person.name}`} checking={checking} error={error} onSubmit={(pin) => signIn('pin', { user_id: person.id, pin })} />
      <Button kind="ghost" icon="back" onClick={() => { setPerson(null); clearError(); }}>เลือกชื่อใหม่</Button>
    </>
  );
}

// Most often another browser than the one that was bound, or the app on the home
// screen of an iPhone, which has cookies of its own.
function NotBound() {
  return (
    <div className="not-bound">
      <p><strong>เครื่องนี้ยังไม่ได้ผูกกับร้าน จึงยังใช้ PIN ไม่ได้</strong></p>
      <ol>
        <li>เจ้าของร้านหรือผู้จัดการเข้าด้วยอีเมลบนเครื่องนี้</li>
        <li>เปิด หลังร้าน &gt; พนักงาน แล้วกด &quot;ผูกเครื่องนี้&quot;</li>
        <li>ออกจากระบบ แล้วพนักงานแตะชื่อตัวเองและใส่ PIN</li>
      </ol>
      <p className="muted small">ถ้าเคยผูกแล้ว ให้เปิดด้วยเบราว์เซอร์เดิมที่ผูกไว้ เบราว์เซอร์อื่น โหมดส่วนตัว หรือแอปบนหน้าจอหลักต้องผูกแยก</p>
    </div>
  );
}

function Email({ checking, error, signIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (email.trim() && password && !checking) signIn('sign-in', { email, password }).catch(() => {});
  };
  return (
    <form onSubmit={submit} noValidate>
      <label className="field">
        <span>อีเมล</span>
        <input type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <PasswordField label="รหัสผ่าน" value={password} onChange={setPassword} />
      {error}
      <Button kind="primary" type="submit" className="block" loading={checking}>เข้าสู่ระบบ</Button>
      <p className="muted small">สำหรับเจ้าของร้านและผู้จัดการ ลืมรหัสผ่านให้เจ้าของร้านออกลิงก์ใหม่ให้</p>
    </form>
  );
}
