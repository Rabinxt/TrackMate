/**
 * Overview (Phase 6; Line redesign, Phase 11): greeting, invitations, today's departures board,
 * counts, drafts, where each line stands, and a quick way to plan a new goal.
 */
import type { Tracker } from '@trackmate/shared';
import { Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DraftsList } from '@/components/ai/DraftsList';
import { LineBullet, LineDiagram } from '@/components/line/LineDiagram';
import { TodayPanel } from '@/components/today/TodayPanel';
import { Button } from '@/components/ui/button';
import { FormError, Textarea } from '@/components/ui/field';
import { CountUp } from '@/components/ui/motion';
import { EmptyState, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { useMyInvitations } from '@/hooks/useSharing';
import { useToday, useTracker, useTrackers } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';
import { formatDay, formatLongDay } from '@/utils/time';

function greeting(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** A count tile: label, then the number (counts up when it first shows or changes). */
function Count({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="border-l-4 border-foreground py-1 pl-4">
      <p className="text-sm font-bold text-muted-foreground">{label}</p>
      <CountUp value={value} className="block font-display text-3xl font-extrabold" />
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A notice when someone invited this user by username. */
function PendingInvitations() {
  const inbox = useMyInvitations();
  const n = inbox.data?.length ?? 0;
  if (!n) return null;
  const first = inbox.data![0]!;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-4 rounded-lg border-2 border-foreground px-4 py-4"
    >
      <Users className="size-5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        {n === 1 ? (
          <>
            <strong>{first.invitedBy.name}</strong> invited you to{' '}
            {first.role === 'editor' ? 'edit' : 'view'} <strong>{first.trackerTitle}</strong>.
          </>
        ) : (
          <>You have {n} invitations to shared trackers.</>
        )}
      </p>
      <Button asChild size="sm" variant="signal">
        <Link to="/app/shared">{n === 1 ? 'Review invitation' : 'Review invitations'}</Link>
      </Button>
    </div>
  );
}

/** One tracker as a line: bullet, name, dates, the diagram and one plain sentence. */
function LineBlock({ tracker: t }: { tracker: Tracker }) {
  // The detail (cached, shared with the tracker page) carries the milestones for the stations.
  const detail = useTracker(t.id);
  const p = t.progress;
  const pace = p.expectedPercent;
  const ahead = pace != null && !p.isEmpty && p.percent >= pace;
  const sentence = p.isEmpty
    ? t.progressConfig.model === 'habit'
      ? 'No check-ins yet.'
      : 'Nothing planned yet.'
    : p.percent === 0
      ? pace
        ? `Nothing done yet; today's pace is ${pace}%.`
        : 'Nothing done yet.'
      : `${p.percent}% done${
          pace != null ? `, ${ahead ? 'ahead of' : 'behind'} today's pace (${pace}%)` : ''
        }.`;
  return (
    <article className="space-y-2 border-b py-6 first:pt-0 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <LineBullet trackerId={t.id} title={t.title} />
        <h3 className="text-lg font-bold">
          <Link to={`/app/trackers/${t.id}`} className="hover:underline">
            {t.title}
          </Link>
        </h3>
        <span className="ml-auto text-sm text-muted-foreground">
          {formatDay(t.startDate)}
          {t.targetDate ? ` to ${formatDay(t.targetDate)}` : ', ongoing'}
        </span>
      </div>
      <LineDiagram
        trackerId={t.id}
        start={t.startDate}
        end={t.targetDate}
        percent={p.percent}
        expected={pace}
        milestones={detail.data?.milestones ?? []}
        label={`${t.title}: ${sentence}`}
      />
      <p className="font-bold">{sentence}</p>
    </article>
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
  const lines = active.slice(0, 4);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-3xl font-extrabold sm:text-4xl">
          {greeting(hour)}, {me.data?.name.split(' ')[0] ?? ''}
        </h1>
        <p className="mt-1 text-lg text-muted-foreground">
          {today.data ? formatLongDay(today.data.date) : ' '}
        </p>
      </header>

      <PendingInvitations />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <TodayPanel />
        <div className="space-y-8">
          <section aria-label="Summary" className="grid grid-cols-2 gap-x-4 gap-y-6">
            {trackers.isPending || today.isPending ? (
              Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)
            ) : (
              <>
                <Count
                  label="Active trackers"
                  value={active.length}
                  hint={`${list.length} in total`}
                />
                <Count label="Due today" value={dueToday} />
                <Count
                  label="Overdue"
                  value={overdue}
                  hint={overdue ? 'Catch up when you can' : 'All caught up'}
                />
                <Count label="Habits done" value={habitsDone} hint={`of ${habitsDue} today`} />
              </>
            )}
          </section>
          <DraftsList hideWhenEmpty />
        </div>
      </div>

      <section aria-labelledby="lines-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="lines-heading" className="text-2xl font-extrabold">
            Where your lines are
          </h2>
          {list.length > 0 && (
            <Link to="/app/trackers" className="font-bold text-primary hover:underline">
              All trackers
            </Link>
          )}
        </div>
        {lines.length > 0 && (
          <p className="text-sm text-muted-foreground">
            The solid part is work done. The dashed mark is where steady pace would put you today.
            Filled stations are finished milestones.
          </p>
        )}
        {trackers.isPending ? (
          <div className="space-y-6">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : trackers.isError ? (
          <FormError message={errorMessage(trackers.error)} />
        ) : lines.length === 0 ? (
          <EmptyState
            title={list.length ? 'No active lines' : 'Your first line starts here'}
            action={
              <Button asChild variant="signal">
                <Link to="/app/new">
                  {list.length ? 'Plan a new goal' : 'Create your first tracker'}
                </Link>
              </Button>
            }
          >
            {list.length
              ? 'Every tracker is paused, completed or archived.'
              : 'Describe a goal and get a plan with milestones, tasks and habits, or build one by hand.'}
          </EmptyState>
        ) : (
          <div>
            {lines.map((t) => (
              <LineBlock key={t.id} tracker={t} />
            ))}
          </div>
        )}
      </section>

      <section
        aria-labelledby="plan-heading"
        className="rounded-lg border-2 border-foreground p-4 sm:p-6"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            navigate('/app/new', { state: { prompt: prompt.trim() } });
          }}
        >
          <h2 id="plan-heading" className="flex items-center gap-2 text-xl font-extrabold">
            <Sparkles className="size-5" aria-hidden /> Plan a new line
          </h2>
          <label htmlFor="quick-prompt" className="block text-muted-foreground">
            What do you want to achieve next? Describe it and the AI drafts a plan you can edit.
          </label>
          <Textarea
            id="quick-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Run a half marathon in 12 weeks, training four days a week"
            className="min-h-16"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="signal" disabled={prompt.trim().length < 3}>
              Plan it with AI
            </Button>
            <Button asChild variant="outline">
              <Link to="/app/trackers?create=manual">Create manually</Link>
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
