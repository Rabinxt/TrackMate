import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { PublicOnly, RequireAuth } from '@/components/auth/RequireAuth';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage, RegisterPage } from '@/pages/AuthPages';
import { DraftEditorPage } from '@/pages/DraftEditorPage';
import { NewTrackerPage } from '@/pages/NewTrackerPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { SystemStatusPage } from '@/pages/SystemStatusPage';
import { TrackerPage } from '@/pages/TrackerPage';
import { TrackersPage } from '@/pages/TrackersPage';

export const routes = [
  {
    element: (
      <AppShell>
        <Outlet />
      </AppShell>
    ),
    children: [
      // The landing page arrives in Phase 6; until then "/" goes to the app (or login).
      { path: '/', element: <Navigate to="/app" replace /> },
      { path: '/status', element: <SystemStatusPage /> },
      {
        path: '/login',
        element: (
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        ),
      },
      {
        path: '/register',
        element: (
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        ),
      },
      {
        path: '/app',
        element: (
          <RequireAuth>
            <TrackersPage />
          </RequireAuth>
        ),
      },
      {
        path: '/app/new',
        element: (
          <RequireAuth>
            <NewTrackerPage />
          </RequireAuth>
        ),
      },
      {
        path: '/app/new/:id',
        element: (
          <RequireAuth>
            <DraftEditorPage />
          </RequireAuth>
        ),
      },
      {
        path: '/app/trackers/:id',
        element: (
          <RequireAuth>
            <TrackerPage />
          </RequireAuth>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
