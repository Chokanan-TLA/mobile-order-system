import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, dateTime } from '../api.js';
import { forgetSession, loadSession } from '../session.js';
import { useFormErrors } from '../useFormErrors.jsx';
import { useLoad } from '../useLoad.js';
import Button from '../components/Button.jsx';
import { alertDialog, confirmDialog } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';
import Loading from '../components/Loading.jsx';
import Modal from '../components/Modal.jsx';
import Secret from '../components/Secret.jsx';
import Skeleton from '../components/Skeleton.jsx';
import StaffGate from '../components/StaffGate.jsx';
import { toast } from '../components/Toast.jsx';
import { emailError } from '../../shared/password.js';
import { slugError } from '../../shared/slug.js';

const LINK_VALID = '7 วัน';
const count = (n) => n.toLocaleString('th-TH');
const nameOf = (shop) => shop.name || shop.slug;

// All shops of this site, for platform admins (server/platform.js).
export default function Platform() {
  useEffect(() => {
    document.title = 'แอดมินกลาง';
    return () => { document.title = 'Mobile Order'; };
  }, []);
  return (
    <StaffGate title="แอดมินกลาง" onlyEmail>
      {({ me, info, logout }) => {
        if (me.platform) return <Shops me={me} logout={logout} />;
        return info.claim ? <Claim /> : (
          <div className="center-msg">
            <h1>บัญชีนี้ไม่ใช่แอดมินกลาง</h1>
            <p className="muted">ตอนนี้เข้าสู่ระบบเป็น {me.name}</p>
            <div className="row gap center wrap">
              <Link className="btn primary" to="/admin">ไปหลังร้านของคุณ</Link>
              <Button onClick={logout}>ออกจากระบบ</Button>
            </div>
          </div>
        );
      }}
    </StaffGate>
  );
}

// The owner of the first shop makes this account the first platform admin.
function Claim() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const errors = useFormErrors(code.trim() ? {} : { code: 'ใส่รหัสตั้งต้น' });
  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || saving) return;
    setSaving(true);
    setError('');
    try {
      await api('/platform/claim', { method: 'POST', body: { code } });
      forgetSession();
      await loadSession();
      window.location.reload();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <div className="center-msg">
      <form className="pin-box" noValidate onSubmit={save}>
        <h1>เปิดใช้หน้าแอดมินกลาง</h1>
        <p className="muted">บัญชีของคุณจะเปิดร้านใหม่ ระงับร้าน และดูหลังร้านทุกร้านได้ ทำครั้งเดียว</p>
        <label className="field">
          <span>รหัสตั้งต้น (ค่า OWNER_SETUP_CODE ที่ตั้งไว้ใน Vercel)</span>
          <input type="password" autoComplete="off" value={code} {...errors.input('code')} onChange={(e) => setCode(e.target.value)} />
          {errors.message('code')}
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <Button kind="primary" type="submit" className="block" loading={saving}>เปิดใช้</Button>
        <Link className="btn ghost" to="/admin">กลับหลังร้าน</Link>
      </form>
    </div>
  );
}

