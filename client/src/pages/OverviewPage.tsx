/** Overview (Phase 6): welcome, quick start with AI, summary, today, drafts and recent trackers. */
import { ArrowRight, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DraftsList } from '@/components/ai/DraftsList';
import { TodayPanel } from '@/components/today/TodayPanel';
import { TrackerCard } from '@/components/trackers/TrackerCard';
import { Button } from '@/components/ui/button';
import { FormError, Textarea } from '@/components/ui/field';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { useMyInvitations } from '@/hooks/useSharing';
import { useToday, useTrackers } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';

function greeting(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

/** A nudge when someone invited this user by username. */
function PendingInvitations() {
  const inbox = useMyInvitations();
  const n = inbox.data?.length ?? 0;
  if (!n) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
    >
      <Users className="size-4 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">
        You have {n} invitation{n === 1 ? '' : 's'} to a shared tracker.
      </span>
      <Button asChild size="sm" variant="outline">
        <Link to="/app/shared">View</Link>
      </Button>
    </div>
  );
}

export function OverviewPage() {
  const me = useMe();
  const trackers = useTrackers();
  const today = useToday();
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState('');
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: me.data?.timezone ?? 'UTC',
    }).format(new Date()),
  );

  const list = trackers.data ?? [];
  const active = list.filter((t) => t.status === 'active');
  const overdue = today.data?.tasks.filter((t) => t.overdue).length ?? 0;
  const dueToday = (today.data?.tasks.length ?? 0) - overdue;
  const habitsDone = today.data?.habits.filter((h) => h.status === 'done').length ?? 0;
  const habitsDue = today.data?.habits.length ?? 0;
  const recent = active.slice(0, 4);

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${greeting(hour)}, ${me.data?.name.split(' ')[0] ?? ''}`}
        description="Here's where your goals stand today."
      />

      <Card className="space-y-3 bg-gradient-to-br from-primary/10 via-card to-card p-4 sm:p-5">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            navigate('/app/new', { state: { prompt: prompt.trim() } });
          }}
        >
          <label htmlFor="quick-prompt" className="flex items-center gap-2 font-medium">
            <Sparkles className="size-4 text-primary" /> What do you want to achieve next?
          </label>
          <Textarea
            id="quick-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Run a half marathon in 12 weeks, training four days a week"
            className="min-h-16 bg-background"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={prompt.trim().length < 3}>
              Plan it with AI <ArrowRight />
            </Button>
            <Button asChild variant="ghost">
              <Link to="/app/trackers?create=manual">Create manually</Link>
            </Button>
          </div>
        </form>
      </Card>

      <PendingInvitations />

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {trackers.isPending || today.isPending ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)
        ) : (
          <>
            <Stat label="Active trackers" value={active.length} hint={`${list.length} in total`} />
            <Stat label="Due today" value={dueToday} />
            <Stat
              label="Overdue"
              value={overdue}
              hint={overdue ? 'Catch up when you can' : 'All caught up'}
            />
            <Stat label="Habits done today" value={`${habitsDone}/${habitsDue}`} />
          </>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <TodayPanel />
        <DraftsList hideWhenEmpty />
      </div>

      <section aria-labelledby="recent-heading" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="recent-heading" className="font-medium">
            Your trackers
          </h2>
          {list.length > 0 && (
            <Link to="/app/trackers" className="text-sm text-primary hover:underline">
              View all
            </Link>
          )}
        </div>
        {trackers.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        ) : trackers.isError ? (
          <FormError message={errorMessage(trackers.error)} />
        ) : recent.length === 0 ? (
          <EmptyState
            icon={<Sparkles />}
            title="Your next goal starts here"
            action={
              <Button asChild>
                <Link to="/app/new">Create your first tracker</Link>
              </Button>
            }
          >
            Describe a goal and get a plan with milestones, tasks and habits, or build one by hand.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {recent.map((t) => (
              <li key={t.id}>
                <TrackerCard tracker={t} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
