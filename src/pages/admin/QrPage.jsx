import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, printLater } from '../../api.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog, promptDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { useAdmin } from '../Admin.jsx';
import SubTabs, { TABLE_VIEWS } from './SubTabs.jsx';

export default function QrPage() {
  const { tables, reload } = useAdmin();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [printing, setPrinting] = useState(null); // the only table to print, or null for all
  const errors = useFormErrors(name.trim() ? {} : { name: 'ใส่ชื่อโต๊ะ' });
  const views = <SubTabs views={TABLE_VIEWS} label="มุมมองโต๊ะ" />;
  if (!tables) return <>{views}<Loading><Skeleton className="qr-grid" count={4} height={460} /></Loading></>;

  // Returns whether it was saved.
  const send = async (path, method, body, done) => {
    try {
      await api(`/admin/tables${path}`, { method, body, staff: true });
      toast(done);
      return true;
    } catch (e) {
      alertDialog(e.message, { title: 'บันทึกไม่สำเร็จ' });
      return false;
    } finally {
      reload();
    }
  };
  const add = async (e) => {
    e.preventDefault();
    if (!errors.check(e)) return;
    setAdding(true);
    if (await send('', 'POST', { name }, `เพิ่ม${name.trim()} แล้ว`)) setName('');
    setAdding(false);
  };
  const print = (tableId) => {
    setPrinting(tableId);
    printLater(tableId ? 'print-one-qr' : undefined);
  };
  const rename = async (t) => {
    const next = await promptDialog('ชื่อโต๊ะใหม่', { title: 'เปลี่ยนชื่อโต๊ะ', defaultValue: t.name, okText: 'บันทึก' });
    if (next && next !== t.name) send(`/${t.id}`, 'PUT', { name: next, active: t.active }, `เปลี่ยนชื่อเป็น ${next} แล้ว`);
  };
  const regenerate = async (t) => {
    const ok = await confirmDialog('QR เดิมของโต๊ะนี้จะสแกนไม่ได้อีก ต้องพิมพ์ QR ใหม่ไปวางที่โต๊ะ', { title: `สร้าง QR ใหม่ให้${t.name}?`, danger: true, okText: 'สร้าง QR ใหม่' });
    if (ok) send(`/${t.id}/regenerate`, 'POST', undefined, `สร้าง QR ใหม่ให้${t.name} แล้ว`);
  };
  const remove = async (t) => {
    const ok = await confirmDialog('QR ของโต๊ะนี้จะใช้ไม่ได้อีก (โต๊ะที่เคยมีออเดอร์จะลบไม่ได้ เพื่อไม่ให้ยอดขายหาย ให้ใช้ "ปิดโต๊ะ" แทน)', { title: `ลบ${t.name}?`, danger: true, okText: 'ลบโต๊ะ' });
    if (ok) send(`/${t.id}`, 'DELETE', undefined, `ลบ${t.name} แล้ว`);
  };

  return (
    <>
      <h2 className="sr-only">จัดการ QR</h2>
      <div className="page-head no-print">
        {views}
        <Button icon="print" disabled={!tables.some((t) => t.active)} onClick={() => print(null)}>พิมพ์ QR ทั้งหมด</Button>
      </div>
      <form className="add-form no-print" noValidate onSubmit={add}>
        <input aria-label="ชื่อโต๊ะใหม่" placeholder="ชื่อโต๊ะ เช่น โต๊ะ 6" value={name} {...errors.input('name')} onChange={(e) => setName(e.target.value)} />
        <Button kind="primary" type="submit" icon="plus" loading={adding}>เพิ่มโต๊ะ</Button>
        {errors.message('name')}
      </form>
      {tables.length === 0 && <div className="empty"><p className="muted">ยังไม่มีโต๊ะ เพิ่มโต๊ะแรกได้ที่ช่องด้านบน</p></div>}
      <div className="qr-grid">
        {tables.map((t) => (
          <article key={t.id} className={`card qr-card ${t.active ? '' : 'closed'} ${printing === t.id ? 'printing' : ''}`} aria-label={t.name}>
            <h3>{t.name}</h3>
            {!t.active && <span className="tag no-print">ปิดโต๊ะอยู่ ลูกค้าสแกนไม่ได้</span>}
            <QrImage url={`${window.location.origin}/t/${t.token}`} name={t.name} />
            <div className="print-only small">สแกนเพื่อสั่งอาหาร</div>
            <a className="qr-link small no-print" href={`/t/${t.token}`} target="_blank" rel="noreferrer">เปิดหน้าสั่งอาหารของโต๊ะนี้</a>
            <div className="qr-actions no-print">
              <Button icon="print" className="small" onClick={() => print(t.id)}>พิมพ์</Button>
              <Button className="small" onClick={() => rename(t)}>เปลี่ยนชื่อ</Button>
              <Button className="small" onClick={() => regenerate(t)}>สร้าง QR ใหม่</Button>
              <Button className="small" onClick={() => send(`/${t.id}`, 'PUT', { name: t.name, active: !t.active }, `${t.active ? 'ปิด' : 'เปิด'}${t.name} แล้ว`)}>{t.active ? 'ปิดโต๊ะ' : 'เปิดโต๊ะ'}</Button>
              <Button kind="ghost" icon="trash" className="small" onClick={() => remove(t)}>ลบ</Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function QrImage({ url, name }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(url, { width: 480, margin: 1 }).then(setSrc); }, [url]);
  return src ? <img src={src} alt={`QR ${name}`} /> : <Skeleton height={180} className="qr-loading" />;
}
