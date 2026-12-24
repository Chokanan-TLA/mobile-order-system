import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { baht } from '../api.js';
import Icon from './Icon.jsx';

// PromptPay QR for a bill. `payment` comes from the server:
//   { type: 'qr', payload, amount, account_name }   -> QR with the amount filled in
//   { type: 'image', image_url, amount, account_name } -> the shop's own QR picture
export default function PromptPayQR({ payment, fileName }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let alive = true;
    setSrc('');
    if (payment?.type === 'qr') {
      QRCode.toDataURL(payment.payload, { width: 480, margin: 2, errorCorrectionLevel: 'M' })
        .then((url) => alive && setSrc(url))
        .catch(() => {});
    } else if (payment?.type === 'image') {
      setSrc(payment.image_url);
    }
    return () => { alive = false; };
  }, [payment?.type, payment?.payload, payment?.image_url]);

  if (!payment) return null;
  return (
    <div className="pp card">
      <div className="pp-title">สแกนจ่ายด้วยพร้อมเพย์</div>
      {src ? <img className="pp-qr" src={src} alt="QR พร้อมเพย์" /> : <div className="pp-qr pp-loading" />}
      {payment.type === 'qr' ? (
        <div className="pp-amount">ยอดชำระ {baht(payment.amount)}</div>
      ) : (
        <div className="pp-amount">กรุณาใส่ยอด {baht(payment.amount)} ในแอปธนาคาร</div>
      )}
      {payment.account_name && <div className="small">ชื่อบัญชี: {payment.account_name}</div>}
      {fileName && src && (
        <a className="btn secondary small no-print" href={src} download={fileName}><Icon name="download" />บันทึกรูป QR</a>
      )}
    </div>
  );
}
