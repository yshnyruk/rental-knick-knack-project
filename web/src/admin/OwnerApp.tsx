import { NavLink, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useMe } from '../api/hooks';
import { Icon, type IconName } from '../components/Icon';
import { Loading, ShopName } from '../components/ui';
import { SignInForm } from '../customer/AccountPages';
import { TodayPage } from './TodayPage';
import { BookingsPage, OccupancyPage, OwnerBookingPage } from './BookingsPages';
import { NewBookingPage } from './NewBookingPage';
import { OrdersPage, OwnerOrderPage } from './OrdersPages';
import { PaymentsPage, ReturnDetailPage, ReturnsPage } from './MoneyPages';
import { CatalogPage, CostumeEditorPage, ItemEditorPage, TakeOutPage } from './CatalogPages';
import { CategoriesPage, MorePage } from './SettingsPages';

function Tab({ to, icon, label, end, badge }: { to: string; icon: IconName; label: string; end?: boolean; badge?: number }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `n-tab ${isActive ? 'is-active' : ''}`}>
      <span className="n-tab__ic" style={{ position: 'relative' }}>
        <Icon name={icon} />
        {!!badge && <span style={{ position: 'absolute', top: -2, right: 4, minWidth: 16, height: 16, borderRadius: 8, background: 'var(--error)', color: 'var(--on-burgundy)', font: '700 10px/16px var(--font-sans)', textAlign: 'center' }}>{badge}</span>}
      </span>
      {label}
    </NavLink>
  );
}

function Shell() {
  const today = useQuery({ queryKey: ['admin', 'today'], queryFn: () => api.get('/admin/today'), refetchInterval: 60_000 });
  const attention = (today.data?.alerts.flaggedRefunds ?? 0) + (today.data?.alerts.manualRefunds ?? 0) + (today.data?.returnRequests ?? 0);
  return (
    <div className="owner-shell">
      <div className="fixed-bottom">
        <nav className="n-tabbar n-glass" aria-label="Меню власниці">
          <Tab to="/admin" icon="sun" label="Сьогодні" end />
          <Tab to="/admin/bookings" icon="calendar" label="Бронювання" />
          <Tab to="/admin/orders" icon="box" label="Замовлення" />
          <Tab to="/admin/catalog" icon="grid" label="Каталог" />
          <Tab to="/admin/more" icon="more" label="Ще" badge={attention} />
        </nav>
      </div>
      <Outlet />
    </div>
  );
}

/** O-01 */
function SignIn() {
  const nav = useNavigate();
  return (
    <main className="app">
      <section className="pad center stack" style={{ marginTop: 96, alignItems: 'center' }}>
        <span className="n-wordmark"><ShopName /></span>
        <h1 className="h1">Кабінет власниці</h1>
      </section>
      <section className="pad sec"><SignInForm as="owner" onDone={() => nav('/admin')} /></section>
    </main>
  );
}

export function OwnerApp() {
  const me = useMe();
  if (me.isLoading) return <Loading />;
  if (me.data?.role !== 'OWNER') {
    return (
      <Routes>
        <Route path="login" element={<SignIn />} />
        <Route path="*" element={<Navigate to="/admin/login" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="login" element={<Navigate to="/admin" replace />} />
      <Route element={<Shell />}>
        <Route index element={<TodayPage />} />
        <Route path="bookings" element={<BookingsPage />} />
        <Route path="occupancy" element={<OccupancyPage />} />
        <Route path="bookings/new" element={<NewBookingPage />} />
        <Route path="bookings/:id" element={<OwnerBookingPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/:id" element={<OwnerOrderPage />} />
        <Route path="returns" element={<ReturnsPage />} />
        <Route path="returns/:id" element={<ReturnDetailPage />} />
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="costumes/:id" element={<CostumeEditorPage />} />
        <Route path="costumes/:id/takeout" element={<TakeOutPage />} />
        <Route path="items/:id" element={<ItemEditorPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="more" element={<MorePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
