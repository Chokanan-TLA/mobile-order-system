import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';

// A line at the top of the pages of a shop for who needs to know which shop this
// is: somebody with several, and somebody who can only look. Nothing for the others.
export default function ShopStrip({ me, info, app }) {
  const navigate = useNavigate();
  const { shop, shops } = info;
  const name = shop.name || shop.slug;
  if (me.viewing) {
    return (
      <Strip looking>
        <span className="grow">กำลังดู <strong>{name}</strong> แบบอ่านอย่างเดียว{shop.suspended && ' (ร้านนี้ถูกระงับอยู่)'}</span>
        <Link className="btn secondary small" to="/platform">กลับแอดมินกลาง</Link>
      </Strip>
    );
  }
  return (
    <>
      {shop.suspended && (
        <Strip looking>
          <span className="grow"><strong>ร้านนี้ถูกระงับชั่วคราว</strong> ลูกค้าสั่งไม่ได้ คุณยังดูและดาวน์โหลดยอดขายได้</span>
        </Strip>
      )}
      {(shops.length > 1 || me.platform) && (
        <Strip>
          <Icon name="store" />
          {shops.length > 1
            ? (
              <select className="grow" aria-label="ร้านที่กำลังดู" value={shop.slug} onChange={(e) => navigate(`/s/${e.target.value}/${app}`)}>
                {shops.map((s) => <option key={s.slug} value={s.slug}>{s.name || s.slug}</option>)}
              </select>
            )
            : <span className="grow one-line">{name}</span>}
          {me.platform && <Link className="btn ghost small" to={info.applications ? '/platform/applications' : '/platform'}>แอดมินกลาง{info.applications > 0 && <span className="alert-count" title="ใบสมัครที่รอตรวจ">{info.applications}</span>}</Link>}
        </Strip>
      )}
    </>
  );
}

const Strip = ({ looking, children }) => <div className={`shop-strip no-print ${looking ? 'looking' : ''}`}><div>{children}</div></div>;
