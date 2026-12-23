import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { alertDialog } from '../components/Dialog.jsx';
import PromptPayQR from '../components/PromptPayQR.jsx';
import { parseThaiQr, promptpayIdError, promptpayPayload, sanitizeId, withAmount } from '../../shared/promptpay.js';

const SAMPLE_AMOUNT = 100;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปนี้ไม่ได้ ลองใช้ไฟล์ .jpg หรือ .png')); };
    img.src = url;
  });
}

function drawScaled(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

// Reads the QR inside the shop's picture (a screenshot from the bank app or a
// photo of the sticker) and returns a smaller copy of the picture to store.
async function readQrPicture(file) {
  const img = await loadImage(file);
  const { default: jsQR } = await import('jsqr');
  let payload = '';
  for (const side of [1600, 900]) {
    const { canvas, ctx } = drawScaled(img, side);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(pixels.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
    if (code?.data) { payload = code.data.trim(); break; }
  }
  const { canvas } = drawScaled(img, 700);
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > 600_000) dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  return { payload, dataUrl };
}

export default function Settings() {
  const [form, setForm] = useState(null);
  const [picture, setPicture] = useState(undefined); // new data URL, null = remove, undefined = keep
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const fileRef = useRef(null);

  const load = () =>
    api('/admin/settings', { staff: true })
      .then((s) => { setForm({ shop_name: s.shop_name, ...s.payment }); setPicture(undefined); })
      .catch((e) => alertDialog(e.message));
  useEffect(() => { load(); }, []);

  if (!form) return <div className="spinner" />;

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setSavedAt(null); };
  const shownPicture = picture === undefined ? form.image_url : picture;
  const parsed = form.qr_payload ? parseThaiQr(form.qr_payload) : null;
  const idError = form.promptpay_id ? promptpayIdError(form.promptpay_id) : '';

  const choosePicture = async (file) => {
    if (!file) return;
    setReading(true);
    setReadNote('');
    try {
      const { payload, dataUrl } = await readQrPicture(file);
      const info = payload ? parseThaiQr(payload) : null;
      setPicture(dataUrl);
      set({ qr_payload: info ? payload : '' });
      setReadNote(info ? '' : payload ? 'not-thai-qr' : 'unreadable');
    } catch (e) {
      alertDialog(e.message);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removePicture = () => {
    setPicture(null);
    set({ qr_payload: '' });
    setReadNote('');
  };

  // What a bill of ฿100 would show with the current (unsaved) form.
  let preview = null;
  if (form.mode === 'id' && form.promptpay_id && !idError) {
    preview = { type: 'qr', payload: promptpayPayload(form.promptpay_id, SAMPLE_AMOUNT) };
  } else if (form.mode === 'image' && parsed) {
    preview = { type: 'qr', payload: withAmount(form.qr_payload, SAMPLE_AMOUNT) };
  } else if (form.mode === 'image' && shownPicture) {
    preview = { type: 'image', image_url: shownPicture };
  }
  if (preview) preview = { ...preview, amount: SAMPLE_AMOUNT, account_name: form.account_name };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payment = {
        enabled: form.enabled,
        mode: form.mode,
        promptpay_id: sanitizeId(form.promptpay_id),
        account_name: form.account_name,
        qr_payload: form.qr_payload,
      };
      if (picture !== undefined) payment.qr_image = picture;
      const s = await api('/admin/settings', { method: 'PUT', body: { shop_name: form.shop_name, payment }, staff: true });
      setForm({ shop_name: s.shop_name, ...s.payment });
      setPicture(undefined);
      setSavedAt(Date.now());
    } catch (err) {
      alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="settings" onSubmit={save}>
      <h2>ตั้งค่าร้าน</h2>

      <section className="settings-card">
        <h3>ข้อมูลร้าน</h3>
        <label className="field">
          <span>ชื่อร้าน (แสดงบนหัวบิล)</span>
          <input value={form.shop_name} maxLength={80} placeholder="เช่น ร้านอร่อยดี" onChange={(e) => set({ shop_name: e.target.value })} />
        </label>
      </section>

      <section className="settings-card">
        <div className="row between wrap gap">
          <h3>รับชำระเงินด้วยพร้อมเพย์</h3>
          <label className="switch">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            <span>{form.enabled ? 'แสดง QR ในบิล' : 'ปิดอยู่'}</span>
          </label>
        </div>
        <p className="muted small">
          เมื่อเปิดใช้ บิลที่พิมพ์และบิลในมือถือลูกค้า (หลังกดเรียกเช็คบิล) จะมี QR พร้อมเพย์ให้สแกนจ่าย
          ถ้าระบบอ่าน QR ได้ จะใส่ยอดเงินของบิลนั้นใน QR ให้เอง ลูกค้าไม่ต้องพิมพ์ยอด
        </p>

        <nav className="seg">
          <button type="button" className={form.mode === 'image' ? 'active' : ''} onClick={() => set({ mode: 'image' })}>อัปโหลดรูป QR ของร้าน</button>
          <button type="button" className={form.mode === 'id' ? 'active' : ''} onClick={() => set({ mode: 'id' })}>ใส่เบอร์ / เลขพร้อมเพย์</button>
        </nav>

        {form.mode === 'image' ? (
          <div className="settings-grid">
            <div className="upload-box">
              {shownPicture ? <img src={shownPicture} alt="QR พร้อมเพย์ของร้าน" /> : <div className="muted small center">ยังไม่มีรูป</div>}
            </div>
            <div className="settings-col">
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => choosePicture(e.target.files?.[0])} />
              <div className="row gap wrap">
                <button type="button" className="btn ghost" disabled={reading} onClick={() => fileRef.current?.click()}>
                  {reading ? 'กำลังอ่าน QR...' : shownPicture ? 'เปลี่ยนรูป' : 'เลือกรูป QR'}
                </button>
                {shownPicture && <button type="button" className="btn ghost danger" onClick={removePicture}>ลบรูป</button>}
              </div>
              <p className="small muted">ใช้รูป QR รับเงินจากแอปธนาคาร (แคปหน้าจอ "QR รับเงิน") หรือรูปถ่ายป้าย QR ของร้าน</p>
              {parsed && <p className="small ok">✓ อ่าน QR ได้: {parsed.label} — บิลจะมี QR พร้อมยอดเงินให้อัตโนมัติ</p>}
              {!parsed && shownPicture && (
                <p className="small warn-text">
                  {readNote === 'not-thai-qr'
                    ? 'QR ในรูปนี้ไม่ใช่ QR พร้อมเพย์ / Thai QR Payment'
                    : 'อ่านข้อมูลจาก QR ในรูปนี้ไม่ได้'}
                  {' '}บิลจะแสดงรูปนี้แทน และลูกค้าต้องพิมพ์ยอดเงินเอง ลองใช้รูปที่ครอปให้เห็น QR ชัดๆ หรือเลือก "ใส่เบอร์ / เลขพร้อมเพย์"
                </p>
              )}
            </div>
          </div>
        ) : (
          <label className="field">
            <span>เบอร์มือถือ / เลขบัตรประชาชน / เลขผู้เสียภาษี ที่ผูกพร้อมเพย์ไว้</span>
            <input inputMode="numeric" value={form.promptpay_id} placeholder="เช่น 081-234-5678" onChange={(e) => set({ promptpay_id: e.target.value })} />
            {idError && <span className="error small">{idError}</span>}
          </label>
        )}

        <label className="field">
          <span>ชื่อบัญชี (แสดงใต้ QR ให้ลูกค้าตรวจก่อนโอน)</span>
          <input value={form.account_name} maxLength={80} placeholder="เช่น นายสมชาย ใจดี" onChange={(e) => set({ account_name: e.target.value })} />
        </label>

        <p className="note-box small">
          ระบบยังตรวจสอบเงินเข้าเองไม่ได้ เมื่อลูกค้าโอนแล้ว ให้พนักงานดูยอดเงินเข้าในแอปธนาคาร แล้วกด "รับโอน/พร้อมเพย์"
          ในหน้าเช็คบิล ระบบจึงจะบันทึกยอดขายและเคลียร์โต๊ะ
        </p>
      </section>

      <aside className="settings-card settings-preview">
        <h3>ตัวอย่างบนบิล</h3>
        <div className="sample-bill">
          <div className="receipt-shop">{form.shop_name || 'ชื่อร้านของคุณ'}</div>
          <div className="small muted">บิลค่าอาหาร · โต๊ะ 1</div>
          <div className="row between receipt-total"><span>รวมทั้งหมด</span><strong>฿{SAMPLE_AMOUNT}</strong></div>
          {preview && form.enabled ? <PromptPayQR payment={preview} /> : (
            <p className="sample-empty small muted">
              {!form.enabled ? 'ปิดรับชำระด้วยพร้อมเพย์อยู่ บิลจะไม่มี QR'
                : form.mode === 'id' ? 'ใส่เบอร์หรือเลขพร้อมเพย์ แล้ว QR จะแสดงตรงนี้' : 'อัปโหลดรูป QR ของร้าน แล้ว QR จะแสดงตรงนี้'}
            </p>
          )}
        </div>
        {preview && form.enabled && (
          <p className="small muted">ลองสแกนด้วยแอปธนาคารเพื่อตรวจว่าชื่อบัญชีถูกต้อง (ไม่ต้องกดยืนยันโอน)</p>
        )}
      </aside>

      <div className="row gap end settings-actions">
        {savedAt && <span className="ok small">✓ บันทึกแล้ว</span>}
        <button className="btn primary" disabled={saving || reading}>{saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}</button>
      </div>
    </form>
  );
}
