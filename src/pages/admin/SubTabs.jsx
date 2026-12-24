import { NavLink } from 'react-router-dom';

export const TABLE_VIEWS = [['/admin/tables', 'สถานะโต๊ะ'], ['/admin/tables/qr', 'จัดการ QR']];
export const SALES_VIEWS = [['/admin/sales', 'สรุปยอดขาย'], ['/admin/sales/bills', 'ประวัติบิล']];

// Switches between the pages under one tab of the back office.
export default function SubTabs({ views, label }) {
  return (
    <nav className="seg" aria-label={label}>
      {views.map(([to, text]) => <NavLink key={to} to={to} end>{text}</NavLink>)}
    </nav>
  );
}
