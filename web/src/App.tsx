import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { WithTabs } from './customer/Layout';
import { CostumesPage } from './customer/CostumesPage';
import { CostumePage } from './customer/CostumePage';
import { BasketPage } from './customer/BasketPage';
import { CheckoutPage } from './customer/CheckoutPage';
import { PaymentPage } from './customer/PaymentPage';
import { BookingConfirmedPage, BookingPage, TimePage } from './customer/BookingPages';
import { CartPage, ItemPage, ItemsPage } from './customer/ItemsPages';
import { OrderCheckoutPage, OrderConfirmedPage, OrderPage } from './customer/OrderPages';
import { ReturnPage } from './customer/ReturnPage';
import { MinePage, ProfilePage, SearchPage } from './customer/AccountPages';
import { Loading, useShopTitle } from './components/ui';

// Owner admin and dev tools are separate chunks: customers never download them.
const OwnerApp = lazy(() => import('./admin/OwnerApp').then((m) => ({ default: m.OwnerApp })));
const DevPage = lazy(() => import('./dev/DevPage').then((m) => ({ default: m.DevPage })));
const DevBankPage = lazy(() => import('./dev/DevPage').then((m) => ({ default: m.DevBankPage })));

// /dev pages: always while developing; in a built app (browser tests) only when it was built with VITE_DEV_TOOLS=true.
const DEV_TOOLS = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === 'true';

export function App() {
  useShopTitle();
  return (
    <Suspense fallback={<Loading />}>
    <Routes>
      {/* customer screens C-01 … C-20 */}
      <Route element={<WithTabs />}>
        <Route path="/" element={<CostumesPage />} />
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/mine" element={<MinePage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>
      <Route path="/costumes/:id" element={<CostumePage />} />
      <Route path="/basket" element={<BasketPage />} />
      <Route path="/checkout" element={<CheckoutPage />} />
      <Route path="/pay/:id" element={<PaymentPage />} />
      <Route path="/b/:token" element={<BookingPage />} />
      <Route path="/b/:token/time" element={<TimePage />} />
      <Route path="/b/:token/confirmed" element={<BookingConfirmedPage />} />
      <Route path="/items/:id" element={<ItemPage />} />
      <Route path="/cart" element={<CartPage />} />
      <Route path="/order" element={<OrderCheckoutPage />} />
      <Route path="/o/:token" element={<OrderPage />} />
      <Route path="/o/:token/confirmed" element={<OrderConfirmedPage />} />
      <Route path="/o/:token/return" element={<ReturnPage />} />
      <Route path="/search" element={<SearchPage />} />

      {/* owner admin O-01 … O-16 */}
      <Route path="/admin/*" element={<OwnerApp />} />

      {DEV_TOOLS && <Route path="/dev" element={<DevPage />} />}
      {DEV_TOOLS && <Route path="/dev/bank/:invoiceId" element={<DevBankPage />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}
