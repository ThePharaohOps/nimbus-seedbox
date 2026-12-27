import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { LogoMark } from './components/Logo.tsx';
import { ConfirmProvider } from './components/ui/confirm.tsx';
import { Spinner } from './components/ui/feedback.tsx';
import { ToastProvider } from './components/ui/toast.tsx';
import { ApiError, onApiError } from './lib/api.ts';
import { I18nProvider } from './lib/i18n.tsx';
import { queryKeys, useMe } from './lib/queries.ts';
import { ThemeProvider } from './lib/theme.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ForcePasswordChange } from './pages/ForcePasswordChange.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { TorrentsPage } from './pages/TorrentsPage.tsx';

// Pages secondaires chargées à la demande.
const FilesPage = lazy(() => import('./pages/FilesPage.tsx').then((m) => ({ default: m.FilesPage })));
const CleanupPage = lazy(() => import('./pages/CleanupPage.tsx').then((m) => ({ default: m.CleanupPage })));
const RssPage = lazy(() => import('./pages/RssPage.tsx').then((m) => ({ default: m.RssPage })));
const SharesPage = lazy(() => import('./pages/SharesPage.tsx').then((m) => ({ default: m.SharesPage })));
const PublicSharePage = lazy(() => import('./pages/PublicSharePage.tsx').then((m) => ({ default: m.PublicSharePage })));
const InvitePage = lazy(() => import('./pages/InvitePage.tsx').then((m) => ({ default: m.InvitePage })));
const SettingsLayout = lazy(() =>
  import('./pages/settings/SettingsLayout.tsx').then((m) => ({ default: m.SettingsLayout })),
);
const AccountPage = lazy(() => import('./pages/settings/AccountPage.tsx').then((m) => ({ default: m.AccountPage })));
const SecurityPage = lazy(() => import('./pages/settings/SecurityPage.tsx').then((m) => ({ default: m.SecurityPage })));
const UsersPage = lazy(() => import('./pages/settings/UsersPage.tsx').then((m) => ({ default: m.UsersPage })));
const ServerPage = lazy(() => import('./pages/settings/ServerPage.tsx').then((m) => ({ default: m.ServerPage })));
const NotificationsPage = lazy(() =>
  import('./pages/settings/NotificationsPage.tsx').then((m) => ({ default: m.NotificationsPage })),
);
const AuditPage = lazy(() => import('./pages/settings/AuditPage.tsx').then((m) => ({ default: m.AuditPage })));
const SeedingPage = lazy(() => import('./pages/settings/SeedingPage.tsx').then((m) => ({ default: m.SeedingPage })));
const CloudPage = lazy(() => import('./pages/settings/CloudPage.tsx').then((m) => ({ default: m.CloudPage })));
const ApplicationsPage = lazy(() =>
  import('./pages/settings/ApplicationsPage.tsx').then((m) => ({ default: m.ApplicationsPage })),
);
const BackupsPage = lazy(() => import('./pages/settings/BackupsPage.tsx').then((m) => ({ default: m.BackupsPage })));
const UpdatesPage = lazy(() => import('./pages/settings/UpdatesPage.tsx').then((m) => ({ default: m.UpdatesPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => !(error instanceof ApiError && error.status > 0 && error.status < 500) && count < 2,
    },
  },
});

export function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5">
      <LogoMark className="size-12 animate-pulse" />
      <Spinner />
    </div>
  );
}

function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner />
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { data, isLoading } = useMe();
  const location = useLocation();
  if (isLoading) return <Splash />;
  if (!data) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (data.user.mustChangePassword) return <ForcePasswordChange user={data.user} />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { data } = useMe();
  if (data?.user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

const lazyPage = (node: ReactNode) => <Suspense fallback={<PageFallback />}>{node}</Suspense>;

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/s/:token',
    element: (
      <Suspense fallback={<Splash />}>
        <PublicSharePage />
      </Suspense>
    ),
  },
  {
    path: '/invite/:token',
    element: (
      <Suspense fallback={<Splash />}>
        <InvitePage />
      </Suspense>
    ),
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'torrents', element: <TorrentsPage /> },
      { path: 'files', element: lazyPage(<FilesPage />) },
      { path: 'files/cleanup', element: lazyPage(<CleanupPage />) },
      { path: 'rss', element: lazyPage(<RssPage />) },
      { path: 'shares', element: lazyPage(<SharesPage />) },
      {
        path: 'settings',
        element: lazyPage(<SettingsLayout />),
        children: [
          { index: true, element: <Navigate to="account" replace /> },
          { path: 'account', element: lazyPage(<AccountPage />) },
          { path: 'security', element: lazyPage(<SecurityPage />) },
          { path: 'seeding', element: lazyPage(<SeedingPage />) },
          { path: 'cloud', element: lazyPage(<CloudPage />) },
          { path: 'notifications', element: lazyPage(<NotificationsPage />) },
          { path: 'applications', element: lazyPage(<ApplicationsPage />) },
          { path: 'users', element: <RequireAdmin>{lazyPage(<UsersPage />)}</RequireAdmin> },
          { path: 'server', element: <RequireAdmin>{lazyPage(<ServerPage />)}</RequireAdmin> },
          { path: 'audit', element: <RequireAdmin>{lazyPage(<AuditPage />)}</RequireAdmin> },
          { path: 'backups', element: <RequireAdmin>{lazyPage(<BackupsPage />)}</RequireAdmin> },
          { path: 'updates', element: <RequireAdmin>{lazyPage(<UpdatesPage />)}</RequireAdmin> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

/** Réagit globalement aux erreurs d'authentification renvoyées par l'API. */
function ApiErrorBridge() {
  const client = useQueryClient();
  useEffect(
    () =>
      onApiError((error, url) => {
        if (error.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/public/')) {
          client.setQueryData(queryKeys.me, null);
        } else if (error.code === 'PASSWORD_CHANGE_REQUIRED') {
          void client.invalidateQueries({ queryKey: queryKeys.me });
        }
      }),
    [client],
  );
  return null;
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <ToastProvider>
            <ConfirmProvider>
              <ApiErrorBridge />
              <RouterProvider router={router} />
            </ConfirmProvider>
          </ToastProvider>
        </I18nProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
