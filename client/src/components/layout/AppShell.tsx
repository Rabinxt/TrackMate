import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { brand } from '@/config/brand';

/** Minimal Phase 1 shell. The full sidebar layout arrives in Phase 6. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <img src={brand.logoSrc} alt="" className="size-6" />
            {brand.name}
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">{children}</main>
    </div>
  );
}
