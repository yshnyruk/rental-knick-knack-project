import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { useMe } from '../api/hooks';

function Tab({ to, icon, label, end }: { to: string; icon: IconName; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `n-tab ${isActive ? 'is-active' : ''}`}>
      <span className="n-tab__ic">
        <Icon name={icon} />
      </span>
      {label}
    </NavLink>
  );
}

export function CustomerTabBar() {
  const me = useMe();
  return (
    <div className="fixed-bottom">
      <nav className="n-tabbar n-glass" aria-label="Головне меню">
        <Tab to="/" icon="hanger" label="Костюми" end />
        <Tab to="/items" icon="candle" label="Вироби" />
        <Tab to="/mine" icon="list" label="Мої" />
        <Tab to="/profile" icon="user" label={me.data?.role === 'CUSTOMER' ? 'Профіль' : 'Увійти'} />
      </nav>
    </div>
  );
}

/** Screens with the tab bar. Screens with their own action bar render without it. */
export function WithTabs() {
  const me = useMe();
  // The signed-in owner goes straight to the admin from the main screens (/, /items, /mine, /profile).
  if (me.data?.role === 'OWNER') return <Navigate to="/admin" replace />;
  return (
    <>
      <Outlet />
      <CustomerTabBar />
    </>
  );
}
