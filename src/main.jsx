import React from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Order from './pages/Order.jsx';
import Kitchen from './pages/Kitchen.jsx';
import Admin from './pages/Admin.jsx';
import { SetPassword, Setup } from './pages/Account.jsx';
import { Apply, ApplyStatus } from './pages/Apply.jsx';
import Platform from './pages/Platform.jsx';
import MenuPage from './pages/admin/MenuPage.jsx';
import CategoriesPage from './pages/admin/CategoriesPage.jsx';
import StockPage from './pages/admin/StockPage.jsx';
import TablesPage from './pages/admin/TablesPage.jsx';
import QrPage from './pages/admin/QrPage.jsx';
import SalesPage from './pages/admin/SalesPage.jsx';
import BillsPage from './pages/admin/BillsPage.jsx';
import StaffPage from './pages/admin/StaffPage.jsx';
import SettingsPage from './pages/admin/SettingsPage.jsx';
import { DialogHost } from './components/Dialog.jsx';
import { ToastHost } from './components/Toast.jsx';
import '@fontsource-variable/noto-sans-thai';
import './styles.css';

const router = createBrowserRouter([
  { path: '/t/:token', element: <Order /> },
  { path: '/s/:slug/kitchen', element: <Kitchen /> },
  { path: '/platform', element: <Platform /> },
  { path: '/platform/applications', element: <Platform page="applications" /> },
  { path: '/apply', element: <Apply /> },
  { path: '/apply/status', element: <ApplyStatus /> },
  { path: '/setup', element: <Setup /> },
  { path: '/set-password', element: <SetPassword /> },
  {
    path: '/s/:slug/admin',
    element: <Admin />,
    children: [
      { path: 'menu', element: <MenuPage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'stock', element: <StockPage /> },
      { path: 'tables', element: <TablesPage /> },
      { path: 'tables/qr', element: <QrPage /> },
      { path: 'sales', element: <SalesPage /> },
      { path: 'sales/bills', element: <BillsPage /> },
      { path: 'staff', element: <StaffPage /> },
      { path: 'settings', element: <SettingsPage /> },
      // Admin.jsx goes on to the first page this person may see.
      { index: true, element: null },
      { path: '*', element: null },
    ],
  },
  // These go on to the shop of who is signed in (ShopGate.jsx).
  { path: '/kitchen', element: <Kitchen /> },
  { path: '/admin/*', element: <Admin /> },
  { path: '*', element: <Home /> },
]);

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RouterProvider router={router} />
    <DialogHost />
    <ToastHost />
  </React.StrictMode>,
);
