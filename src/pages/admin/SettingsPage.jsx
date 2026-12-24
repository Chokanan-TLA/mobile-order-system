import { useRef, useState } from 'react';
import { api } from '../../api.js';
import { drawScaled, loadImage, shrinkLogo } from '../../image.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import PromptPayQR from '../../components/PromptPayQR.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import Switch from '../../components/Switch.jsx';
import { toast } from '../../components/Toast.jsx';
import { useFormErrors } from '../../useFormErrors.jsx';
import { useUnsavedWarning } from '../../useUnsavedWarning.js';
import { parseThaiQr, promptpayIdError, promptpayPayload, sanitizeId, withAmount } from '../../../shared/promptpay.js';

const SAMPLE_AMOUNT = 100;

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

export default function SettingsPage() {
  const { data: saved, error, reload } = useLoad('/admin/settings');
  if (!saved) return <><h2>ตั้งค่าร้าน</h2><Loading error={error} onRetry={reload}><Skeleton height={230} /><Skeleton height={420} /></Loading></>;
  return <SettingsForm saved={saved} />;
}

const formOf = (settings) => ({ shop_name: settings.shop_name, logo_url: settings.logo_url, ...settings.payment });

function SettingsForm({ saved }) {
  const [stored, setStored] = useState(() => formOf(saved));
  const [form, setForm] = useState(stored);
  // New pictures: a data: URL, null = remove it, undefined = keep what is there.
  const [logo, setLogo] = useState(undefined);
  const [picture, setPicture] = useState(undefined); // the shop's own QR
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState('');
  const [saving, setSaving] = useState(false);
  const logoRef = useRef(null);
  const fileRef = useRef(null);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const shownLogo = logo === undefined ? form.logo_url : logo;
  const shownPicture = picture === undefined ? form.image_url : picture;
  const parsed = form.qr_payload ? parseThaiQr(form.qr_payload) : null;
  const idError = form.promptpay_id ? promptpayIdError(form.promptpay_id) : '';
  const problems = {};
  if (form.mode === 'id' && (idError || (form.enabled && !form.promptpay_id))) problems.promptpay_id = idError || 'ใส่เบอร์หรือเลขพร้อมเพย์ก่อนเปิดใช้';
  if (form.mode === 'image' && form.enabled && !shownPicture) problems.picture = 'อัปโหลดรูป QR ของร้านก่อนเปิดใช้';
  const errors = useFormErrors(problems);
  useUnsavedWarning(logo !== undefined || picture !== undefined || JSON.stringify(form) !== JSON.stringify(stored));

  const chooseLogo = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // the same file can be picked again
    if (!file) return;
    try { setLogo(await shrinkLogo(file)); } catch (err) { alertDialog(err.message); }
  };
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
    if (!errors.check(e)) return;
    setSaving(true);
    try {
      const payment = {
        enabled: form.enabled,
        mode: form.mode,
        // A half-typed number behind the other choice must not stop the saving.
        promptpay_id: sanitizeId(idError ? stored.promptpay_id : form.promptpay_id),
        account_name: form.account_name,
        qr_payload: form.qr_payload,
      };
      if (picture !== undefined) payment.qr_image = picture;
      const s = await api('/admin/settings', { method: 'PUT', body: { shop_name: form.shop_name, logo, payment }, staff: true });
      setStored(formOf(s));
      setForm(formOf(s));
      setLogo(undefined);
      setPicture(undefined);
      toast('บันทึกการตั้งค่าแล้ว');
    } catch (err) {
      alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="settings" noValidate onSubmit={save}>
      <h2>ตั้งค่าร้าน</h2>

      <section className="card settings-card">
        <h3>ข้อมูลร้าน</h3>
        <label className="field">
          <span>ชื่อร้าน (แสดงบนหน้าสั่งอาหารของลูกค้าและหัวบิล)</span>
          <input value={form.shop_name} maxLength={80} placeholder="เช่น ร้านอร่อยดี" onChange={(e) => set({ shop_name: e.target.value })} />
        </label>
        <div className="settings-grid" role="group" aria-label="โลโก้ร้าน">
          <div className="upload-box logo-box">
            {shownLogo ? <img src={shownLogo} alt="โลโก้ร้าน" /> : <span className="muted"><Icon name="store" size={32} /></span>}
          </div>
          <div className="settings-col">
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={chooseLogo} />
            <div className="row gap wrap">
              <Button icon="upload" onClick={() => logoRef.current.click()}>{shownLogo ? 'เปลี่ยนโลโก้' : 'เลือกรูปโลโก้'}</Button>
              {shownLogo && <Button kind="ghost" icon="trash" onClick={() => setLogo(null)}>ลบโลโก้</Button>}
            </div>
            <p className="small muted">แสดงข้างชื่อร้านบนหน้าสั่งอาหาร ใช้รูปสี่เหลี่ยมจัตุรัสจะสวยที่สุด</p>
          </div>
        </div>
      </section>

      <section className="card settings-card">
        <div className="row between wrap gap">
          <h3>รับชำระเงินด้วยพร้อมเพย์</h3>
          <Switch checked={form.enabled} onChange={(enabled) => set({ enabled })} label="รับชำระเงินด้วยพร้อมเพย์" on="แสดง QR ในบิล" off="ปิดอยู่" />
        </div>
        <p className="muted small">
          เมื่อเปิดใช้ บิลที่พิมพ์และบิลในมือถือลูกค้า (หลังกดเรียกเช็คบิล) จะมี QR พร้อมเพย์ให้สแกนจ่าย
          ถ้าระบบอ่าน QR ได้ จะใส่ยอดเงินของบิลนั้นใน QR ให้เอง ลูกค้าไม่ต้องพิมพ์ยอด
        </p>

        <div className="seg" role="group" aria-label="วิธีตั้งค่า QR">
          <button type="button" aria-pressed={form.mode === 'image'} onClick={() => set({ mode: 'image' })}>อัปโหลดรูป QR ของร้าน</button>
          <button type="button" aria-pressed={form.mode === 'id'} onClick={() => set({ mode: 'id' })}>ใส่เบอร์ / เลขพร้อมเพย์</button>
        </div>

        {form.mode === 'image' ? (
          <div className="settings-grid settings-qr">
            <div className="upload-box">
              {shownPicture ? <img src={shownPicture} alt="QR พร้อมเพย์ของร้าน" /> : <div className="muted small center">ยังไม่มีรูป</div>}
            </div>
            <div className="settings-col">
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => choosePicture(e.target.files?.[0])} />
              <div className="row gap wrap">
                <Button icon="upload" loading={reading} onClick={() => fileRef.current?.click()}>{shownPicture ? 'เปลี่ยนรูป' : 'เลือกรูป QR'}</Button>
                {shownPicture && <Button kind="ghost" icon="trash" onClick={removePicture}>ลบรูป</Button>}
              </div>
              {errors.message('picture')}
              <p className="small muted">ใช้รูป QR รับเงินจากแอปธนาคาร (แคปหน้าจอ "QR รับเงิน") หรือรูปถ่ายป้าย QR ของร้าน</p>
              {parsed && <p className="small ok">อ่าน QR ได้: {parsed.label} บิลจะมี QR พร้อมยอดเงินให้อัตโนมัติ</p>}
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
            <input inputMode="numeric" value={form.promptpay_id} placeholder="เช่น 081-234-5678" {...errors.input('promptpay_id')} onChange={(e) => set({ promptpay_id: e.target.value })} />
            {errors.message('promptpay_id')}
          </label>
        )}

        <label className="field">
          <span>ชื่อบัญชี (แสดงใต้ QR ให้ลูกค้าตรวจก่อนโอน)</span>
          <input value={form.account_name} maxLength={80} placeholder="เช่น นายสมชาย ใจดี" onChange={(e) => set({ account_name: e.target.value })} />
        </label>

        <p className="note-box small">
          ระบบยังตรวจสอบเงินเข้าเองไม่ได้ เมื่อลูกค้าโอนแล้ว ให้พนักงานดูยอดเงินเข้าในแอปธนาคาร แล้วเลือก "พร้อมเพย์ / โอน"
          และกดยืนยันในหน้าเช็คบิล ระบบจึงจะบันทึกยอดขายและเคลียร์โต๊ะ
        </p>
      </section>

      <aside className="card settings-card settings-preview">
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
        <Button kind="primary" type="submit" disabled={reading} loading={saving}>บันทึกการตั้งค่า</Button>
      </div>
    </form>
  );
}
