import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { brand } from '@/config/brand';
import { useLogout, useMe } from '@/hooks/useAuth';

/** Minimal shell. The full sidebar layout arrives in Phase 6. */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
          <Link
            to={me.data ? '/app' : '/'}
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <img src={brand.logoSrc} alt="" className="size-6" />
            {brand.name}
          </Link>
          {me.data && (
            <div className="ml-auto flex items-center gap-3 text-sm">
              <span className="hidden text-muted-foreground sm:inline">{me.data.username}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={logout.isPending}
                onClick={() =>
                  logout.mutate(undefined, {
                    onSettled: () => navigate('/login', { replace: true }),
                  })
                }
              >
                <LogOut /> Log out
              </Button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
