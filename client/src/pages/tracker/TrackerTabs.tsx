/** The tracker detail tabs (Phase 6). Each reads the tracker from the layout's outlet context. */
import { TRACKER_STATUSES, type Milestone, type Task } from '@trackmate/shared';
import { Check, ListChecks, Milestone as MilestoneIcon, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ActivityPanel } from '@/components/activity/ActivityPanel';
import { AssistantPanel } from '@/components/ai/AssistantPanel';
import { TrackerAnalyticsPanel } from '@/components/analytics/AnalyticsPanels';
import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { HabitCard } from '@/components/habits/HabitCard';
import { ProgressSettings } from '@/components/habits/HabitSetup';
import { HabitsSection } from '@/components/habits/HabitsSection';
import { MetricsPanel } from '@/components/habits/MetricsPanel';
import { NotesPanel } from '@/components/notes/NotesPanel';
import { MembersPanel } from '@/components/sharing/MembersPanel';
import { NextBatchPanel } from '@/components/planning/NextBatchPanel';
import { StationList, StationMark } from '@/components/line/StationList';
import { AddTaskForm, TaskDrawer, TaskList } from '@/components/tasks/Tasks';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { useConfirm, useNotify, useToast } from '@/components/ui/feedback';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Card, EmptyState, Segmented } from '@/components/ui/primitives';
import {
  useCreateMilestone,
  useDeleteTracker,
  useMilestoneMutations,
  useUpdateTracker,
} from '@/hooks/useTrackers';
import { lineColor } from '@/lib/lines';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { formatDay } from '@/utils/time';
import { useTrackerContext } from './TrackerLayout';

const isOpen = (t: Task) => t.status !== 'completed' && t.status !== 'skipped';
const byDue = (a: Task, b: Task) =>
  (a.dueDate ?? '9999') < (b.dueDate ?? '9999')
    ? -1
    : (a.dueDate ?? '9999') > (b.dueDate ?? '9999')
      ? 1
      : a.order - b.order;

function AiPlan() {
  const { detail, canEdit } = useTrackerContext();
  const { tracker, plannedThrough, nextBatch, milestones } = detail;
  if (!plannedThrough) return null;
  return canEdit && nextBatch ? (
    <NextBatchPanel
      trackerId={tracker.id}
      plannedThrough={plannedThrough}
      nextBatch={nextBatch}
      milestones={milestones}
    />
  ) : (
    <p className="text-sm text-muted-foreground">
      AI plan: tasks are planned through {formatDay(plannedThrough)}.
    </p>
  );
}

export function OverviewTab() {
  const { detail, tasks, today, canEdit } = useTrackerContext();
  const { tracker, milestones, habits, metrics } = detail;
  const nextUp = useMemo(() => tasks.filter(isOpen).sort(byDue).slice(0, 5), [tasks]);
  const base = `/app/trackers/${tracker.id}`;
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-8">
        <AiPlan />
        {habits.length > 0 && (
          <section aria-label="Habits" className="space-y-3">
            <h2 className="text-xl font-extrabold">Habits</h2>
            {habits.map((h) => (
              <HabitCard
                key={h.id}
                habit={h}
                metrics={metrics}
                trackerId={tracker.id}
                canEdit={canEdit}
              />
            ))}
          </section>
        )}
        {(tasks.length > 0 || habits.length === 0) && (
          <section aria-label="Next up" className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xl font-extrabold">Next up</h2>
              {tasks.length > 0 && (
                <Link to={`${base}/tasks`} className="text-sm text-primary hover:underline">
                  All tasks
                </Link>
              )}
            </div>
            {tasks.length === 0 ? (
              <EmptyState
                icon={<ListChecks />}
                title="No tasks yet"
                action={
                  canEdit && (
                    <Button asChild size="sm">
                      <Link to={`${base}/tasks`}>Add a task</Link>
                    </Button>
                  )
                }
              >
                Break the goal into steps you can tick off.
              </EmptyState>
            ) : nextUp.length === 0 ? (
              <p className="text-sm text-muted-foreground">Everything planned so far is done.</p>
            ) : (
              <TaskList tasks={nextUp} trackerId={tracker.id} canEdit={canEdit} today={today} />
            )}
          </section>
        )}
      </div>
      <aside className="space-y-8">
        {milestones.length > 0 && (
          <section aria-labelledby="stations-heading" className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 id="stations-heading" className="text-xl font-extrabold">
                Stations
              </h2>
              <Link to={`${base}/milestones`} className="font-bold text-primary hover:underline">
                All milestones
              </Link>
            </div>
            <StationList trackerId={tracker.id} milestones={milestones} today={today} />
          </section>
        )}
        {metrics.length > 0 && habits.length === 0 && (
          <MetricsPanel
            trackerId={tracker.id}
            metrics={metrics}
            habits={habits}
            canEdit={canEdit}
            startDate={tracker.startDate}
          />
        )}
        {tracker.description && (
          <Card className="p-4 text-sm">
            <h2 className="mb-1 font-medium">About</h2>
            <p className="whitespace-pre-wrap text-muted-foreground">{tracker.description}</p>
          </Card>
        )}
      </aside>
    </div>
  );
}