function Shops({ me, logout }) {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad('/platform');
  const [opening, setOpening] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [secret, setSecret] = useState(null); // the link for an owner, shown once

  // Returns the answer, or null when it failed.
  const send = async (path, method, body, done) => {
    try {
      const answer = await api(`/platform/shops/${path}`, { method, body });
      if (done) toast(done);
      return answer;
    } catch (e) {
      alertDialog(e.message, { title: 'ทำรายการไม่สำเร็จ' });
      return null;
    } finally {
      reload();
    }
  };
  const suspend = async (shop) => {
    const ok = await confirmDialog(
      `ลูกค้าจะเห็นข้อความว่าร้านปิดรับออเดอร์ชั่วคราว และพนักงานใช้หลังร้านกับจอครัวไม่ได้ โต๊ะที่ยังไม่จ่ายจะเช็คบิลไม่ได้จนกว่าจะเปิดร้านอีกครั้ง\n\nเจ้าของร้านยังดูและดาวน์โหลดยอดขายได้ ข้อมูลของร้านไม่หาย`,
      { title: `ระงับ${nameOf(shop)}?`, danger: true, okText: 'ระงับร้าน' });
    if (ok) send(`${shop.id}/status`, 'PUT', { status: 'suspended' }, `ระงับ${nameOf(shop)} แล้ว`);
  };
  const view = async (shop) => {
    const answer = await send(`${shop.id}/view`, 'POST');
    if (!answer) return;
    forgetSession();
    navigate(`/s/${answer.slug}/admin`);
  };
  const newLink = async (shop, owner) => {
    const ok = await confirmDialog(
      `ลิงก์ใช้ได้ครั้งเดียวภายใน ${LINK_VALID} ลิงก์เดิมของร้านนี้จะใช้ไม่ได้ทันที${owner.invited ? '' : ' ส่วนรหัสผ่านเดิมยังใช้ได้จนกว่าจะตั้งรหัสใหม่'}`,
      { title: `ออกลิงก์ตั้งรหัสผ่านให้${owner.name}?`, okText: 'ออกลิงก์' });
    if (ok) setSecret(await send(`${shop.id}/link`, 'POST', { user_id: owner.id }));
  };

  return (
    <div className="admin platform">
      <header className="admin-header">
        <div className="admin-bar">
          <h1 className="grow">แอดมินกลาง</h1>
          <div className="row gap">
            <Link className="btn ghost" to="/admin" aria-label="หลังร้านของฉัน"><Icon name="store" /><span className="desktop-text">หลังร้านของฉัน</span></Link>
            <Button kind="ghost" icon="logout" aria-label="ออกจากระบบ" title={me.name} onClick={logout}><span className="desktop-text">ออกจากระบบ</span></Button>
          </div>
        </div>
      </header>
      <main className="admin-main"><div className="look-only">
        <div className="page-head">
          <h2>ร้านทั้งหมด{data && ` (${data.shops.length})`}</h2>
          <Button kind="primary" icon="plus" onClick={() => setOpening(true)}>เปิดร้านใหม่</Button>
        </div>
        {!data && <Loading error={error} onRetry={reload}><Skeleton className="item-list" count={3} height={170} /></Loading>}
        {data && error && <Loading error={error} onRetry={reload} />}
        {data && (
          <>
            <ul className="item-list" aria-label="ร้านทั้งหมด">
              {data.shops.map((shop) => (
                <li key={shop.id} className="card shop-card">
                  <div className="page-head">
                    <div className="item-text">
                      <h3 className="one-line" title={nameOf(shop)}>{nameOf(shop)}</h3>
                      <div className="muted small one-line">/s/{shop.slug} · เปิดเมื่อ {dateTime(shop.created_at)}</div>
                    </div>
                    <span className={`tag ${shop.status === 'active' ? 'state-free' : 'void'}`}>{shop.status === 'active' ? 'เปิดอยู่' : 'ระงับอยู่'}</span>
                  </div>
                  <div className="muted small">ออเดอร์ทั้งหมด {count(shop.orders)} · บิลทั้งหมด {count(shop.bills)}</div>
                  <ul className="plain device-list" aria-label={`เจ้าของ ${nameOf(shop)}`}>
                    {shop.owners.map((o) => (
                      <li key={o.id}>
                        <div className="item-text">
                          <strong className="one-line">{o.name}</strong>
                          <div className="muted small one-line" title={o.email}>{o.email}</div>
                          {o.invited && <div className="muted small">ยังไม่ตั้งรหัสผ่าน</div>}
                        </div>
                        {!o.platform && <Button kind="ghost" className="small" aria-label={`ลิงก์ตั้งรหัสผ่าน ${o.name}`} onClick={() => newLink(shop, o)}>ลิงก์ตั้งรหัสผ่าน</Button>}
                      </li>
                    ))}
                    {!shop.owners.length && <li className="muted small">ยังไม่มีบัญชีเจ้าของร้าน</li>}
                  </ul>
                  <div className="row gap wrap">
                    {shop.mine
                      ? <Link className="btn secondary small" to={`/s/${shop.slug}/admin`}>เข้าหลังร้าน</Link>
                      : <Button className="small" aria-label={`ดูหลังร้าน ${nameOf(shop)}`} onClick={() => view(shop)}>ดูหลังร้าน (อ่านอย่างเดียว)</Button>}
                    <Button className="small" icon="edit" aria-label={`เปลี่ยนที่อยู่ ${nameOf(shop)}`} onClick={() => setRenaming(shop)}>เปลี่ยนที่อยู่</Button>
                    {shop.status === 'active'
                      ? <Button kind="ghost" className="small" aria-label={`ระงับ ${nameOf(shop)}`} onClick={() => suspend(shop)}>ระงับร้าน</Button>
                      : <Button className="small" aria-label={`เปิด ${nameOf(shop)} อีกครั้ง`} onClick={() => send(`${shop.id}/status`, 'PUT', { status: 'active' }, `เปิด${nameOf(shop)} แล้ว`)}>เปิดร้านอีกครั้ง</Button>}
                  </div>
                </li>
              ))}
            </ul>
            <Log entries={data.log} />
          </>
        )}
      </div></main>
      {opening && <OpenShop onClose={() => setOpening(false)} onOpened={(answer) => { setOpening(false); reload(); showOwner(answer, setSecret); }} />}
      {renaming && <Rename shop={renaming} onClose={() => setRenaming(null)} onRenamed={() => { setRenaming(null); forgetSession(); reload(); }} />}
      {secret && <Secret secret={secret} valid={LINK_VALID} onClose={() => setSecret(null)} />}
    </div>
  );
}

function showOwner(answer, setSecret) {
  if (answer.link) setSecret(answer);
  else alertDialog(`${answer.name} มีบัญชีอยู่แล้ว จึงเข้าร้านใหม่ด้วยอีเมลและรหัสผ่านเดิมได้เลย`, { title: 'เปิดร้านใหม่แล้ว' });
}

