/**
 * Routes (ARCHITECTURE §4.2). Pages are code-split with lazy routes. Public pages use the slim
 * public layout; everything under /app requires a session and uses the sidebar layout.
 */
import { createBrowserRouter, type RouteObject } from 'react-router';
import { PublicOnly, RequireAuth } from '@/components/auth/RequireAuth';
import { AppLayout, PublicLayout } from '@/components/layout/AppShell';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from '@/pages/AuthPages';
import { RouteError } from '@/components/layout/RouteError';
import { NotFoundPage } from '@/pages/NotFoundPage';

const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) => ({
  lazy: async () => ({ Component: (await load())[name] }),
});
const tracker = () => import('@/pages/tracker/TrackerTabs');
const settings = () => import('@/pages/SettingsPage');
const workspace = () => import('@/pages/WorkspacePages');

export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    // A failing page renders RouteError inside the layout; a failing layout falls back to bare.
    errorElement: <RouteError bare />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { path: '/', ...page(() => import('@/pages/LandingPage'), 'LandingPage') },
          {
            path: '/status',
            ...page(() => import('@/pages/SystemStatusPage'), 'SystemStatusPage'),
          },
          // Invitation links work signed in or out (signed-out users log in and come back).
          { path: '/invite/:token', ...page(() => import('@/pages/SharingPages'), 'InvitePage') },
          {
            path: '/login',
            element: (
              <PublicOnly>
                <LoginPage />
              </PublicOnly>
            ),
          },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
          { path: '/reset-password', element: <ResetPasswordPage /> },
          {
            path: '/register',
            element: (
              <PublicOnly>
                <RegisterPage />
              </PublicOnly>
            ),
          },
        ],
      },
    ],
  },
  {
    path: '/app',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    errorElement: <RouteError bare />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, ...page(() => import('@/pages/OverviewPage'), 'OverviewPage') },
          {
            path: 'trackers',
            ...page(() => import('@/pages/TrackersListPage'), 'TrackersListPage'),
          },
          { path: 'new', ...page(() => import('@/pages/NewTrackerPage'), 'NewTrackerPage') },
          { path: 'new/:id', ...page(() => import('@/pages/DraftEditorPage'), 'DraftEditorPage') },
          {
            path: 'trackers/:id',
            ...page(() => import('@/pages/tracker/TrackerLayout'), 'TrackerLayout'),
            children: [
              { index: true, ...page(tracker, 'OverviewTab') },
              { path: 'tasks', ...page(tracker, 'TasksTab') },
              { path: 'tasks/:taskId', ...page(tracker, 'TasksTab') },
              { path: 'milestones', ...page(tracker, 'MilestonesTab') },
              { path: 'habits', ...page(tracker, 'HabitsTab') },
              { path: 'calendar', ...page(tracker, 'CalendarTab') },
              { path: 'notes', ...page(tracker, 'NotesTab') },
              { path: 'activity', ...page(tracker, 'ActivityTab') },
              { path: 'assistant', ...page(tracker, 'AssistantTab') },
              { path: 'analytics', ...page(tracker, 'AnalyticsTab') },
              { path: 'members', ...page(tracker, 'MembersTab') },
              { path: 'settings', ...page(tracker, 'SettingsTab') },
            ],
          },
          { path: 'calendar', ...page(workspace, 'CalendarPage') },
          { path: 'notes', ...page(workspace, 'NotesPage') },
          { path: 'activity', ...page(workspace, 'ActivityPage') },
          { path: 'analytics', ...page(workspace, 'AnalyticsPage') },
          { path: 'shared', ...page(() => import('@/pages/SharingPages'), 'SharedPage') },
          {
            path: 'settings',
            ...page(settings, 'SettingsLayout'),
            children: [
              { index: true, ...page(settings, 'SettingsIndex') },
              { path: 'profile', ...page(settings, 'ProfileSettings') },
              { path: 'preferences', ...page(settings, 'PreferenceSettings') },
              { path: 'security', ...page(settings, 'SecuritySettings') },
              { path: 'ai', ...page(settings, 'AiSettings') },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
  { element: <PublicLayout />, children: [{ path: '*', element: <NotFoundPage /> }] },
];

export const router = createBrowserRouter(routes);
