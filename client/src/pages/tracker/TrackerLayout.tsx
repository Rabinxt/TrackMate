/**
 * Tracker detail (Phase 6): header, progress and route-backed tabs. Tabs only appear when they
 * have something to show or the user can add to them. Each tab is its own route under
 * /app/trackers/:id, and a task opens as a drawer at /app/trackers/:id/tasks/:taskId.
 */
import { CATEGORY_PRESETS, type Task, type TrackerDetail } from '@trackmate/shared';
import { ArrowLeft } from 'lucide-react';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { Badge, Card, Skeleton, TabNav } from '@/components/ui/primitives';
import { useToday, useTasks, useTracker } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';
import { ApiError } from '@/services/api/client';
import { formatMetric } from '@/utils/metricValues';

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
  const detail = useTracker(id);
  const tasks = useTasks(id);
  const today = useToday();

  if (detail.isPending || tasks.isPending) return <LoadingTracker />;
  if (detail.isError) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-xl font-semibold">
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
  const ctx: TrackerContext = {
    detail: d,
    tasks: tasks.data,
    today: today.data?.date ?? null,
    canEdit,
    isOwner,
    checkInModel,
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          to="/app/trackers"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> All trackers
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{tracker.title}</h1>
            {tracker.goal && <p className="text-muted-foreground">{tracker.goal}</p>}
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge>{CATEGORY_PRESETS[tracker.category].label}</Badge>
              {tracker.status !== 'active' && <Badge variant="warning">{tracker.status}</Badge>}
              <span>
                {tracker.startDate}
                {tracker.targetDate ? ` → ${tracker.targetDate}` : ''}
              </span>
              <span>· {tracker.role}</span>
            </div>
          </div>
        </div>
        <Card className="space-y-2 p-4" data-testid="tracker-progress">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">
              {checkInModel && tracker.progress.isEmpty
                ? targetMetric
                  ? 'Nothing logged yet'
                  : 'Progress starts with your first check-in'
                : tracker.progress.isEmpty
                  ? 'No tasks yet'
                  : `${tracker.progress.percent}% complete`}
            </span>
            <span className="text-muted-foreground">
              {targetMetric
                ? `${formatMetric(targetMetric, targetMetric.current ?? 0)} of ${formatMetric(targetMetric, targetMetric.target?.value ?? 0)}`
                : model === 'habit'
                  ? `${tracker.progress.completed}/${tracker.progress.eligible} days done`
                  : `${tracker.progress.completed}/${tracker.progress.eligible} tasks`}
              {tracker.progress.expectedPercent != null &&
                ` · expected by today ${tracker.progress.expectedPercent}%`}
            </span>
          </div>
          <ProgressBar
            percent={tracker.progress.percent}
            expected={tracker.progress.expectedPercent}
          />
        </Card>
      </div>
      <TabNav label="Tracker sections" tabs={tabs} />
      <Outlet context={ctx} />
    </div>
  );
}