// What this shop is called in addresses, with the whole address under it.
function SlugField({ value, onChange, errors }) {
  return (
    <label className="field">
      <span>ชื่อร้านในที่อยู่เว็บ (ภาษาอังกฤษตัวเล็ก ตัวเลข หรือขีดกลาง)</span>
      <input autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} placeholder="เช่น baan-suan" value={value} {...errors.input('slug')} onChange={(e) => onChange(e.target.value.toLowerCase())} />
      {errors.message('slug') || <small className="muted slug-address">{window.location.origin}/s/{value || '…'}/admin</small>}
    </label>
  );
}

function OpenShop({ onClose, onOpened }) {
  const [form, setForm] = useState({ shop_name: '', slug: '', name: '', email: '', sample_menu: false });
  const [saving, setSaving] = useState(false);
  const errors = useFormErrors(Object.fromEntries(Object.entries({
    shop_name: form.shop_name.trim() ? '' : 'ใส่ชื่อร้าน',
    slug: slugError(form.slug),
    name: form.name.trim() ? '' : 'ใส่ชื่อเจ้าของร้าน',
    email: emailError(form.email),
  }).filter(([, problem]) => problem)));
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || saving) return;
    setSaving(true);
    try {
      onOpened(await api('/platform/shops', { method: 'POST', body: form }));
    } catch (err) {
      alertDialog(err.message, { title: 'เปิดร้านไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      title="เปิดร้านใหม่" onClose={onClose} onSubmit={save}
      footer={<><Button onClick={onClose}>ยกเลิก</Button><Button kind="primary" type="submit" loading={saving}>เปิดร้าน</Button></>}
    >
      <label className="field">
        <span>ชื่อร้าน (ลูกค้าเห็นชื่อนี้)</span>
        <input data-autofocus autoComplete="off" maxLength={80} value={form.shop_name} {...errors.input('shop_name')} onChange={set('shop_name')} />
        {errors.message('shop_name')}
      </label>
      <SlugField value={form.slug} errors={errors} onChange={(slug) => setForm((f) => ({ ...f, slug }))} />
      <label className="field">
        <span>ชื่อเจ้าของร้าน</span>
        <input autoComplete="off" maxLength={60} value={form.name} {...errors.input('name')} onChange={set('name')} />
        {errors.message('name')}
      </label>
      <label className="field">
        <span>อีเมลเจ้าของร้าน (ใช้เข้าสู่ระบบ ระบบไม่ได้ส่งอีเมลให้)</span>
        <input type="email" autoComplete="off" value={form.email} {...errors.input('email')} onChange={set('email')} />
        {errors.message('email')}
      </label>
      <label className="check">
        <input type="checkbox" checked={form.sample_menu} onChange={(e) => setForm((f) => ({ ...f, sample_menu: e.target.checked }))} />
        ใส่เมนูตัวอย่างและโต๊ะ 5 โต๊ะให้ลองใช้
      </label>
    </Modal>
  );
}

function Rename({ shop, onClose, onRenamed }) {
  const [slug, setSlug] = useState(shop.slug);
  const [saving, setSaving] = useState(false);
  const errors = useFormErrors(slugError(slug) ? { slug: slugError(slug) } : {});
  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || saving) return;
    setSaving(true);
    try {
      await api(`/platform/shops/${shop.id}/slug`, { method: 'PUT', body: { slug } });
      toast('เปลี่ยนที่อยู่แล้ว');
      onRenamed();
    } catch (err) {
      alertDialog(err.message, { title: 'เปลี่ยนที่อยู่ไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      size="sm" title={`เปลี่ยนที่อยู่ของ${nameOf(shop)}`} onClose={onClose} onSubmit={save}
      footer={<><Button onClick={onClose}>ยกเลิก</Button><Button kind="primary" type="submit" loading={saving}>บันทึก</Button></>}
    >
      <SlugField value={slug} errors={errors} onChange={setSlug} />
      <p className="muted small">ลิงก์ /s/{shop.slug} เดิมที่พนักงานบันทึกไว้จะใช้ไม่ได้ ส่วน QR ที่โต๊ะ และที่อยู่ /admin กับ /kitchen ใช้ได้เหมือนเดิม</p>
    </Modal>
  );
}

const DONE = {
  'platform.claimed': 'เปิดใช้หน้าแอดมินกลาง',
  'platform.shop_opened': 'เปิดร้าน',
  'platform.shop_renamed': 'เปลี่ยนที่อยู่ร้าน',
  'platform.shop_suspended': 'ระงับร้าน',
  'platform.shop_activated': 'เปิดร้านอีกครั้ง',
  'platform.owner_link_made': 'ออกลิงก์ตั้งรหัสผ่านให้เจ้าของร้าน',
  'platform.shop_viewed': 'เข้าดูหลังร้าน',
};

function Log({ entries }) {
  return (
    <section className="card settings-card">
      <h3>บันทึกการทำงานของแอดมินกลาง</h3>
      {!entries.length && <p className="muted small">ยังไม่มีรายการ</p>}
      <ul className="plain device-list" aria-label="บันทึกการทำงาน">
        {entries.map((l) => (
          <li key={l.id}>
            <div className="item-text">
              <span>{DONE[l.action] ?? l.action} <strong>{l.slug}</strong></span>
              <div className="muted small">{l.by} · {dateTime(l.created_at)}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
