import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useMe } from '@/hooks/useAuth';

export function FullPageSpinner() {
  return (
    <div className="flex justify-center py-24" aria-label="Loading">
      <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

/** Protected routes: unauthenticated users go to /login (and come back afterwards). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPageSpinner />;
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Login/register: signed-in users go straight to the app. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <FullPageSpinner />;
  if (me.data) return <Navigate to="/app" replace />;
  return <>{children}</>;
}
