import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useOutletContext } from 'react-router-dom';
import { useAlertSound } from '../sound.js';
import Button from '../components/Button.jsx';
import HomeScreenApp from '../components/HomeScreenApp.jsx';
import Icon from '../components/Icon.jsx';
import SoundButton from '../components/SoundButton.jsx';
import StaffGate from '../components/StaffGate.jsx';
import AlertBar from './admin/AlertBar.jsx';
import BillModal from './admin/BillModal.jsx';
import { useLive } from './admin/useLive.js';

// address (also the icon's name), label
const TABS = [['menu', 'เมนู'], ['categories', 'หมวดหมู่'], ['tables', 'โต๊ะ'], ['sales', 'ยอดขาย'], ['settings', 'ตั้งค่า']];

// Where a page was scrolled to is remembered per visit. A page that is opened by
// its address is always the first visit, so there the address counts.
const visit = (location) => (location.key === 'default' ? location.pathname : location.key);

// What the layout shares with its pages:
// { tables, requests, reload(), acknowledge({ requests, orders }), openBill(table) }
export const useAdmin = useOutletContext;

export default function Admin() {
  return <StaffGate title="หลังร้าน (Admin)">{(gate) => <Layout {...gate} />}</StaffGate>;
}

function Layout({ logout, expired }) {
  const sound = useAlertSound('admin');
  const { tables, requests, orders, error, reload, acknowledge } = useLive({ announce: sound.announce, onSignedOut: expired });
  const [billFor, setBillFor] = useState(null); // the table whose bill is open
  const tablesCalling = new Set(requests.map((r) => r.table_id)).size;

  const { pathname } = useLocation();
  const alerts = requests.length + orders.length;
  useEffect(() => {
    const tab = TABS.find(([to]) => pathname.startsWith(`/admin/${to}`));
    document.title = `${alerts ? `(${alerts}) ` : ''}${tab ? `${tab[1]} · ` : ''}หลังร้าน`;
    return () => { document.title = 'Mobile Order'; };
  }, [pathname, alerts]);

  return (
    <div className="admin">
      <HomeScreenApp name="admin" />
      <header className="admin-header no-print">
        <div className="admin-bar">
          <h1>หลังร้าน</h1>
          <nav className="admin-nav" aria-label="เมนูหลังร้าน">
            {TABS.map(([to, label]) => (
              <NavLink key={to} to={`/admin/${to}`}>
                <Icon name={to} size={22} />
                <span>{label}</span>
                {to === 'tables' && tablesCalling > 0 && <span className="alert-count" title="โต๊ะที่เรียกอยู่">{tablesCalling}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="row gap">
            <SoundButton sound={sound} onlyIcon />
            <Link className="btn ghost" to="/kitchen" aria-label="จอครัว">
              <Icon name="kitchen" /><span className="desktop-text">จอครัว</span>
            </Link>
            <Button kind="ghost" icon="logout" aria-label="ออกจากระบบ" onClick={logout}><span className="desktop-text">ออกจากระบบ</span></Button>
          </div>
        </div>
        {error && <div className="offline" role="alert">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...</div>}
        <AlertBar
          requests={requests}
          orders={orders}
          onAcknowledge={acknowledge}
          onBill={(tableId) => setBillFor(tables.find((t) => t.id === tableId))}
        />
      </header>
      <main className="admin-main">
        <Outlet context={{ tables, requests, reload, acknowledge, openBill: setBillFor }} />
      </main>
      {billFor && <BillModal table={billFor} onClose={() => setBillFor(null)} onPaid={() => { setBillFor(null); reload(); }} />}
      <ScrollRestoration getKey={visit} />
    </div>
  );
}
