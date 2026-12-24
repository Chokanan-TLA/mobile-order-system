import { NavLink } from 'react-router-dom';
import { useAdmin } from '../Admin.jsx';
import { tabsFor } from './tabs.js';

// Switches between the pages under one tab of the back office. `tab` is its name
// in tabs.js. Nothing when there is only one page for this person.
export default function SubTabs({ tab, label }) {
  const { me, base } = useAdmin();
  const pages = tabsFor(me.can, base).find((t) => t.name === tab)?.pages ?? [];
  if (pages.length < 2) return null;
  return (
    <nav className="seg" aria-label={label}>
      {pages.map(([to, text]) => <NavLink key={to} to={to} end>{text}</NavLink>)}
    </nav>
  );
}
