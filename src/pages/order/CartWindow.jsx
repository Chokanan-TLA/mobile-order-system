import { baht } from '../../api.js';
import Button from '../../components/Button.jsx';
import Modal from '../../components/Modal.jsx';
import Stepper from '../../components/Stepper.jsx';

// What the customer is about to order; `cart` is from useCart.
export default function CartWindow({ cart, sending, onClose, onOrder }) {
  return (
    <Modal
      title="ตะกร้าของฉัน"
      onClose={onClose}
      footer={(
        <Button kind="primary" className="block" disabled={!cart.lines.length || cart.blocked || cart.tooMany} loading={sending} onClick={onOrder}>
          {cart.blocked ? 'ลบรายการที่สั่งไม่ได้ออกก่อน' : cart.tooMany ? 'ลดจำนวนรายการที่เหลือไม่พอก่อน' : 'ยืนยันสั่งอาหาร'}
        </Button>
      )}
    >
      {cart.lines.length === 0 && <p className="muted">ตะกร้าว่าง</p>}
      {cart.lines.map((l) => (
        <div key={l.key} className={`cart-line ${l.problem ? 'blocked' : ''}`}>
          <div className="grow">
            <div className="cart-name">{l.name}</div>
            <div className="muted small">{l.picked.join(', ')}{l.note && ` · หมายเหตุ: ${l.note}`}</div>
            {l.tooMany && <div className="cart-problem">{l.tooMany}</div>}
            {l.problem ? <div className="cart-problem">{l.problem}</div> : <div className="small">{baht(l.total)}</div>}
          </div>
          {l.problem
            ? <Button kind="ghost" icon="trash" aria-label={`ลบ ${l.name} ออกจากตะกร้า`} onClick={() => cart.setQty(l.key, 0)}>ลบ</Button>
            : <Stepper value={l.qty} max={l.max} onChange={(qty) => cart.setQty(l.key, qty)} />}
        </div>
      ))}
      <div className="row between total"><span>รวม</span><strong>{baht(cart.total)}</strong></div>
    </Modal>
  );
}
