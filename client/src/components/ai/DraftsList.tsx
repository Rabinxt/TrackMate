/** In-progress AI plans (Phase 6): generating, ready to review, needing answers, or stopped. */
import type { ProposalSummary } from '@trackmate/shared';
import { FileClock, LoaderCircle } from 'lucide-react';
import { Link } from 'react-router';
import { FormError } from '@/components/ui/field';
import { Badge, Card, LoadingRows } from '@/components/ui/primitives';
import { useOpenProposals } from '@/hooks/useGeneration';
import { errorMessage } from '@/lib/errors';

function describe(p: ProposalSummary): {
  label: string;
  variant: 'primary' | 'success' | 'warning' | 'destructive';
} {
  if (p.generation.state === 'running') return { label: 'Building…', variant: 'primary' };
  if (p.generation.state === 'failed') return { label: 'Stopped', variant: 'destructive' };
  if (p.status === 'clarifying') return { label: 'Needs your answers', variant: 'warning' };
  if (p.status === 'ready') return { label: 'Ready to review', variant: 'success' };
  return { label: 'In progress', variant: 'warning' };
}

export function DraftsList({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean }) {
  const drafts = useOpenProposals();
  if (drafts.isPending)
    return hideWhenEmpty ? null : <LoadingRows label="Loading drafts" rows={2} />;
  if (drafts.isError) return <FormError message={errorMessage(drafts.error)} />;
  if (drafts.data.length === 0) {
    return hideWhenEmpty ? null : (
      <p className="text-sm text-muted-foreground">No plans in progress.</p>
    );
  }
  return (
    <section aria-label="Drafts" className="space-y-2">
      <h2 className="flex items-center gap-2 font-medium">
        <FileClock className="size-4" /> Drafts
      </h2>
      <Card>
        <ul className="divide-y">
          {drafts.data.map((p) => {
            const d = describe(p);
            const to = p.status === 'clarifying' ? `/app/new?proposal=${p.id}` : `/app/new/${p.id}`;
            return (
              <li key={p.id}>
                <Link
                  to={to}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-muted/50"
                >
                  <span className="line-clamp-2 basis-full font-medium">{p.title ?? p.prompt}</span>
                  <Badge variant={d.variant}>
                    {p.generation.state === 'running' && (
                      <LoaderCircle className="size-3 animate-spin" />
                    )}
                    {d.label}
                  </Badge>
                  {p.expiresAt && (
                    <span className="text-xs text-muted-foreground">
                      Kept until{' '}
                      {new Date(p.expiresAt).toLocaleDateString('en-AU', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
