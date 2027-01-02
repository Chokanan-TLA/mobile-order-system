// For owners of restaurants who want a shop here: the form (/apply), and the page
// that shows what became of it (/apply/status#...). Nobody is signed in. The
// system sends no email, so that page is also where they choose a password.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, dateTime } from '../api.js';
import { copyText } from '../copy.js';
import { useFormErrors } from '../useFormErrors.jsx';
import Button from '../components/Button.jsx';
import { alertDialog, confirmDialog } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';
import Loading from '../components/Loading.jsx';
import { applicationErrors, KEEP_DAYS, KINDS, LONGEST, PROVINCES, TABLES } from '../../shared/application.js';

// The secret of the application that was sent from this phone, to find it again.
const KEPT = 'shop-application';
const kept = {
  get() { try { return localStorage.getItem(KEPT) ?? ''; } catch { return ''; } },
  set(token) { try { localStorage.setItem(KEPT, token); } catch { /* the address of the page still has it */ } },
  forget() { try { localStorage.removeItem(KEPT); } catch { /* nothing was kept */ } },
};

function useTitle(title) {
  useEffect(() => {
    document.title = title;
    return () => { document.title = 'Mobile Order'; };
  }, [title]);
}

const EMPTY = { shop_name: '', kind: '', province: '', table_count: '', page_url: '', name: '', phone: '', line_id: '', email: '', message: '', fax: '', consent: false };

