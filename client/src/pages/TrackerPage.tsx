import type { Habit, Metric, Milestone, Task } from '@trackmate/shared';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FullPageSpinner } from '@/components/auth/RequireAuth';
import { ActivityPanel } from '@/components/activity/ActivityPanel';
import { HabitCard } from '@/components/habits/HabitCard';
import { AddMetricForm, HabitForm, ProgressSettings } from '@/components/habits/HabitSetup';
import { NotesPanel } from '@/components/notes/NotesPanel';
import { NextBatchPanel } from '@/components/planning/NextBatchPanel';
import { MetricsPanel } from '@/components/habits/MetricsPanel';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import {
  useCreateMilestone,
  useCreateTask,
  useDeleteTask,
  useDeleteTracker,
  useTasks,
  useToggleTask,
  useTracker,
} from '@/hooks/useTrackers';
import { useHabitMutations } from '@/hooks/usePlanning';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { ApiError } from '@/services/api/client';
import { formatMetric } from '@/utils/metricValues';

/**
 * Tracker page: progress, AI plan batches, habits and metrics (with manual setup), milestones,
 * tasks, notes and activity. The full tabbed dashboard is Phase 6.
 */
export function TrackerPage() {
  const { id = '' } = useParams();
  const detail = useTracker(id);
  const tasks = useTasks(id);
  const navigate = useNavigate();
  const deleteTracker = useDeleteTracker();

  if (detail.isPending || tasks.isPending) return <FullPageSpinner />;
  if (detail.isError) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-xl font-semibold">
          {notFound ? 'Tracker not found' : 'Could not load this tracker'}
        </h1>
        {!notFound && <FormError message={errorMessage(detail.error)} />}
        <Button asChild variant="outline">
          <Link to="/app">Back to trackers</Link>
        </Button>
      </div>
    );
  }
  if (tasks.isError) return <FormError message={errorMessage(tasks.error)} />;

  const { tracker, milestones, habits, metrics, plannedThrough, nextBatch } = detail.data;
  const targetMetric =
    tracker.progressConfig.model === 'metric_target'
      ? (metrics.find((m) => m.key === tracker.progressConfig.metricKey) ??
        metrics.find((m) => m.target) ??
        null)
      : null;
  const checkInModel =
    tracker.progressConfig.model === 'habit' || tracker.progressConfig.model === 'metric_target';
  const canEdit = tracker.role !== 'viewer';
  const byMilestone = new Map<string | null, Task[]>();
  for (const t of tasks.data)
    byMilestone.set(t.milestoneId, [...(byMilestone.get(t.milestoneId) ?? []), t]);
  const loose = byMilestone.get(null) ?? [];

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          to="/app"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> All trackers
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{tracker.title}</h1>
            {tracker.goal && <p className="text-muted-foreground">{tracker.goal}</p>}
            <p className="text-sm text-muted-foreground">
              {tracker.startDate}
              {tracker.targetDate ? ` → ${tracker.targetDate}` : ''} · {tracker.role}
            </p>
          </div>
          {tracker.role === 'owner' && (
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteTracker.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete "${tracker.title}" and all its tasks? This cannot be undone.`,
                  )
                ) {
                  deleteTracker.mutate(tracker.id, {
                    onSuccess: () => navigate('/app', { replace: true }),
                  });
                }
              }}
            >
              <Trash2 /> Delete tracker
            </Button>
          )}
        </div>
        <div className="space-y-1 rounded-md border bg-card p-4" data-testid="tracker-progress">
          <div className="flex items-baseline justify-between text-sm">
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
                : tracker.progressConfig.model === 'habit'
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
        </div>
      </div>

      {tracker.role === 'owner' && (
        <ProgressSettings
          trackerId={tracker.id}
          model={tracker.progressConfig.model}
          metricKey={tracker.progressConfig.metricKey}
          hasHabits={habits.length > 0}
          metrics={metrics}
        />
      )}

      {plannedThrough &&
        (canEdit && nextBatch ? (
          <NextBatchPanel
            trackerId={tracker.id}
            plannedThrough={plannedThrough}
            nextBatch={nextBatch}
            milestones={milestones}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            AI plan: tasks are planned through {plannedThrough}.
          </p>
        ))}

      {(habits.length > 0 || canEdit) && (
        <HabitsSection
          trackerId={tracker.id}
          habits={habits}
          metrics={metrics}
          canEdit={canEdit}
          isOwner={tracker.role === 'owner'}
          trackerEnd={tracker.targetDate}
        />
      )}

      {metrics.length > 0 && (
        <MetricsPanel
          trackerId={tracker.id}
          metrics={metrics}
          habits={habits}
          canEdit={canEdit}
          startDate={tracker.startDate}
        />
      )}

      {canEdit &&
        tracker.progressConfig.model !== 'habit' &&
        tracker.progressConfig.model !== 'metric_target' && (
          <AddTaskForm trackerId={tracker.id} milestones={milestones} />
        )}

      {milestones.map((m) => (
        <MilestoneBlock
          key={m.id}
          milestone={m}
          tasks={byMilestone.get(m.id) ?? []}
          trackerId={tracker.id}
          canEdit={canEdit}
        />
      ))}

      {(loose.length > 0 || (milestones.length === 0 && !checkInModel)) && (
        <section className="space-y-2">
          <h2 className="font-medium">{milestones.length ? 'Other tasks' : 'Tasks'}</h2>
          <TaskList tasks={loose} trackerId={tracker.id} canEdit={canEdit} />
        </section>
      )}

      {canEdit && !checkInModel && <AddMilestoneForm trackerId={tracker.id} />}

      <NotesPanel trackerId={tracker.id} canEdit={canEdit} />
      <ActivityPanel trackerId={tracker.id} />
    </div>
  );
}

function HabitsSection({
  trackerId,
  habits,
  metrics,
  canEdit,
  isOwner,
  trackerEnd,
}: {
  trackerId: string;
  habits: Habit[];
  metrics: Metric[];
  canEdit: boolean;
  isOwner: boolean;
  trackerEnd: string | null;
}) {
  const [adding, setAdding] = useState<'habit' | 'metric' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const { archive } = useHabitMutations(trackerId);
  return (
    <section aria-label="Habits" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Habits</h2>
        {canEdit && !adding && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setAdding('habit')}>
              Add habit
            </Button>
            {isOwner && (
              <Button size="sm" variant="outline" onClick={() => setAdding('metric')}>
                Add metric
              </Button>
            )}
          </div>
        )}
      </div>
      {adding === 'habit' && (
        <HabitForm
          trackerId={trackerId}
          metrics={metrics}
          trackerEnd={trackerEnd}
          onDone={() => setAdding(null)}
        />
      )}
      {adding === 'metric' && (
        <AddMetricForm trackerId={trackerId} onDone={() => setAdding(null)} />
      )}
      {habits.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          No habits yet. Add one to check in on a schedule and build a streak.
        </p>
      )}
      {habits.map((h) =>
        editing === h.id ? (
          <HabitForm
            key={h.id}
            trackerId={trackerId}
            metrics={metrics}
            habit={h}
            trackerEnd={trackerEnd}
            onDone={() => setEditing(null)}
          />
        ) : (
          <div key={h.id} className="space-y-1">
            <HabitCard habit={h} metrics={metrics} trackerId={trackerId} canEdit={canEdit} />
            {canEdit && (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(h.id)}>
                  Edit habit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={archive.isPending}
                  onClick={() => {
                    if (window.confirm(`Archive "${h.title}"? Its check-ins are kept.`))
                      archive.mutate(h.id);
                  }}
                >
                  Archive
                </Button>
              </div>
            )}
          </div>
        ),
      )}
      <FormError message={archive.error ? errorMessage(archive.error) : null} />
    </section>
  );
}

function MilestoneBlock({
  milestone,
  tasks,
  trackerId,
  canEdit,
}: {
  milestone: Milestone;
  tasks: Task[];
  trackerId: string;
  canEdit: boolean;
}) {
  const p = milestone.progress;
  return (
    <section className="space-y-2" aria-label={`Milestone ${milestone.title}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">{milestone.title}</h2>
        <span className="text-sm text-muted-foreground">
          {p.percent}%{p.capped && ' (more tasks to come)'}
          {milestone.dueDate && ` · due ${milestone.dueDate}`}
        </span>
      </div>
      <ProgressBar percent={p.percent} label={`${milestone.title} progress`} className="h-1.5" />
      <TaskList tasks={tasks} trackerId={trackerId} canEdit={canEdit} />
    </section>
  );
}

