import { useState } from 'react';
import { api } from '../../api.js';
import { useFormErrors } from '../../useFormErrors.jsx';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Modal from '../../components/Modal.jsx';
import { emailError } from '../../../shared/password.js';
import { slugError, slugFrom } from '../../../shared/slug.js';

// What this shop is called in addresses, with the whole address under it.
export function SlugField({ value, onChange, errors }) {
  return (
    <label className="field">
      <span>ชื่อร้านในที่อยู่เว็บ (ภาษาอังกฤษตัวเล็ก ตัวเลข หรือขีดกลาง)</span>
      <input autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} placeholder="เช่น baan-suan" value={value} {...errors.input('slug')} onChange={(e) => onChange(e.target.value.toLowerCase())} />
      {errors.message('slug') || <small className="muted slug-address">{window.location.origin}/s/{value || '…'}/admin</small>}
    </label>
  );
}

// With an `application` (/apply) the form is filled in, and opening the shop approves it.
export default function OpenShop({ application: a, onClose, onOpened }) {
  const [form, setForm] = useState({ shop_name: a?.shop_name ?? '', slug: slugFrom(a?.shop_name), name: a?.name ?? '', email: a?.email ?? '', sample_menu: false });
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
      onOpened(await api(a ? `/platform/applications/${a.id}/approve` : '/platform/shops', { method: 'POST', body: form }));
    } catch (err) {
      alertDialog(err.message, { title: 'เปิดร้านไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      title={a ? `อนุมัติและเปิด${a.shop_name}` : 'เปิดร้านใหม่'} onClose={onClose} onSubmit={save}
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
