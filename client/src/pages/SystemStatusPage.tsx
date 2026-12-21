import { CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { brand } from '@/config/brand';
import { useHealth, useReadiness } from '@/hooks/useSystemStatus';
import { ApiError } from '@/services/api/client';

/**
 * Phase 1 home page: shows live connectivity to the API and database. Replaced by the landing page
 * and dashboard in later phases; every value here is real, nothing is mocked.
 */
export function SystemStatusPage() {
  const health = useHealth();
  const ready = useReadiness();
  const refreshing = health.isFetching || ready.isFetching;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{brand.name}</h1>
        <p className="text-muted-foreground">
          Foundation build. The app features arrive in the next phases; this page checks that the
          client, API and database are connected.
        </p>
      </div>

      <section aria-labelledby="status-heading" className="rounded-md border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="status-heading" className="font-medium">
            System status
          </h2>
          <Button
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => {
              void health.refetch();
              void ready.refetch();
            }}
          >
            <RefreshCw className={refreshing ? 'animate-spin' : undefined} />
            Recheck
          </Button>
        </div>
        <ul className="divide-y">
          <StatusRow
            label="API"
            pending={health.isPending}
            error={health.error}
            detail={health.data && `v${health.data.version} · up ${health.data.uptimeSeconds}s`}
          />
          <StatusRow
            label="Database"
            pending={ready.isPending}
            error={ready.error}
            detail={
              ready.data &&
              `${ready.data.db.replicaSet ? 'Replica set' : 'Standalone'} · ${ready.data.db.latencyMs} ms`
            }
          />
          <StatusRow
            label="AI provider"
            pending={ready.isPending}
            error={ready.error}
            detail={
              ready.data &&
              `${ready.data.ai.provider === 'fake' ? 'Fake (offline fixtures)' : 'Gemini'} · ${
                ready.data.ai.configured ? 'configured' : 'not configured'
              }`
            }
          />
        </ul>
      </section>
    </div>
  );
}

function StatusRow({
  label,
  pending,
  error,
  detail,
}: {
  label: string;
  pending: boolean;
  error: Error | null;
  detail: ReactNode;
}) {
  let icon: ReactNode;
  let text: ReactNode;
  if (pending) {
    icon = <LoaderCircle className="size-4 animate-spin text-muted-foreground" />;
    text = <span className="text-muted-foreground">Checking…</span>;
  } else if (error) {
    icon = <CircleAlert className="size-4 text-destructive" />;
    text = (
      <span className="text-destructive">
        {error instanceof ApiError ? error.message : 'Unavailable'}
      </span>
    );
  } else {
    icon = <CheckCircle2 className="size-4 text-success" />;
    text = <span className="text-muted-foreground">{detail}</span>;
  }
  return (
    <li
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm"
      data-testid={`status-${label}`}
    >
      {icon}
      <span className="w-28 font-medium">{label}</span>
      {text}
    </li>
  );
}
