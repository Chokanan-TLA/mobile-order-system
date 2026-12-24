import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useOutletContext } from 'react-router-dom';
import { useAlertSound } from '../sound.js';
import Button from '../components/Button.jsx';
import Icon from '../components/Icon.jsx';
import SoundButton from '../components/SoundButton.jsx';
import StaffGate from '../components/StaffGate.jsx';
import AlertBar from './admin/AlertBar.jsx';
import BillModal from './admin/BillModal.jsx';
import { tabsFor } from './admin/tabs.js';
import { useLive } from './admin/useLive.js';

// Where a page was scrolled to is remembered per visit. A page that is opened by
// its address is always the first visit, so there the address counts.
const visit = (location) => (location.key === 'default' ? location.pathname : location.key);

// What the layout shares with its pages:
// { me, tables, requests, reload(), acknowledge({ requests, orders }), openBill(table) }
export const useAdmin = useOutletContext;

export default function Admin() {
  return <StaffGate title="หลังร้าน (Admin)" app="admin">{(gate) => (gate.me.can.includes('bills') ? <Layout {...gate} /> : <Navigate to="/kitchen" replace />)}</StaffGate>;
}

function Layout({ me, logout, expired }) {
  const tabs = tabsFor(me.can);
  const sound = useAlertSound('admin');
  const { tables, requests, orders, error, reload, acknowledge } = useLive({ announce: sound.announce, onSignedOut: expired });
  const [billFor, setBillFor] = useState(null); // the table whose bill is open
  const tablesCalling = new Set(requests.map((r) => r.table_id)).size;

  const { pathname } = useLocation();
  const alerts = requests.length + orders.length;
  useEffect(() => {
    const tab = tabs.find(({ name }) => pathname.startsWith(`/admin/${name}`));
    document.title = `${alerts ? `(${alerts}) ` : ''}${tab ? `${tab.label} · ` : ''}หลังร้าน`;
    return () => { document.title = 'Mobile Order'; };
  }, [pathname, alerts]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = tabs.flatMap((tab) => tab.pages.map(([path]) => path));
  const shown = pathname.replace(/\/+$/, '');

  return (
    <div className="admin">
      <header className="admin-header no-print">
        <div className="admin-bar">
          <h1>หลังร้าน</h1>
          <nav className="admin-nav" aria-label="เมนูหลังร้าน">
            {tabs.map(({ name, label, pages: [[path]] }) => (
              <NavLink key={name} to={path}>
                <Icon name={name} size={22} />
                <span>{label}</span>
                {name === 'tables' && tablesCalling > 0 && <span className="alert-count" title="โต๊ะที่เรียกอยู่">{tablesCalling}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="row gap">
            <SoundButton sound={sound} onlyIcon />
            <Link className="btn ghost" to="/kitchen" aria-label="จอครัว">
              <Icon name="kitchen" /><span className="desktop-text">จอครัว</span>
            </Link>
            <Button kind="ghost" icon="logout" aria-label="ออกจากระบบ" title={me.name} onClick={logout}><span className="desktop-text">ออกจากระบบ</span></Button>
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
        {pages.includes(shown) ? <Outlet context={{ me, tables, requests, reload, acknowledge, openBill: setBillFor }} /> : <Navigate to={pages[0]} replace />}
      </main>
      {billFor && <BillModal table={billFor} onClose={() => setBillFor(null)} onPaid={() => { setBillFor(null); reload(); }} />}
      <ScrollRestoration getKey={visit} />
    </div>
  );
}
