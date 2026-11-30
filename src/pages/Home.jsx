export default function Home() {
  return (
    <div className="center-msg home">
      <h1>Mobile Order</h1>
      <p className="muted">ลูกค้า: สแกน QR Code ที่โต๊ะเพื่อดูเมนูและสั่งอาหาร</p>
      <div className="row gap center wrap">
        <a className="btn primary" href="/kitchen">หน้าจอครัว (KDS)</a>
        <a className="btn ghost" href="/admin">หลังร้าน (Admin)</a>
      </div>
    </div>
  );
}