export function Apply() {
  useTitle('สมัครเปิดร้าน');
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sentBefore] = useState(kept.get);
  const errors = useFormErrors(applicationErrors(form));
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const send = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || sending) return;
    setSending(true);
    setError('');
    try {
      const { token } = await api('/applications', { method: 'POST', body: form });
      kept.set(token);
      navigate(`/apply/status#${token}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };
  const field = (name, label, input = {}) => (
    <label className="field">
      <span>{label}</span>
      <input maxLength={LONGEST[name]} value={form[name]} {...input} {...errors.input(name)} onChange={set(name)} />
      {errors.message(name)}
    </label>
  );
  const choice = (name, label, choices, none) => (
    <label className="field">
      <span>{label}</span>
      <select value={form[name]} {...errors.input(name)} onChange={set(name)}>
        <option value="">{none}</option>
        {choices.map((c) => <option key={c}>{c}</option>)}
      </select>
      {errors.message(name)}
    </label>
  );

  return (
    <main className="apply">
      <header>
        <h1>สมัครเปิดร้านกับ Mobile Order</h1>
        <p className="muted">ลูกค้าสแกน QR ที่โต๊ะ ดูเมนู และสั่งอาหารเข้าครัวได้เอง กรอกข้อมูลด้านล่าง ผู้ดูแลระบบจะตรวจก่อนเปิดร้านให้</p>
      </header>
      {sentBefore && (
        <p className="note-box">เครื่องนี้เคยส่งใบสมัครแล้ว <Link className="link" to="/apply/status">ดูสถานะใบสมัคร</Link></p>
      )}
      <form className="apply" noValidate onSubmit={send}>
        <section className="card settings-card">
          <h2>ร้านของคุณ</h2>
          {field('shop_name', 'ชื่อร้าน (ลูกค้าจะเห็นชื่อนี้)', { autoComplete: 'organization' })}
          <div className="form-grid">
            {choice('kind', 'ประเภทร้าน', KINDS, 'เลือกประเภท')}
            {choice('province', 'จังหวัด', PROVINCES, 'เลือกจังหวัด')}
          </div>
          {choice('table_count', 'จำนวนโต๊ะ (ไม่บังคับ)', TABLES, 'ยังไม่แน่ใจ')}
          {field('page_url', 'เพจร้านหรือลิงก์ Google Maps (ไม่บังคับ)', { inputMode: 'url', autoComplete: 'off', autoCapitalize: 'none', spellCheck: false, placeholder: 'เช่น facebook.com/ชื่อเพจ' })}
        </section>
        <section className="card settings-card">
          <h2>ติดต่อคุณ</h2>
          {field('name', 'ชื่อเจ้าของร้าน', { autoComplete: 'name' })}
          <div className="form-grid">
            {field('phone', 'เบอร์โทร', { type: 'tel', autoComplete: 'tel' })}
            {field('line_id', 'LINE ID (ไม่บังคับ)', { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false })}
          </div>
          {field('email', 'อีเมล (จะใช้เข้าสู่ระบบหลังร้าน)', { type: 'email', autoComplete: 'email' })}
          <label className="field">
            <span>อยากบอกอะไรเพิ่ม (ไม่บังคับ)</span>
            <textarea rows={3} maxLength={LONGEST.message} value={form.message} onChange={set('message')} />
          </label>
          {/* For programs that fill in everything (apply() in server/applications.js). */}
          <div className="sr-only" aria-hidden="true"><input tabIndex={-1} name="fax" autoComplete="off" value={form.fax} onChange={set('fax')} /></div>
        </section>
        <section className="card settings-card">
          <h2>ข้อมูลส่วนบุคคล</h2>
          <ul className="apply-notice">
            <li>ใช้ข้อมูลนี้เพื่อตรวจใบสมัคร ติดต่อคุณ และเปิดร้านให้เท่านั้น ผู้ดูแลระบบเป็นผู้เห็นข้อมูล</li>
            <li>ใบสมัครที่ไม่ผ่านจะถูกลบเองหลังครบ {KEEP_DAYS} วัน ก่อนอนุมัติคุณยกเลิกใบสมัครและลบข้อมูลเองได้ทุกเมื่อ</li>
            <li>ไม่ต้องส่งบัตรประชาชน เลขบัญชีธนาคาร หรือรหัสผ่าน</li>
          </ul>
          <div>
            <label className="check">
              <input type="checkbox" checked={form.consent} {...errors.input('consent')} onChange={set('consent')} />
              ยินยอมให้ใช้ข้อมูลตามที่แจ้งไว้
            </label>
            {errors.message('consent')}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <Button kind="primary" type="submit" className="block" loading={sending}>ส่งใบสมัคร</Button>
        </section>
      </form>
    </main>
  );
}

export function ApplyStatus() {
  useTitle('สถานะใบสมัคร');
  const navigate = useNavigate();
  // After the #, because that part never reaches a server or its logs.
  const [token] = useState(() => window.location.hash.slice(1) || kept.get());
  const [mine, setMine] = useState(null);
  const [failed, setFailed] = useState(null);
  const [busy, setBusy] = useState(false);
  const post = useCallback((path) => api(`/applications/${path}`, { method: 'POST', body: { token } }), [token]);
  const load = useCallback(async () => {
    try {
      setMine(await post('mine'));
      setFailed(null);
    } catch (e) {
      if (e.status === 404 && kept.get() === token) kept.forget();
      setFailed(e);
    }
  }, [post, token]);
  useEffect(() => {
    load();
    // They come back to this page to see whether there is an answer.
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  const act = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      alertDialog(e.message, { title: 'ทำรายการไม่สำเร็จ' });
      load();
    }
    setBusy(false);
  };
  const choosePassword = () => act(async () => navigate(`/set-password#${(await post('password')).link}`));
  const withdraw = async () => {
    const ok = await confirmDialog('ข้อมูลทั้งหมดในใบสมัครจะถูกลบถาวร ถ้าเปลี่ยนใจสมัครใหม่ได้', { title: 'ยกเลิกใบสมัคร?', danger: true, okText: 'ยกเลิกใบสมัคร', cancelText: 'ไม่ยกเลิก' });
    if (!ok) return;
    act(async () => {
      await post('withdraw');
      if (kept.get() === token) kept.forget();
      navigate('/apply', { replace: true });
    });
  };

  if (failed?.status === 404) {
    return (
      <div className="center-msg">
        <h1>ไม่พบใบสมัคร</h1>
        <p className="muted">ใบสมัครอาจถูกลบไปแล้ว หรือเปิดจากเครื่องอื่นที่ไม่ได้ใช้ส่งใบสมัคร ให้เปิดจากลิงก์ติดตามที่คัดลอกไว้</p>
        <Link className="btn primary" to="/apply">สมัครเปิดร้าน</Link>
      </div>
    );
  }
  if (!mine) return <div className="center-msg"><Loading error={failed?.message} onRetry={load} /></div>;
  const { status, shop_name: shop, slug } = mine;
  return (
    <div className="center-msg">
      <section className="pin-box status-box">
        {status === 'pending' && (
          <>
            <h1>ได้รับใบสมัครแล้ว</h1>
            <p><strong>{shop}</strong> รอผู้ดูแลระบบตรวจ</p>
            <p className="muted small">ส่งเมื่อ {dateTime(mine.created_at)}</p>
            <p className="note-box">ระบบไม่ได้ส่งอีเมลแจ้งผล คัดลอกลิงก์ติดตามเก็บไว้ แล้วกลับมาเปิดดูผลได้ทุกเมื่อ อย่าส่งลิงก์นี้ให้คนอื่น</p>
            <Button kind="primary" icon="copy" className="block" onClick={() => copyText(`${window.location.origin}/apply/status#${token}`, 'คัดลอกลิงก์แล้ว')}>คัดลอกลิงก์ติดตาม</Button>
            <Button kind="ghost" loading={busy} onClick={withdraw}>ยกเลิกใบสมัครและลบข้อมูล</Button>
          </>
        )}
        {status === 'approved' && (
          <>
            <span className="popup-icon"><Icon name="check" size={36} /></span>
            <h1>ใบสมัครผ่านแล้ว</h1>
            <p>ร้าน <strong>{shop}</strong> เปิดในระบบแล้ว</p>
            {mine.choose_password && (
              <>
                <p>ตั้งรหัสผ่านของคุณเพื่อเข้าหลังร้าน แล้วใส่เมนูและพิมพ์ QR ของแต่ละโต๊ะได้เลย</p>
                <Button kind="primary" className="block" loading={busy} onClick={choosePassword}>ตั้งรหัสผ่านและเข้าหลังร้าน</Button>
              </>
            )}
            {!mine.choose_password && (
              <>
                <p className="muted">{mine.no_password ? 'ใช้ลิงก์ตั้งรหัสผ่านที่ได้จากผู้ดูแลระบบ ถ้ายังไม่ได้รับให้ติดต่อผู้ดูแลระบบ' : 'เข้าสู่ระบบด้วยอีเมลที่สมัครไว้และรหัสผ่านของคุณ'}</p>
                <Link className="btn primary block" to={`/s/${slug}/admin`}>ไปหลังร้าน</Link>
              </>
            )}
          </>
        )}
        {status === 'rejected' && (
          <>
            <h1>ใบสมัครยังไม่ผ่าน</h1>
            <p>ร้าน <strong>{shop}</strong> ยังเปิดในระบบไม่ได้ในตอนนี้</p>
            {mine.reason && <p className="note-box">เหตุผล: {mine.reason}</p>}
            <p className="muted small">แก้ไขข้อมูลแล้วสมัครใหม่ได้ ใบสมัครนี้จะถูกลบเองหลังครบ {KEEP_DAYS} วัน</p>
            <Link className="btn primary block" to="/apply">สมัครใหม่</Link>
            <Button kind="ghost" loading={busy} onClick={withdraw}>ลบข้อมูลของฉันตอนนี้</Button>
          </>
        )}
      </section>
    </div>
  );
}
