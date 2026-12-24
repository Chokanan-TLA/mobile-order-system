import React from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Order from './pages/Order.jsx';
import Kitchen from './pages/Kitchen.jsx';
import Admin from './pages/Admin.jsx';
import MenuPage from './pages/admin/MenuPage.jsx';
import CategoriesPage from './pages/admin/CategoriesPage.jsx';
import TablesPage from './pages/admin/TablesPage.jsx';
import QrPage from './pages/admin/QrPage.jsx';
import SalesPage from './pages/admin/SalesPage.jsx';
import BillsPage from './pages/admin/BillsPage.jsx';
import SettingsPage from './pages/admin/SettingsPage.jsx';
import { DialogHost } from './components/Dialog.jsx';
import { ToastHost } from './components/Toast.jsx';
import '@fontsource-variable/noto-sans-thai';
import './styles.css';

const router = createBrowserRouter([
  { path: '/t/:token', element: <Order /> },
  { path: '/kitchen', element: <Kitchen /> },
  {
    path: '/admin',
    element: <Admin />,
    children: [
      { path: 'menu', element: <MenuPage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'tables', element: <TablesPage /> },
      { path: 'tables/qr', element: <QrPage /> },
      { path: 'sales', element: <SalesPage /> },
      { path: 'sales/bills', element: <BillsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      ...[{ index: true }, { path: '*' }].map((route) => ({ ...route, element: <Navigate to="/admin/menu" replace /> })),
    ],
  },
  { path: '*', element: <Home /> },
]);

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RouterProvider router={router} />
    <DialogHost />
    <ToastHost />
  </React.StrictMode>,
);
