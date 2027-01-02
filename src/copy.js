import { alertDialog } from './components/Dialog.jsx';
import { toast } from './components/Toast.jsx';

export async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    alertDialog(`คัดลอกอัตโนมัติไม่ได้ ให้แตะค้างที่ข้อความนี้แล้วคัดลอกเอง\n\n${text}`);
  }
}
