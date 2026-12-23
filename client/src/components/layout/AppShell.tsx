/**
 * Layouts (Phase 6). `PublicLayout`: landing, auth and status pages. `AppLayout`: the signed-in app
 * with a collapsible sidebar (icons only when collapsed, remembered per browser) that becomes a
 * slide-in sheet on small screens. Sidebar items appear only for features that exist ("no dead
 * links"): friends arrive in a later phase.
 */
import type { Theme } from '@trackmate/shared';
import {
  Activity,
  CalendarDays,
  ChartColumn,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { setTheme, useTheme } from '@/app/theme';
import { LineBullet } from '@/components/line/LineDiagram';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Segmented } from '@/components/ui/primitives';
import { brand } from '@/config/brand';
import { useLogout, useMe, useUpdateMe } from '@/hooks/useAuth';
import { useTrackers } from '@/hooks/useTrackers';
import { PageTransition, sectionKey } from './PageTransition';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/trackers', label: 'Trackers', icon: ListChecks },
  { to: '/app/shared', label: 'Shared with me', icon: Users },
  { to: '/app/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/app/notes', label: 'Notes', icon: NotebookPen },
  { to: '/app/analytics', label: 'Analytics', icon: ChartColumn },
  { to: '/app/activity', label: 'Activity', icon: Activity },
];

/** The mark: two stations joined by a line (theme-aware colours). */
function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2 font-display text-lg font-extrabold">
      <svg viewBox="0 0 26 26" className="size-7 shrink-0" aria-hidden>
        <path
          d="M3 20h8a4 4 0 0 0 4-4V9a4 4 0 0 1 4-4h4"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="3.5" cy="20" r="3" fill="var(--foreground)" />
        <circle cx="22.5" cy="5" r="3" fill="var(--foreground)" />
      </svg>
      {!compact && <span className="truncate">{brand.name}</span>}
    </span>
  );
}

/** The user's active lines, as a legend that doubles as navigation. */
function YourLines({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const trackers = useTrackers();
  const active = (trackers.data ?? []).filter((t) => t.status === 'active').slice(0, 6);
  if (!active.length) return null;
  return (
    <div className="space-y-2">
      <h2 className="px-3 text-sm font-bold text-muted-foreground">Your lines</h2>
      <ul className="space-y-1">
        {active.map((t) => (
          <li key={t.id}>
            <NavLink
              to={`/app/trackers/${t.id}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted',
                  isActive && 'bg-card font-bold shadow-[inset_4px_0_0_var(--foreground)]',
                )
              }
            >
              <LineBullet trackerId={t.id} title={t.title} size="sm" />
              <span className="min-w-0 truncate">{t.title}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Light / dark / system. Saved to the account when signed in, else only in this browser. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const me = useMe();
  const update = useUpdateMe();
  const choose = (t: Theme) => {
    setTheme(t);
    if (me.data) update.mutate({ preferences: { theme: t } });
  };
  return (
    <div className={className}>
      <Segmented<Theme>
        label="Theme"
        value={theme}
        onChange={choose}
        options={[
          { value: 'light', label: 'Light theme', icon: <Sun /> },
          { value: 'dark', label: 'Dark theme', icon: <Moon /> },
          { value: 'system', label: 'System theme', icon: <Monitor /> },
        ]}
      />
    </div>
  );
}

export function PublicLayout() {
  const me = useMe();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b-2 bg-background">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link to="/" aria-label={`${brand.name} home`}>
            <Logo />
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle className="hidden sm:block" />
            {me.data ? (
              <Button asChild size="sm">
                <Link to="/app">Open app</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/login">Log in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/register">Get started</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t py-6 text-center text-sm text-muted-foreground">
        {brand.name} · {brand.tagline} ·{' '}
        <Link to="/status" className="underline-offset-4 hover:underline">
          System status
        </Link>
      </footer>
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const item = (active: boolean) =>
    cn(
      'flex h-10 items-center gap-3 rounded-md px-3 font-display text-sm font-bold transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
      active
        ? 'bg-card text-foreground shadow-[inset_4px_0_0_var(--foreground)]'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      collapsed && 'justify-center px-0',
    );
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <Button
        asChild
        variant="signal"
        className={cn('w-full', collapsed && 'px-0')}
        title={collapsed ? 'New tracker' : undefined}
      >
        <Link to="/app/new" onClick={onNavigate} aria-label="New tracker">
          <Plus />
          {!collapsed && 'New tracker'}
        </Link>
      </Button>
      <nav aria-label="Main" className="flex-1">
        <ul className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end ?? false}
                onClick={onNavigate}
                title={collapsed ? label : undefined}
                aria-label={collapsed ? label : undefined}
                className={({ isActive }) => item(isActive)}
              >
                <Icon />
                {!collapsed && label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {!collapsed && <YourLines onNavigate={onNavigate} />}
      <div className="space-y-1 border-t pt-3">
        {!collapsed && <ThemeToggle className="px-1 pb-2" />}
        <NavLink
          to="/app/settings"
          onClick={onNavigate}
          title={collapsed ? 'Settings' : undefined}
          aria-label={collapsed ? 'Settings' : undefined}
          className={({ isActive }) => item(isActive)}
        >
          <Settings />
          {!collapsed && 'Settings'}
        </NavLink>
        <button
          type="button"
          className={cn(item(false), 'w-full')}
          disabled={logout.isPending}
          title={collapsed ? 'Log out' : undefined}
          aria-label={collapsed ? 'Log out' : undefined}
          onClick={() =>
            logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })
          }
        >
          <LogOut />
          {!collapsed && 'Log out'}
        </button>
        {!collapsed && me.data && (
          <p className="truncate px-3 pt-2 text-xs text-muted-foreground" title={me.data.email}>
            Signed in as {me.data.username}
          </p>
        )}
      </div>
    </div>
  );
}

const COLLAPSE_KEY = 'tm-sidebar-collapsed';
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function AppLayout({ children }: { children?: ReactNode }) {
  const me = useMe();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // The page the mobile menu was opened on: navigating anywhere (links, Back) closes it.
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null);
  const location = useLocation();
  const mobileOpen = menuOpenOn === location.pathname;
  const setMobileOpen = (open: boolean) => setMenuOpenOn(open ? location.pathname : null);
  const serverTheme = me.data?.preferences.theme;

  // The account's theme wins once known (e.g. chosen on another device).
  useEffect(() => {
    if (serverTheme) setTheme(serverTheme);
  }, [serverTheme]);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* not remembered; still toggles */
      }
      return !c;
    });
  };

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-background lg:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div
          className={cn('flex h-14 items-center border-b px-4', collapsed && 'justify-center px-0')}
        >
          <Link to="/app" aria-label={`${brand.name} overview`}>
            <Logo compact={collapsed} />
          </Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SidebarNav collapsed={collapsed} />
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className="flex h-10 items-center justify-center border-t text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-4"
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b-2 bg-background px-4 lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
          >
            <Menu />
          </Button>
          <Link to="/app">
            <Logo />
          </Link>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 lg:py-8">
          <PageTransition k={sectionKey(location.pathname)}>
            {children ?? <Outlet />}
          </PageTransition>
        </main>
      </div>

      <Modal
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title={brand.name}
        side="left"
        className="p-0"
      >
        <div className="-m-4">
          <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </div>
      </Modal>
    </div>
  );
}
