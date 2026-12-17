// =========================================================
// لوحة إدارة PrimeView — نقطة البداية.
// العناوين بعد # (مثل admin/#/primecash/clients) لأن GitHub Pages لا يعرف مسارات التطبيق الداخلية.
// =========================================================
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, Navigate, RouterProvider } from 'react-router';
import { BusinessProvider } from './lib/business';
import { ContentProvider } from './lib/content';
import Clients from './pages/Clients';
import { CashAddons, CashPlans, CashSettings } from './pages/CashSettings';
import { Builder, Contact, HomeSection, Plans, Services, Texts, Work } from './pages/Company';
import Gate from './pages/Gate';
import Orders from './pages/Orders';
import Trials from './pages/Trials';
import Projects from './pages/Projects';
import Support from './pages/Support';
import Errors from './pages/Errors';
import { CashOverview, CompanyOverview } from './pages/Overview';
import { DialogProvider } from './ui/dialog';
import { RouteError } from './ui/RouteError';
import Shell from './ui/Shell';
import { ToastProvider } from './ui/toast';
import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';
import './styles/admin.css';

const router = createHashRouter([{
  path: '/',
  element: <Gate>{(signOut) => <ContentProvider><BusinessProvider><Shell onSignOut={signOut} /></BusinessProvider></ContentProvider>}</Gate>,
  errorElement: <RouteError />,
  children: [{ errorElement: <RouteError />, children: [
    { index: true, element: <CompanyOverview /> },
    { path: 'company/orders', element: <Orders key="company" area="company" /> },
    { path: 'company/home', element: <HomeSection /> },
    { path: 'company/services', element: <Services /> },
    { path: 'company/work', element: <Work /> },
    { path: 'company/plans', element: <Plans /> },
    { path: 'company/builder', element: <Builder /> },
    { path: 'company/texts', element: <Texts /> },
    { path: 'company/contact', element: <Contact /> },
    { path: 'company/projects', element: <Projects /> },
    { path: 'primecash', element: <CashOverview /> },
    { path: 'primecash/clients', element: <Clients /> },
    { path: 'primecash/trials', element: <Trials /> },
    { path: 'primecash/support', element: <Support /> },
    { path: 'primecash/errors', element: <Errors /> },
    { path: 'primecash/orders', element: <Orders key="primecash" area="primecash" /> },
    { path: 'primecash/plans', element: <CashPlans /> },
    { path: 'primecash/addons', element: <CashAddons /> },
    { path: 'primecash/settings', element: <CashSettings /> },
    { path: '*', element: <Navigate to="/" replace /> },
  ] }],
}]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider><DialogProvider><RouterProvider router={router} /></DialogProvider></ToastProvider>
  </StrictMode>,
);
