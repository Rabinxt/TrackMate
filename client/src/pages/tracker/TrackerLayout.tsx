/**
 * Tracker detail (Phase 6): header, progress and route-backed tabs. Tabs only appear when they
 * have something to show or the user can add to them. Each tab is its own route under
 * /app/trackers/:id, and a task opens as a drawer at /app/trackers/:id/tasks/:taskId.
 */
import { CATEGORY_PRESETS, type Task, type TrackerDetail } from '@trackmate/shared';
import { ArrowLeft } from 'lucide-react';
import { Link, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { PageTransition } from '@/components/layout/PageTransition';
import { LineBullet, LineDiagram } from '@/components/line/LineDiagram';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { CountUp } from '@/components/ui/motion';
import { Badge, Skeleton, TabNav } from '@/components/ui/primitives';
import { useToday, useTasks, useTracker } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';
import { ApiError } from '@/services/api/client';
import { formatMetric } from '@/utils/metricValues';
import { formatDay } from '@/utils/time';

export interface TrackerContext {
  detail: TrackerDetail;
  tasks: Task[];
  /** The user's today (server, user's timezone); null while loading. */
  today: string | null;
  canEdit: boolean;
  isOwner: boolean;
  /** Habit- or target-based tracker (check-ins drive progress). */
  checkInModel: boolean;
}

export const useTrackerContext = () => useOutletContext<TrackerContext>();

function LoadingTracker() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading tracker">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-20" />
      <Skeleton className="h-9" />
      <Skeleton className="h-40" />
    </div>
  );
}

export function TrackerLayout() {
  const { id = '' } = useParams();
  const location = useLocation();
  const detail = useTracker(id);
  const tasks = useTasks(id);
  const today = useToday();

  if (detail.isPending || tasks.isPending) return <LoadingTracker />;
  if (detail.isError) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-3xl font-extrabold">
          {notFound ? 'Tracker not found' : 'Could not load this tracker'}
        </h1>
        {!notFound && <FormError message={errorMessage(detail.error)} />}
        <Button asChild variant="outline">
          <Link to="/app/trackers">Back to trackers</Link>
        </Button>
      </div>
    );
  }
  if (tasks.isError) return <FormError message={errorMessage(tasks.error)} />;

  const d = detail.data;
  const { tracker, milestones, habits, metrics } = d;
  const model = tracker.progressConfig.model;
  const checkInModel = model === 'habit' || model === 'metric_target';
  const canEdit = tracker.role !== 'viewer';
  const isOwner = tracker.role === 'owner';
  const targetMetric =
    model === 'metric_target'
      ? (metrics.find((m) => m.key === tracker.progressConfig.metricKey) ??
        metrics.find((m) => m.target) ??
        null)
      : null;
  const base = `/app/trackers/${tracker.id}`;
  const hasPlan = tasks.data.length > 0 || milestones.length > 0 || !checkInModel;
  const tabs = [
    { to: base, label: 'Overview', end: true },
    ...(hasPlan
      ? [
          { to: `${base}/tasks`, label: 'Tasks' },
          { to: `${base}/milestones`, label: 'Milestones' },
        ]
      : []),
    ...(habits.length || metrics.length || canEdit
      ? [{ to: `${base}/habits`, label: 'Habits & metrics' }]
      : []),
    { to: `${base}/calendar`, label: 'Calendar' },
    { to: `${base}/notes`, label: 'Notes' },
    { to: `${base}/analytics`, label: 'Analytics' },
    { to: `${base}/activity`, label: 'Activity' },
    { to: `${base}/members`, label: 'Members' },
    { to: `${base}/assistant`, label: 'AI assistant' },
    ...(canEdit ? [{ to: `${base}/settings`, label: 'Settings' }] : []),
  ];
  const tabKey = location.pathname.split('/')[4] ?? '';
  const ctx: TrackerContext = {
    detail: d,
    tasks: tasks.data,
    today: today.data?.date ?? null,
    canEdit,
    isOwner,
    checkInModel,
  };

  const p = tracker.progress;
  const pace = p.expectedPercent;
  const headline =
    checkInModel && p.isEmpty
      ? targetMetric
        ? 'Nothing logged yet'
        : 'Progress starts with your first check-in'
      : p.isEmpty
        ? 'No tasks yet'
        : null;
  const detailLine = targetMetric
    ? `${formatMetric(targetMetric, targetMetric.current ?? 0)} of ${formatMetric(targetMetric, targetMetric.target?.value ?? 0)}`
    : model === 'habit'
      ? `${p.completed}/${p.eligible} days done`
      : `${p.completed}/${p.eligible} tasks`;
  const todayDate = today.data?.date ?? null;
  const paceLine =
    todayDate && todayDate < tracker.startDate
      ? `It starts on ${formatDay(tracker.startDate)}.`
      : pace === 0
        ? 'It starts today.'
        : pace != null && !p.isEmpty
          ? p.percent >= pace
            ? `Pace for today is ${pace}%, so you're ahead.`
            : `Pace for today is ${pace}%, so you're behind.`
          : pace != null
            ? `Pace for today is ${pace}%.`
            : null;

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <Link
          to="/app/trackers"
          className="inline-flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> All trackers
        </Link>
        <div className="space-y-2">
          <div className="flex items-center gap-4">
            <LineBullet trackerId={tracker.id} title={tracker.title} size="lg" />
            <h1 className="min-w-0 text-3xl font-extrabold sm:text-4xl">{tracker.title}</h1>
          </div>
          {tracker.goal && <p className="text-lg text-muted-foreground">{tracker.goal}</p>}
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge>{CATEGORY_PRESETS[tracker.category].label}</Badge>
            {tracker.status !== 'active' && <Badge variant="warning">{tracker.status}</Badge>}
            <span>
              {formatDay(tracker.startDate)}
              {tracker.targetDate ? ` to ${formatDay(tracker.targetDate)}` : ', ongoing'}
            </span>
            <span>
              You're{' '}
              {tracker.role === 'owner'
                ? 'the owner'
                : `an ${tracker.role}`.replace('an viewer', 'a viewer')}
            </span>
          </div>
        </div>
        <section className="space-y-4" data-testid="tracker-progress" aria-label="Progress">
          <p className="text-lg">
            {headline ?? (
              <>
                <CountUp
                  value={p.percent}
                  format={(n) => `${Math.round(n * 10) / 10}% complete`}
                  className="font-display text-2xl font-extrabold"
                />
              </>
            )}{' '}
            <span className="text-muted-foreground">
              ({detailLine}){paceLine && ` ${paceLine}`}
            </span>
          </p>
          <LineDiagram
            trackerId={tracker.id}
            start={tracker.startDate}
            end={tracker.targetDate}
            percent={p.percent}
            expected={pace}
            milestones={milestones}
            label={`${tracker.title}: ${headline ?? `${p.percent}% complete`}. ${paceLine ?? ''}`}
          />
        </section>
      </div>
      <TabNav label="Tracker sections" tabs={tabs} />
      {/* Tab content enters on a tab change; the task drawer (tasks/:taskId) keeps its tab. */}
      <PageTransition k={tabKey}>
        <Outlet context={ctx} />
      </PageTransition>
    </div>
  );
}
