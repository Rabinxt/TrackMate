import type { Milestone, Task } from '@trackmate/shared';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FullPageSpinner } from '@/components/auth/RequireAuth';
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
import { errorMessage, fieldErrors } from '@/lib/errors';
import { ApiError } from '@/services/api/client';

/** Phase 3 tracker page: progress, milestones and tasks. The full tabbed dashboard is Phase 6. */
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

  const { tracker, milestones, habits, metrics, plannedThrough } = detail.data;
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
                ? 'Progress starts with your first check-in'
                : tracker.progress.isEmpty
                  ? 'No tasks yet'
                  : `${tracker.progress.percent}% complete`}
            </span>
            <span className="text-muted-foreground">
              {tracker.progress.completed}/{tracker.progress.eligible} tasks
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

      {plannedThrough && (
        <p className="text-sm text-muted-foreground">
          AI plan: tasks are planned through {plannedThrough}. Later weeks are planned in batches as
          you go.
        </p>
      )}

      {(habits.length > 0 || metrics.length > 0) && (
        <section aria-label="Habits and records" className="space-y-2">
          <h2 className="font-medium">What you'll track</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {habits.map((h) => (
              <li key={h.id} className="rounded-md border bg-card p-3 text-sm">
                <p className="font-medium">{h.title}</p>
                <p className="text-muted-foreground">
                  {h.schedule.type.replace(/_/g, ' ')}
                  {h.target &&
                    ` · ${h.target.value} ${metrics.find((m) => m.key === h.target!.metricKey)?.unit ?? ''} per ${h.target.period}`}
                </p>
              </li>
            ))}
            {metrics.map((m) => (
              <li key={m.key} className="rounded-md border bg-card p-3 text-sm">
                <p className="font-medium">{m.label}</p>
                <p className="text-muted-foreground">
                  {m.kind.replace(/_/g, ' ')}
                  {(m.unit ?? m.currency) && ` (${m.unit ?? m.currency})`}
                  {m.target && ` · target ${m.target.value.toLocaleString()}`}
                </p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Daily check-ins and logging for these open in the next update.
          </p>
        </section>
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
    </div>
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
