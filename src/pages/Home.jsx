import Icon from '../components/Icon.jsx';

export default function Home() {
  return (
    <div className="center-msg">
      <h1>Mobile Order</h1>
      <p className="muted">ลูกค้า: สแกน QR Code ที่โต๊ะเพื่อดูเมนูและสั่งอาหาร</p>
      <div className="row gap center wrap">
        <a className="btn primary" href="/kitchen"><Icon name="kitchen" />หน้าจอครัว (KDS)</a>
        <a className="btn secondary" href="/admin"><Icon name="store" />หลังร้าน (Admin)</a>
      </div>
      <p className="muted">มีร้านอาหารและอยากใช้ระบบนี้? <a className="link" href="/apply">สมัครเปิดร้าน</a></p>
    </div>
  );
}
