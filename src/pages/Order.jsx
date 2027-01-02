import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, baht } from '../api.js';
import { useLiveData } from '../useLiveData.js';
import Button from '../components/Button.jsx';
import { alertDialog } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';
import Loading from '../components/Loading.jsx';
import Modal from '../components/Modal.jsx';
import Skeleton from '../components/Skeleton.jsx';
import { toast } from '../components/Toast.jsx';
import BillWindow from './order/BillWindow.jsx';
import CartWindow from './order/CartWindow.jsx';
import ItemPicker from './order/ItemPicker.jsx';
import MenuList from './order/MenuList.jsx';
import MyOrders from './order/MyOrders.jsx';
import { useCart } from './order/useCart.js';

// The page a customer opens with the QR code on the table.
export default function Order() {
  const { token } = useParams();
  const [page, setPage] = useState('menu'); // menu | orders
  const [open, setOpen] = useState(null); // the window over it: cart | bill
  const [picking, setPicking] = useState(null); // the menu item whose options are open
  const [sending, setSending] = useState(false);
  const [billSent, setBillSent] = useState(false); // the "bill requested" message
  const menu = useLiveData(`/tables/${token}/menu`, 30_000); // dishes sell out while a customer is choosing
  const live = useLiveData(`/tables/${token}/live${open === 'bill' ? '?bill=1' : ''}`, 4000);
  const cart = useCart(token, menu.data?.items);

  const shopName = menu.data && (menu.data.shop.name || 'สั่งอาหาร');
  useEffect(() => { if (shopName) document.title = shopName; }, [shopName]);

  const loaded = menu.data && live.data;
  const closed = live.error?.status === 404; // staff closed the table or gave it a new QR
  // The shop is suspended (423, see app.js). This page goes on by itself afterwards.
  const pause = [live.error, menu.error].find((e) => e?.status === 423);
  if (pause) {
    return (
      <div className="center-msg" role="alert">
        <span className="logo"><Icon name="store" size={24} /></span>
        <h2>ขออภัยในความไม่สะดวก</h2>
        <p>{pause.message}</p>
      </div>
    );
  }
  if (closed || (!loaded && (live.error || menu.error))) {
    return (
      <div className="center-msg" role="alert">
        <h2>ขออภัย</h2>
        <p>{(live.error ?? menu.error).message}</p>
        {closed
          ? <p className="muted">กรุณาสแกน QR Code ที่โต๊ะอีกครั้ง หรือแจ้งพนักงาน</p>
          : <Button onClick={() => { live.reload(); menu.reload(); }}>ลองอีกครั้ง</Button>}
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="customer">
        <Loading>
          <Skeleton height={64} />
          <div className="menu-list"><Skeleton className="menu-grid" count={8} height={102} /></div>
        </Loading>
      </div>
    );
  }

  const { table, orders, requests, bill } = live.data;
  const call = (type) => requests.find((r) => r.type === type);
  const billCall = call('bill');
  const openOrders = orders.filter((o) => !['served', 'cancelled'].includes(o.status)).length;

  const goTo = (next) => {
    setPage(next);
    window.scrollTo(0, 0);
  };
  const callStaff = (type) => live.change(
    (d) => ({ ...d, requests: [...d.requests, { id: `new-${type}`, type, status: 'open' }] }),
    () => api(`/tables/${token}/requests`, { method: 'POST', body: { type } }),
  );
  const callWaiter = async () => {
    if (call('waiter') || (await callStaff('waiter'))) toast('เรียกพนักงานแล้ว กรุณารอสักครู่');
  };
  const askForBill = async () => { if (await callStaff('bill')) setBillSent(true); };

  const addToCart = (item, line) => {
    cart.add(item, line);
    setPicking(null);
    toast(`เพิ่ม ${item.name} ลงตะกร้าแล้ว`);
  };
  const openCart = () => {
    setOpen('cart');
    menu.reload();
  };
  const order = async () => {
    setSending(true);
    try {
      const items = cart.lines.map(({ menuItemId, qty, choices, note }) => ({ menuItemId, qty, choices, note }));
      await api('/orders', { method: 'POST', body: { tableToken: token, items } });
      cart.clear();
      await live.reload();
      setOpen(null);
      goTo('orders');
      toast('ส่งออเดอร์เข้าครัวแล้ว');
    } catch (e) {
      alertDialog(e.message);
      menu.reload();
    }
    setSending(false);
  };

  return (
    <div className="customer">
      <Header shop={menu.data.shop} name={shopName} table={table}>
        <Button className="small" onClick={() => goTo(page === 'orders' ? 'menu' : 'orders')}>
          {page === 'orders' ? 'ดูเมนู' : `ออเดอร์ของฉัน${openOrders ? ` (${openOrders})` : ''}`}
        </Button>
      </Header>
      {live.error && <div className="offline" role="alert">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...</div>}

      <div className="service-strip">
        <Button icon="bell" className={`small ${call('waiter') ? 'waiting' : ''}`} onClick={callWaiter}>{call('waiter') ? 'เรียกแล้ว รอสักครู่' : 'เรียกพนักงาน'}</Button>
        <Button icon="bill" className={`small ${billCall ? 'waiting' : ''}`} onClick={() => setOpen('bill')}>{billCall ? 'แจ้งเช็คบิลแล้ว' : 'ขอเช็คบิล'}</Button>
      </div>

      {page === 'orders' ? <MyOrders orders={orders} /> : <MenuList menu={menu.data} onPick={setPicking} />}

      {cart.count > 0 && (
        <div className="cart-bar">
          <Button kind="primary" className="block" onClick={openCart}>
            <span className="badge">{cart.count}</span> ดูตะกร้า <span className="push">{baht(cart.total)}</span>
          </Button>
        </div>
      )}

      {open === 'cart' && <CartWindow cart={cart} sending={sending} onClose={() => setOpen(null)} onOrder={order} />}
      {open === 'bill' && (
        <BillWindow
          table={table} bill={bill} asked={billCall?.status ?? null} error={live.error}
          onRetry={live.reload} onClose={() => setOpen(null)} onAsk={askForBill}
        />
      )}
      {billSent && (
        <Modal
          size="sm" className="popup" title="เรียกเช็คบิลแล้ว" onClose={() => setBillSent(false)}
          footer={<Button kind="primary" className="block" data-autofocus onClick={() => setBillSent(false)}>ตกลง</Button>}
        >
          <div className="popup-icon"><Icon name="bill" size={36} /></div>
          <p className="muted">พนักงานจะติดต่อคุณในอีกสักครู่{bill?.payment ? ' หรือสแกน QR พร้อมเพย์ในบิลเพื่อชำระได้เลย' : ''}</p>
        </Modal>
      )}
      {picking && <ItemPicker item={picking} max={cart.room(picking)} onClose={() => setPicking(null)} onAdd={addToCart} />}
    </div>
  );
}

// Tells the category bar, which sticks right under the header, how tall that
// is: a long shop name takes two lines.
function measure(header) {
  const observer = new ResizeObserver(() => header.parentElement.style.setProperty('--head', `${header.getBoundingClientRect().height}px`));
  observer.observe(header);
  return () => observer.disconnect();
}

function Header({ shop, name, table, children }) {
  return (
    <header ref={measure} className="c-header">
      {shop.logo_url ? <img className="logo" src={shop.logo_url} alt="" /> : <span className="logo"><Icon name="store" size={24} /></span>}
      <div className="grow">
        <h1 className="clamp">{name}</h1>
        <div className="c-table one-line">{table.name}</div>
      </div>
      {children}
    </header>
  );
}