type TaskFilter = 'open' | 'completed' | 'all';

export function TasksTab() {
  const { detail, tasks, today, canEdit } = useTrackerContext();
  const { tracker, milestones } = detail;
  const { taskId } = useParams();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<TaskFilter>('open');
  const [milestoneId, setMilestoneId] = useState('all');
  const [q, setQ] = useState('');
  const base = `/app/trackers/${tracker.id}`;

  const visible = tasks
    .filter((t) => (filter === 'all' ? true : filter === 'open' ? isOpen(t) : !isOpen(t)))
    .filter(
      (t) =>
        milestoneId === 'all' ||
        (milestoneId === 'none' ? !t.milestoneId : t.milestoneId === milestoneId),
    )
    .filter((t) => !q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))
    .sort(byDue);
  const groups: { milestone: Milestone | null; tasks: Task[] }[] =
    milestoneId === 'all' && milestones.length
      ? [
          ...milestones.map((m) => ({
            milestone: m,
            tasks: visible.filter((t) => t.milestoneId === m.id),
          })),
          { milestone: null, tasks: visible.filter((t) => !t.milestoneId) },
        ].filter((g) => g.tasks.length > 0)
      : [{ milestone: null, tasks: visible }];
  const open = taskId ? tasks.find((t) => t.id === taskId) : undefined;

  return (
    <div className="space-y-4">
      {canEdit && <AddTaskForm trackerId={tracker.id} milestones={milestones} />}
      <div className="flex flex-wrap items-end gap-3">
        <Segmented<TaskFilter>
          label="Show tasks"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'completed', label: 'Done' },
            { value: 'all', label: 'All' },
          ]}
        />
        {milestones.length > 0 && (
          <div className="w-56">
            <label htmlFor="task-filter-milestone" className="sr-only">
              Milestone
            </label>
            <Select
              id="task-filter-milestone"
              value={milestoneId}
              onChange={(e) => setMilestoneId(e.target.value)}
            >
              <option value="all">All milestones</option>
              <option value="none">No milestone</option>
              {milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="w-56">
          <label htmlFor="task-search" className="sr-only">
            Search tasks
          </label>
          <Input
            id="task-search"
            type="search"
            placeholder="Search tasks"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <span className="ml-auto text-sm text-muted-foreground">
          {visible.length} of {tasks.length}
        </span>
      </div>
      {tasks.length === 0 ? (
        <EmptyState icon={<ListChecks />} title="No tasks yet">
          {canEdit ? 'Add the first one above.' : 'The owner has not added tasks yet.'}
        </EmptyState>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tasks match these filters.</p>
      ) : (
        groups.map((g) => (
          <section
            key={g.milestone?.id ?? 'none'}
            className="space-y-2"
            aria-label={g.milestone ? `Milestone ${g.milestone.title}` : 'Tasks'}
          >
            {groups.length > 1 && (
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xl font-extrabold">{g.milestone?.title ?? 'Other tasks'}</h2>
                {g.milestone && (
                  <span className="text-sm text-muted-foreground">
                    {g.milestone.progress.percent}%
                    {g.milestone.progress.capped && ' (more tasks to come)'}
                  </span>
                )}
              </div>
            )}
            <TaskList tasks={g.tasks} trackerId={tracker.id} canEdit={canEdit} today={today} />
          </section>
        ))
      )}
      {taskId && !open && <FormError message="That task no longer exists." />}
      {open && (
        <TaskDrawer
          task={open}
          trackerId={tracker.id}
          milestones={milestones}
          canEdit={canEdit}
          onClose={() => navigate(`${base}/tasks`, { replace: true })}
        />
      )}
    </div>
  );
}

function MilestoneCard({
  milestone,
  canEdit,
  trackerId,
}: {
  milestone: Milestone;
  canEdit: boolean;
  trackerId: string;
}) {
  const { update, remove, setCompleted } = useMilestoneMutations(trackerId);
  const confirm = useConfirm();
  const toast = useToast();
  const notify = useNotify();
  const [editing, setEditing] = useState(false);
  const p = milestone.progress;
  const done = p.status === 'completed';
  const err = fieldErrors(update.error);
  if (editing) {
    return (
      <Card className="p-4">
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            update.mutate(
              {
                id: milestone.id,
                body: {
                  title: String(f.get('title') ?? ''),
                  dueDate: String(f.get('dueDate') ?? '') || null,
                  completionCriteria: String(f.get('completionCriteria') ?? ''),
                },
              },
              { onSuccess: () => setEditing(false) },
            );
          }}
        >
          <Field label="Milestone" htmlFor={`ms-${milestone.id}-title`} error={err.title}>
            <Input id={`ms-${milestone.id}-title`} name="title" defaultValue={milestone.title} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Due" htmlFor={`ms-${milestone.id}-due`} error={err.dueDate}>
              <Input
                id={`ms-${milestone.id}-due`}
                name="dueDate"
                type="date"
                defaultValue={milestone.dueDate ?? ''}
              />
            </Field>
            <Field
              label="Done when"
              htmlFor={`ms-${milestone.id}-criteria`}
              error={err.completionCriteria}
            >
              <Input
                id={`ms-${milestone.id}-criteria`}
                name="completionCriteria"
                defaultValue={milestone.completionCriteria}
              />
            </Field>
          </div>
          {!Object.keys(err).length && (
            <FormError message={update.error ? errorMessage(update.error) : null} />
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={update.isPending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    );
  }
  return (
    <div className="space-y-3" aria-label={`Milestone ${milestone.title}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{milestone.title}</h3>
          <p className="text-sm text-muted-foreground">
            {milestone.dueDate ? `Due ${formatDay(milestone.dueDate)}` : 'No due date'},{' '}
            {p.completed} of {p.eligible} tasks done
            {p.capped && ', more tasks to come'}
          </p>
        </div>
        <Badge variant={done ? 'success' : p.status === 'in_progress' ? 'primary' : 'default'}>
          {done ? 'Completed' : p.status === 'in_progress' ? `${p.percent}%` : 'Not started'}
        </Badge>
      </div>
      <ProgressBar
        percent={p.percent}
        label={`${milestone.title} progress`}
        color={lineColor(trackerId)}
      />
      {milestone.completionCriteria && (
        <p className="text-sm">Done when: {milestone.completionCriteria}</p>
      )}
      <FormError message={errorMessage(setCompleted.error ?? remove.error)} />
      {canEdit && (
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={setCompleted.isPending}
            onClick={() =>
              setCompleted.mutate(
                { id: milestone.id, completed: !milestone.manuallyCompletedAt },
                {
                  onSuccess: () =>
                    toast({
                      title: milestone.manuallyCompletedAt
                        ? 'Milestone reopened'
                        : 'Milestone marked complete',
                    }),
                },
              )
            }
          >
            <Check /> {milestone.manuallyCompletedAt ? 'Reopen' : 'Mark complete'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={remove.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: `Delete "${milestone.title}"?`,
                  description: 'Its tasks stay in the tracker without a milestone.',
                  confirmLabel: 'Delete',
                  destructive: true,
                })
              )
                void notify(remove.mutateAsync(milestone.id), 'Milestone deleted');
            }}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      )}
    </div>
  );
}

function AddMilestoneForm({ trackerId }: { trackerId: string }) {
  const create = useCreateMilestone(trackerId);
  const toast = useToast();
  const [key, setKey] = useState(0);
  const err = fieldErrors(create.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate(
      { title: String(f.get('title') ?? ''), dueDate: String(f.get('dueDate') ?? '') || null },
      {
        onSuccess: () => {
          setKey((k) => k + 1);
          toast({ title: 'Milestone added' });
        },
      },
    );
  };
  return (
    <form
      key={key}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-lg border border-dashed p-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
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

export function MilestonesTab() {
  const { detail, canEdit } = useTrackerContext();
  const { tracker, milestones } = detail;
  return (
    <div className="space-y-4">
      <AiPlan />
      {milestones.length === 0 ? (
        <EmptyState icon={<MilestoneIcon />} title="No milestones yet">
          Milestones group tasks into phases with their own progress.
        </EmptyState>
      ) : (
        // Milestones are the stations of the line: one vertical line, in date order. A station
        // is filled only when its milestone is complete.
        <ol className="relative" aria-label="Milestones in date order">
          <span
            aria-hidden
            className="absolute bottom-4 left-[9px] top-4 w-1.5 rounded-full border-2"
            style={{ borderColor: lineColor(tracker.id), background: 'var(--background)' }}
          />
          {[...milestones]
            .sort(
              (a, b) =>
                (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.order - b.order,
            )
            .map((m) => (
              <li key={m.id} className="relative border-b pb-6 pl-12 pt-2 last:border-b-0">
                <StationMark
                  done={m.progress.status === 'completed'}
                  color={lineColor(tracker.id)}
                />
                <MilestoneCard milestone={m} canEdit={canEdit} trackerId={tracker.id} />
              </li>
            ))}
        </ol>
      )}
      {canEdit && <AddMilestoneForm trackerId={tracker.id} />}
    </div>
  );
}

export function HabitsTab() {
  const { detail, canEdit, isOwner } = useTrackerContext();
  const { tracker, habits, metrics } = detail;
  return (
    <div className="space-y-6">
      <HabitsSection
        trackerId={tracker.id}
        habits={habits}
        metrics={metrics}
        canEdit={canEdit}
        isOwner={isOwner}
        trackerEnd={tracker.targetDate}
      />
      {metrics.length > 0 && (
        <MetricsPanel
          trackerId={tracker.id}
          metrics={metrics}
          habits={habits}
          canEdit={canEdit}
          startDate={tracker.startDate}
        />
      )}
    </div>
  );
}

export function CalendarTab() {
  const { detail, today } = useTrackerContext();
  if (!today) return null;
  return <MonthCalendar trackerId={detail.tracker.id} today={today} />;
}

export function NotesTab() {
  const { detail, canEdit } = useTrackerContext();
  return <NotesPanel trackerId={detail.tracker.id} canEdit={canEdit} />;
}

export function ActivityTab() {
  const { detail } = useTrackerContext();
  return <ActivityPanel trackerId={detail.tracker.id} />;
}

export function MembersTab() {
  const { detail } = useTrackerContext();
  return (
    <MembersPanel
      trackerId={detail.tracker.id}
      title={detail.tracker.title}
      role={detail.tracker.role}
    />
  );
}

export function AnalyticsTab() {
  const { detail } = useTrackerContext();
  return <TrackerAnalyticsPanel trackerId={detail.tracker.id} />;
}

export function AssistantTab() {
  const { detail, tasks, canEdit } = useTrackerContext();
  return (
    <AssistantPanel
      trackerId={detail.tracker.id}
      tasks={tasks}
      milestones={detail.milestones}
      canEdit={canEdit}
    />
  );
}

export function SettingsTab() {
  const { detail, isOwner } = useTrackerContext();
  const { tracker, habits, metrics } = detail;
  const update = useUpdateTracker(tracker.id);
  const remove = useDeleteTracker();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const err = fieldErrors(update.error);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    update.mutate(
      {
        title: String(f.get('title') ?? ''),
        goal: String(f.get('goal') ?? ''),
        description: String(f.get('description') ?? ''),
        startDate: String(f.get('startDate') ?? ''),
        targetDate: String(f.get('targetDate') ?? '') || null,
        ...(isOwner ? { status: f.get('status') as (typeof TRACKER_STATUSES)[number] } : {}),
      },
      { onSuccess: () => toast({ title: 'Tracker saved' }) },
    );
  };

  return (
    <div className="max-w-2xl space-y-8">
      <form key={tracker.updatedAt} onSubmit={onSubmit} className="space-y-4" noValidate>
        <h2 className="text-xl font-extrabold">Details</h2>
        <Field label="Title" htmlFor="ts-title" error={err.title}>
          <Input id="ts-title" name="title" defaultValue={tracker.title} maxLength={120} />
        </Field>
        <Field label="Goal" htmlFor="ts-goal" error={err.goal}>
          <Input id="ts-goal" name="goal" defaultValue={tracker.goal} maxLength={500} />
        </Field>
        <Field label="Description" htmlFor="ts-description" error={err.description}>
          <Textarea
            id="ts-description"
            name="description"
            defaultValue={tracker.description}
            maxLength={2000}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Start date" htmlFor="ts-start" error={err.startDate}>
            <Input id="ts-start" name="startDate" type="date" defaultValue={tracker.startDate} />
          </Field>
          <Field label="Target date" htmlFor="ts-target" error={err.targetDate}>
            <Input
              id="ts-target"
              name="targetDate"
              type="date"
              defaultValue={tracker.targetDate ?? ''}
            />
          </Field>
          {isOwner && (
            <Field label="Status" htmlFor="ts-status" error={err.status}>
              <Select id="ts-status" name="status" defaultValue={tracker.status}>
                {TRACKER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s[0]!.toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {!Object.keys(err).length && (
          <FormError message={update.error ? errorMessage(update.error) : null} />
        )}
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Saving…' : 'Save details'}
        </Button>
      </form>

      {isOwner && (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">Progress</h2>
          <ProgressSettings
            trackerId={tracker.id}
            model={tracker.progressConfig.model}
            metricKey={tracker.progressConfig.metricKey}
            hasHabits={habits.length > 0}
            metrics={metrics}
          />
        </section>
      )}

      {isOwner && (
        <section className="space-y-2 rounded-lg border border-destructive/40 p-4">
          <h2 className="text-xl font-extrabold text-destructive">Delete tracker</h2>
          <p className="text-sm text-muted-foreground">
            Deletes the tracker with all its tasks, habits, check-ins and notes. This cannot be
            undone.
          </p>
          <FormError message={remove.error ? errorMessage(remove.error) : null} />
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: `Delete "${tracker.title}"?`,
                  description:
                    'All its tasks, habits, check-ins and notes are deleted. This cannot be undone.',
                  confirmLabel: 'Delete tracker',
                  destructive: true,
                })
              )
                remove.mutate(tracker.id, {
                  onSuccess: () => {
                    toast({ title: 'Tracker deleted' });
                    navigate('/app/trackers', { replace: true });
                  },
                });
            }}
          >
            <Trash2 /> Delete tracker
          </Button>
        </section>
      )}
    </div>
  );
}