function TaskList({
  tasks,
  trackerId,
  canEdit,
}: {
  tasks: Task[];
  trackerId: string;
  canEdit: boolean;
}) {
  const toggle = useToggleTask(trackerId);
  const remove = useDeleteTask(trackerId);
  if (tasks.length === 0) return <p className="text-sm text-muted-foreground">No tasks yet.</p>;
  return (
    <>
      <FormError message={errorMessage(toggle.error ?? remove.error)} />
      <ul className="divide-y rounded-md border bg-card">
        {tasks.map((t) => {
          const done = t.status === 'completed';
          return (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-primary)]"
                checked={done}
                disabled={!canEdit}
                onChange={() => toggle.mutate(t)}
                aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
              />
              <span className={done ? 'flex-1 text-muted-foreground line-through' : 'flex-1'}>
                {t.title}
              </span>
              {t.status === 'skipped' && (
                <span className="text-xs text-muted-foreground">skipped</span>
              )}
              {t.dueDate && <span className="text-xs text-muted-foreground">{t.dueDate}</span>}
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${t.title}`}
                  onClick={() => {
                    if (window.confirm(`Delete "${t.title}"?`)) remove.mutate(t.id);
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function AddTaskForm({ trackerId, milestones }: { trackerId: string; milestones: Milestone[] }) {
  const create = useCreateTask(trackerId);
  const [key, setKey] = useState(0);
  const err = fieldErrors(create.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const dueDate = String(f.get('dueDate') ?? '');
    const milestoneId = String(f.get('milestoneId') ?? '');
    create.mutate(
      {
        title: String(f.get('title') ?? ''),
        dueDate: dueDate || null,
        milestoneId: milestoneId || null,
      },
      { onSuccess: () => setKey((k) => k + 1) },
    );
  };
  return (
    <form
      key={key}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-[1fr_12rem_10rem_auto] sm:items-end"
      noValidate
    >
      <Field label="New task" htmlFor="task-title" error={err.title}>
        <Input id="task-title" name="title" placeholder="What needs doing?" />
      </Field>
      <Field label="Milestone" htmlFor="task-milestone" error={err.milestoneId}>
        <Select id="task-milestone" name="milestoneId" defaultValue={milestones.at(-1)?.id ?? ''}>
          <option value="">None</option>
          {milestones.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Due" htmlFor="task-due" error={err.dueDate}>
        <Input id="task-due" name="dueDate" type="date" />
      </Field>
      <Button type="submit" disabled={create.isPending}>
        Add task
      </Button>
      {!Object.keys(err).length && create.error && (
        <div className="sm:col-span-4">
          <FormError message={errorMessage(create.error)} />
        </div>
      )}
    </form>
  );
}

function AddMilestoneForm({ trackerId }: { trackerId: string }) {
  const create = useCreateMilestone(trackerId);
  const [key, setKey] = useState(0);
  const err = fieldErrors(create.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const dueDate = String(f.get('dueDate') ?? '');
    create.mutate(
      { title: String(f.get('title') ?? ''), dueDate: dueDate || null },
      { onSuccess: () => setKey((k) => k + 1) },
    );
  };
  return (
    <form
      key={key}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-md border border-dashed p-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
      noValidate
    >
      <Field label="New milestone" htmlFor="milestone-title" error={err.title}>
        <Input id="milestone-title" name="title" placeholder="e.g. Week 1: Shell basics" />
      </Field>
      <Field label="Due" htmlFor="milestone-due" error={err.dueDate}>
        <Input id="milestone-due" name="dueDate" type="date" />
      </Field>
      <Button type="submit" variant="outline" disabled={create.isPending}>
        Add milestone
      </Button>
      {!Object.keys(err).length && create.error && (
        <div className="sm:col-span-3">
          <FormError message={errorMessage(create.error)} />
        </div>
      )}
    </form>
  );
}
