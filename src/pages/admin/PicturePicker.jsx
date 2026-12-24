import { useRef, useState } from 'react';
import { shrinkPhoto } from '../../image.js';
import Button from '../../components/Button.jsx';

// The picture of a menu item: a photo from this device, or a link to one.
// `url` is what is saved now, `upload` a new photo as a data: URL, `errors` the
// form's (useFormErrors).
export default function PicturePicker({ url, upload, errors, onChange }) {
  const fileRef = useRef(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const isLink = !upload && url && !url.startsWith('/api/images/');

  const pick = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // the same file can be picked again
    if (!file) return;
    setError('');
    setReading(true);
    try {
      onChange({ image_url: '', image_data: await shrinkPhoto(file) });
    } catch (err) {
      setError(err.message);
    }
    setReading(false);
  };

  return (
    <div className="picture" role="group" aria-label="รูปเมนู">
      <Preview key={upload || url} src={upload || url} />
      <div className="picture-fields">
        <div className="row gap wrap">
          <Button icon="upload" loading={reading} onClick={() => fileRef.current.click()}>{upload || url ? 'เปลี่ยนรูปจากเครื่อง' : 'อัปโหลดรูปจากเครื่อง'}</Button>
          {(upload || url) && <Button kind="ghost" icon="trash" onClick={() => { setError(''); onChange({ image_url: '', image_data: undefined }); }}>เอารูปออก</Button>}
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
        {error && <p className="error small" role="alert">{error}</p>}
        <label className="field">
          <span>หรือใส่ลิงก์รูป (URL)</span>
          <input value={isLink ? url : ''} placeholder="https://..." {...errors.input('image_url')} onChange={(e) => onChange({ image_url: e.target.value.trim(), image_data: undefined })} />
          {errors.message('image_url')}
        </label>
      </div>
    </div>
  );
}

function Preview({ src }) {
  const [state, setState] = useState('loading');
  if (!src) return <div className="picture-box muted small">ยังไม่มีรูป</div>;
  if (!/^(https?:\/\/|\/api\/images\/|data:)/i.test(src)) return <div className="picture-box error small">ลิงก์ต้องขึ้นต้นด้วย https://</div>;
  return (
    <div className="picture-box">
      {state === 'loading' && <span className="muted small">กำลังโหลดรูป...</span>}
      {state === 'error' && (
        <span className="error small">โหลดรูปจากลิงก์นี้ไม่ได้ ลองบันทึกรูปลงเครื่องแล้วกด "อัปโหลดรูปจากเครื่อง" แทน</span>
      )}
      <img src={src} alt="ตัวอย่างรูปเมนู" referrerPolicy="no-referrer" hidden={state !== 'ok'} onLoad={() => setState('ok')} onError={() => setState('error')} />
    </div>
  );
}
