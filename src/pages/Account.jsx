// The two pages outside the back office that end with a new password: making the
// account of the first owner (/setup), and the link that a new manager gets, or
// somebody who forgot the password (/set-password#...).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { forgetSession } from '../session.js';
import { useFormErrors } from '../useFormErrors.jsx';
import Button from '../components/Button.jsx';
import Loading from '../components/Loading.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { emailError, MIN_PASSWORD, passwordError } from '../../shared/password.js';

const PASSWORD_HINT = `อย่างน้อย ${MIN_PASSWORD} ตัวอักษร ไม่ใช่ตัวเลขล้วน`;

function useSaving(path, next) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (body) => {
    setSaving(true);
    setError('');
    try {
      await api(path, { method: 'POST', body });
      forgetSession(); // it is somebody else now
      navigate(next, { replace: true });
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };
  return { save, saving, error: error && <p className="error" role="alert">{error}</p> };
}

export function Setup() {
  const [open, setOpen] = useState(null);
  const [failed, setFailed] = useState('');
  const load = () => {
    setFailed('');
    api('/staff/session').then((s) => setOpen(s.setup), (e) => setFailed(e.message));
  };
  useEffect(load, []);
  const [form, setForm] = useState({ code: '', name: '', email: '', password: '' });
  const { save, saving, error } = useSaving('/staff/setup', '/admin/staff');
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value?.target ? value.target.value : value }));

  const problems = Object.fromEntries(Object.entries({
    code: form.code.trim() ? '' : 'ใส่รหัสตั้งต้น',
    name: form.name.trim() ? '' : 'ใส่ชื่อของคุณ',
    email: emailError(form.email),
    password: passwordError(form.password),
  }).filter(([, problem]) => problem));
  const errors = useFormErrors(problems);

  if (open === null) return <div className="center-msg"><Loading error={failed} onRetry={load} /></div>;
  if (!open) {
    return (
      <div className="center-msg">
        <h1>ตั้งบัญชีเจ้าของร้านไม่ได้ในตอนนี้</h1>
        <p className="muted">ร้านนี้มีเจ้าของแล้ว หรือยังไม่ได้ตั้งค่า OWNER_SETUP_CODE ที่เซิร์ฟเวอร์</p>
        <Link className="btn primary" to="/admin">ไปหน้าเข้าสู่ระบบ</Link>
      </div>
    );
  }
  return (
    <div className="center-msg">
      <form className="pin-box" noValidate onSubmit={(e) => { e.preventDefault(); if (errors.check(e)) save(form); }}>
        <h1>ตั้งบัญชีเจ้าของร้าน</h1>
        <label className="field">
          <span>รหัสตั้งต้น (ค่า OWNER_SETUP_CODE ที่ตั้งไว้ใน Vercel)</span>
          <input type="password" autoComplete="off" value={form.code} {...errors.input('code')} onChange={set('code')} />
          {errors.message('code')}
        </label>
        <label className="field">
          <span>ชื่อของคุณ</span>
          <input autoComplete="name" maxLength={60} value={form.name} {...errors.input('name')} onChange={set('name')} />
          {errors.message('name')}
        </label>
        <label className="field">
          <span>อีเมล (ใช้เข้าสู่ระบบ)</span>
          <input type="email" autoComplete="username" value={form.email} {...errors.input('email')} onChange={set('email')} />
          {errors.message('email')}
        </label>
        <PasswordField isNew label={`รหัสผ่านใหม่ (${PASSWORD_HINT})`} value={form.password} onChange={set('password')} input={errors.input('password')} message={errors.message('password')} />
        {error}
        <Button kind="primary" type="submit" className="block" loading={saving}>สร้างบัญชี</Button>
      </form>
    </div>
  );
}

export function SetPassword() {
  // After the # and not in the address itself, because that part never reaches a
  // server or its logs. It also goes from the address bar and the history.
  const [token] = useState(() => window.location.hash.slice(1));
  useEffect(() => { window.history.replaceState(window.history.state, '', window.location.pathname); }, []);
  const [person, setPerson] = useState(null);
  const [failed, setFailed] = useState('');
  const load = () => {
    setFailed('');
    api('/staff/link', { method: 'POST', body: { token } }).then(setPerson, (e) => setFailed(e.message));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [password, setPassword] = useState('');
  const { save, saving, error } = useSaving('/staff/link/password', '/admin');
  const problem = passwordError(password);
  const errors = useFormErrors(problem ? { password: problem } : {});

  if (failed) {
    return (
      <div className="center-msg">
        <h1>ใช้ลิงก์นี้ไม่ได้</h1>
        <p className="error" role="alert">{failed}</p>
        <Link className="btn primary" to="/admin">ไปหน้าเข้าสู่ระบบ</Link>
      </div>
    );
  }
  if (!person) return <div className="center-msg"><Loading /></div>;
  return (
    <div className="center-msg">
      <form className="pin-box" noValidate onSubmit={(e) => { e.preventDefault(); if (errors.check(e)) save({ token, password }); }}>
        <h1>ตั้งรหัสผ่าน</h1>
        <p>สวัสดี <strong>{person.name}</strong></p>
        {/* Password managers save it under this address. */}
        <label className="field"><span>อีเมลที่ใช้เข้าสู่ระบบ</span><input type="email" autoComplete="username" readOnly value={person.email} /></label>
        <PasswordField isNew label={`รหัสผ่านใหม่ (${PASSWORD_HINT})`} value={password} onChange={setPassword} input={errors.input('password')} message={errors.message('password')} />
        {error}
        <Button kind="primary" type="submit" className="block" loading={saving}>บันทึกและเข้าสู่ระบบ</Button>
      </form>
    </div>
  );
}
