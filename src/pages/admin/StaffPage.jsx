import { useState } from 'react';
import { api, dateTime } from '../../api.js';
import { ROLE_LABEL } from '../../session.js';
import { useFormErrors } from '../../useFormErrors.jsx';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog, promptDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import PasswordField from '../../components/PasswordField.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { useAdmin } from '../Admin.jsx';
import { emailError, passwordError } from '../../../shared/password.js';

const WITH_PASSWORD = ['owner', 'manager'];
const WHAT_THEY_DO = {
  kitchen: 'เห็นเฉพาะจอครัว',
  cashier: 'เช็คบิล พิมพ์บิลซ้ำ เปิดปิดเมนูที่หมด และดูจอครัว',
  manager: 'ทำได้ทุกอย่าง ยกเว้นตั้งค่าร้านและจัดการเจ้าของร้านหรือผู้จัดการ',
  owner: 'ทำได้ทุกอย่าง',
};

export default function StaffPage() {
  const { me } = useAdmin();
  const { data, error, reload } = useLoad('/admin/staff');
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState(null); // the new PIN or link, shown once
  const [changing, setChanging] = useState(false);
  if (!data) return <><h2>พนักงาน</h2><Loading error={error} onRetry={reload}><Skeleton className="item-list" count={4} height={74} /></Loading></>;

  const isManager = me.can.includes('managers');
  const mayManage = (person) => isManager || !WITH_PASSWORD.includes(person.role);
  // Returns the answer, or null when it failed.
  const send = async (path, method, body, done) => {
    try {
      const answer = await api(`/admin/${path}`, { method, body });
      if (done) toast(done);
      return answer;
    } catch (e) {
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
      return null;
    } finally {
      reload();
    }
  };

  const renew = async (p) => {
    const byLink = WITH_PASSWORD.includes(p.role);
    const ok = await confirmDialog(
      byLink ? 'ลิงก์ใช้ได้ครั้งเดียวภายใน 24 ชั่วโมง รหัสผ่านเดิมยังใช้ได้จนกว่าจะตั้งรหัสใหม่ผ่านลิงก์' : 'PIN เดิมจะใช้ไม่ได้ทันที และคนนี้จะถูกออกจากระบบ',
      { title: byLink ? `ออกลิงก์ตั้งรหัสผ่านให้${p.name}?` : `ออก PIN ใหม่ให้${p.name}?`, okText: byLink ? 'ออกลิงก์' : 'ออก PIN ใหม่' });
    if (ok) setSecret(await send(`staff/${p.id}/secret`, 'POST'));
  };
  const remove = async (p) => {
    const ok = await confirmDialog('คนนี้จะถูกออกจากระบบทันทีและเข้าอีกไม่ได้ ประวัติบิลและออเดอร์ไม่เปลี่ยน', { title: `ลบ${p.name}ออกจากร้าน?`, danger: true, okText: 'ลบ' });
    if (ok) send(`staff/${p.id}`, 'DELETE', undefined, `ลบ${p.name} แล้ว`);
  };
  const bind = async () => {
    const name = await promptDialog('ชื่อเครื่อง', { title: 'ผูกเครื่องนี้กับร้าน', placeholder: 'เช่น แท็บเล็ตหน้าร้าน', okText: 'ผูกเครื่องนี้', maxLength: 60 });
    if (name && await send('devices', 'POST', { name })) {
      alertDialog('กดออกจากระบบก่อนส่งเครื่องให้พนักงาน แล้วพนักงานแตะชื่อตัวเองและใส่ PIN ได้เลย', { title: `ผูก "${name}" แล้ว` });
    }
  };
  const unbind = async (d) => {
    const ok = await confirmDialog('พนักงานที่ใช้เครื่องนี้อยู่จะถูกออกจากระบบ และเข้าด้วย PIN บนเครื่องนี้ไม่ได้อีก', { title: `เลิกผูก "${d.name}"?`, danger: true, okText: 'เลิกผูก' });
    if (ok) send(`devices/${d.id}`, 'DELETE', undefined, `เลิกผูก "${d.name}" แล้ว`);
  };
  const closeSharedPin = async () => {
    const ok = await confirmDialog(
      'ทุกเครื่องที่เข้าด้วย PIN เดิมจะถูกออกจากระบบทันที และเปิดกลับจากหน้านี้ไม่ได้\n\nก่อนปิด ให้เพิ่มพนักงานครบทุกคนและผูกเครื่องที่ใช้ในร้านแล้ว',
      { title: 'ปิด PIN เดิมของร้าน?', danger: true, okText: 'ปิด PIN เดิม' });
    if (ok) send('shared-pin/close', 'POST', undefined, 'ปิด PIN เดิมแล้ว');
  };

  return (
    <>
      <div className="page-head">
        <h2>พนักงาน ({data.people.length})</h2>
        <Button kind="primary" icon="plus" onClick={() => setAdding(true)}>เพิ่มพนักงาน</Button>
      </div>

      {data.shared_pin && (
        <section className="card settings-card">
          <h3>PIN เดิมของร้านยังเปิดอยู่</h3>
          <p className="muted small">ใครที่รู้ PIN เดิมยังเข้าครัวและหลังร้านได้ เมื่อเพิ่มพนักงานและผูกเครื่องครบแล้ว ให้เจ้าของร้านปิด PIN เดิม</p>
          {isManager && <div><Button onClick={closeSharedPin}>ปิด PIN เดิม</Button></div>}
        </section>
      )}

      <ul className="item-list" aria-label="รายชื่อพนักงาน">
        {data.people.map((p) => (
          <li key={p.id} className="card staff-row">
            <div className="item-text">
              <strong className="one-line" title={p.name}>{p.name}</strong>
              <div className="muted small one-line" title={p.email}>{ROLE_LABEL[p.role]}{p.email && ` · ${p.email}`}</div>
            </div>
            <div className="state-tags">
              {p.me && <span className="tag">คุณ</span>}
              {p.invited && <span className="tag">ยังไม่ตั้งรหัสผ่าน</span>}
            </div>
            <div className="staff-actions">
              {p.me && p.email && <Button className="small" onClick={() => setChanging(true)}>เปลี่ยนรหัสผ่าน</Button>}
              {!p.me && mayManage(p) && (
                <>
                  <Button className="small" aria-label={`${WITH_PASSWORD.includes(p.role) ? 'ลิงก์ตั้งรหัสผ่าน' : 'PIN ใหม่'} ${p.name}`} onClick={() => renew(p)}>
                    {WITH_PASSWORD.includes(p.role) ? 'ลิงก์ตั้งรหัสผ่าน' : 'PIN ใหม่'}
                  </Button>
                  <Button kind="ghost" icon="trash" className="small" aria-label={`ลบ ${p.name}`} onClick={() => remove(p)}>ลบ</Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      <section className="card settings-card">
        <div className="page-head">
          <h3>เครื่องของร้าน</h3>
          <Button icon="phone" onClick={bind}>{data.devices.some((d) => d.here) ? 'ผูกเครื่องนี้ใหม่' : 'ผูกเครื่องนี้'}</Button>
        </div>
        <p className="muted small">แคชเชียร์และครัวเข้าด้วย PIN ของตัวเองได้เฉพาะบนเครื่องที่ผูกไว้ ให้เปิดหน้านี้บนเครื่องนั้นแล้วกด &quot;ผูกเครื่องนี้&quot;</p>
        {data.devices.length > 0 && (
          <ul className="plain device-list" aria-label="เครื่องที่ผูกไว้">
            {data.devices.map((d) => (
              <li key={d.id}>
                <div className="item-text">
                  <strong className="one-line">{d.name}</strong>
                  <div className="muted small">{d.last_used_at ? `มีคนเข้าล่าสุด ${dateTime(d.last_used_at)}` : 'ยังไม่มีใครเข้าด้วย PIN'}</div>
                </div>
                {d.here && <span className="tag">เครื่องนี้</span>}
                <Button kind="ghost" className="small" aria-label={`เลิกผูก ${d.name}`} onClick={() => unbind(d)}>เลิกผูก</Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {adding && <AddPerson roles={isManager ? ['cashier', 'kitchen', 'manager', 'owner'] : ['cashier', 'kitchen']} onClose={() => setAdding(false)} onAdded={(answer) => { setAdding(false); setSecret(answer); reload(); }} />}
      {secret && <Secret secret={secret} onClose={() => setSecret(null)} />}
      {changing && <ChangePassword onClose={() => setChanging(false)} />}
    </>
  );
}

function AddPerson({ roles, onClose, onAdded }) {
  const [form, setForm] = useState({ name: '', role: roles[0], email: '' });
  const [saving, setSaving] = useState(false);
  const byEmail = WITH_PASSWORD.includes(form.role);
  const problems = {};
  if (!form.name.trim()) problems.name = 'ใส่ชื่อ';
  if (byEmail && emailError(form.email)) problems.email = emailError(form.email);
  const errors = useFormErrors(problems);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || saving) return;
    setSaving(true);
    try {
      onAdded(await api('/admin/staff', { method: 'POST', body: form }));
    } catch (err) {
      alertDialog(err.message, { title: 'เพิ่มพนักงานไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      size="sm" title="เพิ่มพนักงาน" onClose={onClose} onSubmit={save}
      footer={<><Button onClick={onClose}>ยกเลิก</Button><Button kind="primary" type="submit" loading={saving}>เพิ่มพนักงาน</Button></>}
    >
      <label className="field">
        <span>ชื่อ (พนักงานจะเห็นชื่อนี้ตอนเข้าสู่ระบบ)</span>
        <input data-autofocus maxLength={60} autoComplete="off" value={form.name} {...errors.input('name')} onChange={set('name')} />
        {errors.message('name')}
      </label>
      <label className="field">
        <span>หน้าที่</span>
        <select value={form.role} onChange={set('role')}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
      </label>
      <p className="muted small">{WHAT_THEY_DO[form.role]}</p>
      {byEmail && (
        <label className="field">
          <span>อีเมล (ใช้เข้าสู่ระบบ ระบบไม่ได้ส่งอีเมลให้)</span>
          <input type="email" autoComplete="off" value={form.email} {...errors.input('email')} onChange={set('email')} />
          {errors.message('email')}
        </label>
      )}
    </Modal>
  );
}

// The only moment that anybody sees it: the server keeps no copy.
function Secret({ secret: { name, pin, link }, onClose }) {
  const url = link && `${window.location.origin}/set-password#${link}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('คัดลอกลิงก์แล้ว');
    } catch {
      alertDialog('คัดลอกอัตโนมัติไม่ได้ ให้แตะค้างที่ลิงก์แล้วคัดลอกเอง');
    }
  };
  return (
    <Modal
      size="sm" title={pin ? `PIN ของ${name}` : `ลิงก์ตั้งรหัสผ่านของ${name}`} onClose={onClose}
      footer={<><Button onClick={onClose}>ปิด</Button>{url && <Button kind="primary" icon="copy" data-autofocus onClick={copy}>คัดลอกลิงก์</Button>}</>}
    >
      {pin && <div className="new-pin">{pin}</div>}
      {url && <input readOnly aria-label="ลิงก์ตั้งรหัสผ่าน" value={url} onFocus={(e) => e.target.select()} />}
      <p className="dialog-msg">
        {pin ? 'จดหรือบอกให้เจ้าตัวตอนนี้ เพราะจะไม่แสดงอีก ถ้าลืมให้กด "PIN ใหม่"'
          : 'ส่งให้เจ้าตัวเท่านั้น ลิงก์ใช้ได้ครั้งเดียวภายใน 24 ชั่วโมง และจะไม่แสดงอีก'}
      </p>
    </Modal>
  );
}

function ChangePassword({ onClose }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const problems = {};
  if (!current) problems.current = 'ใส่รหัสผ่านปัจจุบัน';
  if (passwordError(password)) problems.password = passwordError(password);
  const errors = useFormErrors(problems);
  const save = async (e) => {
    e.preventDefault();
    if (!errors.check(e) || saving) return;
    setSaving(true);
    try {
      await api('/staff/password', { method: 'POST', body: { current, password } });
      toast('เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นของคุณต้องเข้าสู่ระบบใหม่');
      onClose();
    } catch (err) {
      alertDialog(err.message, { title: 'เปลี่ยนรหัสผ่านไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      size="sm" title="เปลี่ยนรหัสผ่าน" onClose={onClose} onSubmit={save}
      footer={<><Button onClick={onClose}>ยกเลิก</Button><Button kind="primary" type="submit" loading={saving}>บันทึก</Button></>}
    >
      <PasswordField label="รหัสผ่านปัจจุบัน" value={current} onChange={setCurrent} input={errors.input('current')} message={errors.message('current')} />
      <PasswordField isNew label="รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร ไม่ใช่ตัวเลขล้วน)" value={password} onChange={setPassword} input={errors.input('password')} message={errors.message('password')} />
    </Modal>
  );
}
