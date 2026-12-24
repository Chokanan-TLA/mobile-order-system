import Button from './Button.jsx';
import { alertDialog } from './Dialog.jsx';
import Modal from './Modal.jsx';
import { toast } from './Toast.jsx';

// Somebody's new PIN, or the link to choose a password. The only moment that
// anybody sees it: the server keeps no copy. `valid`: how long the link works.
export default function Secret({ secret: { name, pin, link }, valid = '24 ชั่วโมง', onClose }) {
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
          : `ส่งให้เจ้าตัวเท่านั้น ลิงก์ใช้ได้ครั้งเดียวภายใน ${valid} และจะไม่แสดงอีก`}
      </p>
    </Modal>
  );
}
