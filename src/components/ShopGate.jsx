import { Link, Navigate, useLocation } from 'react-router-dom';
import { shopInAddress } from '../api.js';
import Button from './Button.jsx';
import StaffGate from './StaffGate.jsx';

const OTHER = { kitchen: 'admin', admin: 'kitchen' };
const RIGHT = { kitchen: 'kitchen', admin: 'bills' }; // what somebody needs to see the page

// Shows a page of a shop ('kitchen' or 'admin') to who may see it there. /kitchen and
// /admin themselves, which are on home screens and in bookmarks, go on to the shop
// of who is signed in. The children get what StaffGate gives, and `base`: the start
// of the addresses of this shop.
export default function ShopGate({ title, app, children }) {
  const { pathname, search } = useLocation();
  return (
    <StaffGate title={title} app={app}>
      {(gate) => {
        const { me, info, logout } = gate;
        if (!shopInAddress()) return <Navigate to={`/s/${info.home}${pathname}${search}`} replace />;
        if (info.unknown_shop) {
          return (
            <Closed title="ไม่พบร้านนี้" text="ที่อยู่อาจพิมพ์ผิด หรือร้านเปลี่ยนชื่อในที่อยู่เว็บแล้ว" logout={logout}>
              <Link className="btn primary" to={`/s/${info.home}/${app}`}>ไปร้านของคุณ</Link>
            </Closed>
          );
        }
        if (!info.shop) {
          return (
            <Closed title="บัญชีนี้ไม่ได้อยู่ในร้านนี้" text={`ตอนนี้เข้าสู่ระบบเป็น ${me.name}`} logout={logout}>
              {me.platform
                ? <Link className="btn primary" to="/platform">ไปหน้าแอดมินกลาง</Link>
                : <Link className="btn primary" to={`/s/${info.home}/${app}`}>ไปร้านของคุณ</Link>}
            </Closed>
          );
        }
        const base = `/s/${info.shop.slug}`;
        if (me.can.includes(RIGHT[app])) return children({ ...gate, base });
        if (me.can.includes(RIGHT[OTHER[app]])) return <Navigate to={`${base}/${OTHER[app]}`} replace />;
        return (
          <Closed title="ร้านนี้ถูกระงับการใช้งานชั่วคราว" text="กรุณาติดต่อเจ้าของร้าน" logout={logout}>
            <Button kind="primary" onClick={() => window.location.reload()}>ลองอีกครั้ง</Button>
          </Closed>
        );
      }}
    </StaffGate>
  );
}

function Closed({ title, text, logout, children }) {
  return (
    <div className="center-msg">
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <div className="row gap center wrap">
        {children}
        <Button onClick={logout}>ออกจากระบบ</Button>
      </div>
    </div>
  );
}
