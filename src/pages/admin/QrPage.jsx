import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, printLater } from '../../api.js';
import { alertDialog, confirmDialog, promptDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import { useAdmin } from '../Admin.jsx';
import SubTabs, { TABLE_VIEWS } from './SubTabs.jsx';

export default function QrPage() {
  const { tables, reload } = useAdmin();
  const [name, setName] = useState('');
  const [printing, setPrinting] = useState(null); // the only table to print, or null for all
  if (!tables) return <Loading />;

  const send = async (path, method, body) => {
    await api(`/admin/tables${path}`, { method, body, staff: true }).catch((e) => alertDialog(e.message));
    reload();
  };
  const add = (e) => {
    e.preventDefault();
    send('', 'POST', { name });
    setName('');
  };
  const print = (tableId) => {
    setPrinting(tableId);
    printLater(tableId ? 'print-one-qr' : undefined);
  };
  const rename = async (t) => {
    const next = await promptDialog('ชื่อโต๊ะใหม่', { title: 'เปลี่ยนชื่อโต๊ะ', defaultValue: t.name, okText: 'บันทึก' });
    if (next && next !== t.name) send(`/${t.id}`, 'PUT', { name: next, active: t.active });
  };
  const regenerate = async (t) => {
    const ok = await confirmDialog('QR เดิมของโต๊ะนี้จะสแกนไม่ได้อีก ต้องพิมพ์ QR ใหม่ไปวางที่โต๊ะ', { title: `สร้าง QR ใหม่ให้${t.name}?`, okText: 'สร้าง QR ใหม่' });
    if (ok) send(`/${t.id}/regenerate`, 'POST');
  };
  const remove = async (t) => {
    const ok = await confirmDialog('QR ของโต๊ะนี้จะใช้ไม่ได้อีก (โต๊ะที่เคยมีออเดอร์จะลบไม่ได้ เพื่อไม่ให้ยอดขายหาย ให้ใช้ "ปิดโต๊ะ" แทน)', { title: `ลบ${t.name}?`, danger: true, okText: 'ลบโต๊ะ' });
    if (ok) send(`/${t.id}`, 'DELETE');
  };

  return (
    <>
      <h2 className="sr-only">จัดการ QR</h2>
      <div className="page-head no-print">
        <SubTabs views={TABLE_VIEWS} label="มุมมองโต๊ะ" />
        <button className="btn ghost" disabled={!tables.some((t) => t.active)} onClick={() => print(null)}>พิมพ์ QR ทั้งหมด</button>
      </div>
      <form className="add-form no-print" onSubmit={add}>
        <input required aria-label="ชื่อโต๊ะใหม่" placeholder="ชื่อโต๊ะ เช่น โต๊ะ 6" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">เพิ่มโต๊ะ</button>
      </form>
      {tables.length === 0 && <div className="empty"><p className="muted">ยังไม่มีโต๊ะ เพิ่มโต๊ะแรกได้ที่ช่องด้านบน</p></div>}
      <div className="qr-grid">
        {tables.map((t) => (
          <article key={t.id} className={`qr-card ${t.active ? '' : 'closed'} ${printing === t.id ? 'printing' : ''}`} aria-label={t.name}>
            <h3>{t.name}</h3>
            {!t.active && <span className="state-badge no-print">ปิดโต๊ะอยู่ ลูกค้าสแกนไม่ได้</span>}
            <QrImage url={`${window.location.origin}/t/${t.token}`} name={t.name} />
            <div className="print-only small">สแกนเพื่อสั่งอาหาร</div>
            <a className="qr-link small no-print" href={`/t/${t.token}`} target="_blank" rel="noreferrer">เปิดหน้าสั่งอาหารของโต๊ะนี้</a>
            <div className="qr-actions no-print">
              <button className="btn ghost small" onClick={() => print(t.id)}>พิมพ์</button>
              <button className="btn ghost small" onClick={() => rename(t)}>เปลี่ยนชื่อ</button>
              <button className="btn ghost small" onClick={() => regenerate(t)}>สร้าง QR ใหม่</button>
              <button className="btn ghost small" onClick={() => send(`/${t.id}`, 'PUT', { name: t.name, active: !t.active })}>{t.active ? 'ปิดโต๊ะ' : 'เปิดโต๊ะ'}</button>
              <button className="btn ghost small danger" onClick={() => remove(t)}>ลบ</button>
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
  return src ? <img src={src} alt={`QR ${name}`} /> : <div className="qr-loading" />;
}
