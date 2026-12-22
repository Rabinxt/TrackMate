import {
  CATEGORY_PRESETS,
  TRACKER_CATEGORIES,
  todayIn,
  type TodayHabitSchema,
  type TrackerCategory,
} from '@trackmate/shared';
import type { z } from 'zod';

type TodayHabit = z.infer<typeof TodayHabitSchema>;
import { CalendarClock, Plus, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FullPageSpinner } from '@/components/auth/RequireAuth';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { useMe } from '@/hooks/useAuth';
import { useCheckIn } from '@/hooks/useHabits';
import { useCreateTracker, useToday, useTrackers } from '@/hooks/useTrackers';
import { errorMessage, fieldErrors } from '@/lib/errors';

/** Phase 3 home: today's tasks, the tracker list and manual tracker creation (the full dashboard is Phase 6). */
export function TrackersPage() {
  const me = useMe();
  const trackers = useTrackers();
  const today = useToday();
  const [params] = useSearchParams();
  // "/app?create=manual" (the fallback when AI is unavailable) opens the manual form directly.
  const [creating, setCreating] = useState(params.get('create') === 'manual');

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {me.data?.name}</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/app/new">
              <Sparkles /> Create with AI
            </Link>
          </Button>
          <Button onClick={() => setCreating((v) => !v)} variant="outline">
            <Plus /> {creating ? 'Cancel' : 'Create manually'}
          </Button>
        </div>
      </div>

      {creating && <CreateTrackerForm timezone={me.data?.timezone ?? 'UTC'} />}

      <section aria-labelledby="today-heading" className="space-y-2">
        <h2 id="today-heading" className="flex items-center gap-2 font-medium">
          <CalendarClock className="size-4" /> Due today{' '}
          {today.data && <span className="text-sm text-muted-foreground">({today.data.date})</span>}
        </h2>
        {today.isPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : today.isError ? (
          <FormError message={errorMessage(today.error)} />
        ) : today.data.tasks.length === 0 && today.data.habits.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing due today.</p>
        ) : today.data.tasks.length === 0 ? null : (
          <ul className="divide-y rounded-md border bg-card">
            {today.data.tasks.map(({ task, tracker, overdue }) => (
              <li
                key={task.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm"
              >
                <Link to={`/app/trackers/${tracker.id}`} className="font-medium hover:underline">
                  {task.title}
                </Link>
                <span className="text-muted-foreground">{tracker.title}</span>
                {overdue && (
                  <span className="text-xs font-medium text-destructive">
                    Overdue · {task.dueDate}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {today.data && today.data.habits.length > 0 && (
        <section aria-label="Habits today" className="space-y-2">
          <h2 className="font-medium">Habits today</h2>
          <ul className="divide-y rounded-md border bg-card">
            {today.data.habits.map((h) => (
              <TodayHabitRow key={h.habitId} habit={h} date={today.data.date} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="trackers-heading" className="space-y-2">
        <h2 id="trackers-heading" className="font-medium">
          Your trackers
        </h2>
        {trackers.isPending ? (
          <FullPageSpinner />
        ) : trackers.isError ? (
          <FormError message={errorMessage(trackers.error)} />
        ) : trackers.data.length === 0 ? (
          <div className="rounded-md border border-dashed p-8 text-center">
            <p className="font-medium">Your next goal starts here.</p>
            <p className="text-sm text-muted-foreground">
              Create a tracker to start planning and tracking.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {trackers.data.map((t) => (
              <li key={t.id}>
                <Link
                  to={`/app/trackers/${t.id}`}
                  className="block space-y-3 rounded-md border bg-card p-4 transition-colors hover:border-primary/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{t.title}</span>
                    <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs">
                      {CATEGORY_PRESETS[t.category].label}
                    </span>
                  </div>
                  <ProgressBar percent={t.progress.percent} label={`${t.title} progress`} />
                  <p className="text-xs text-muted-foreground">
                    {t.progress.isEmpty
                      ? 'No tasks yet'
                      : `${t.progress.percent}% · ${t.progress.completed}/${t.progress.eligible} tasks`}
                    {t.targetDate && ` · due ${t.targetDate}`}
                    {t.status !== 'active' && ` · ${t.status}`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CreateTrackerForm({ timezone }: { timezone: string }) {
  const create = useCreateTracker();
  const navigate = useNavigate();
  const err = fieldErrors(create.error);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const targetDate = String(f.get('targetDate') ?? '');
    create.mutate(
      {
        title: String(f.get('title') ?? ''),
        category: f.get('category') as TrackerCategory,
        description: '',
        goal: String(f.get('goal') ?? ''),
        startDate: String(f.get('startDate') ?? ''),
        targetDate: targetDate || null,
      },
      { onSuccess: (t) => navigate(`/app/trackers/${t.id}`) },
    );
  };

  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-4 rounded-md border bg-card p-4 sm:grid-cols-2"
      noValidate
    >
      <div className="sm:col-span-2">
        <FormError message={Object.keys(err).length ? null : errorMessage(create.error)} />
      </div>
      <Field label="Title" htmlFor="title" error={err.title}>
        <Input id="title" name="title" required placeholder="e.g. Learn Linux" />
      </Field>
      <Field label="Category" htmlFor="category" error={err.category}>
        <Select id="category" name="category" defaultValue="learning">
          {TRACKER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_PRESETS[c].label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Start date" htmlFor="startDate" error={err.startDate}>
        <Input
          id="startDate"
          name="startDate"
          type="date"
          defaultValue={todayIn(timezone)}
          required
        />
      </Field>
      <Field label="Target date (optional)" htmlFor="targetDate" error={err.targetDate}>
        <Input id="targetDate" name="targetDate" type="date" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Goal (optional)" htmlFor="goal" error={err.goal}>
          <Input id="goal" name="goal" placeholder="What does success look like?" />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create tracker'}
        </Button>
      </div>
    </form>
  );
}

function TodayHabitRow({ habit, date }: { habit: TodayHabit; date: string }) {
  const checkIn = useCheckIn(habit.tracker.id, habit.habitId);
  const done = habit.status === 'done';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
      <Link to={`/app/trackers/${habit.tracker.id}`} className="font-medium hover:underline">
        {habit.title}
      </Link>
      <span className="text-muted-foreground">{habit.tracker.title}</span>
      <span className="text-xs text-muted-foreground">
        {habit.currentStreak} {habit.unit === 'weeks' ? 'week' : 'day'} streak
      </span>
      <span className="ml-auto">
        {done ? (
          <span className="text-success">Done ✓</span>
        ) : habit.status === 'skipped' ? (
          <span className="text-muted-foreground">Skipped</span>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={checkIn.isPending}
            aria-label={`Mark ${habit.title} done`}
            onClick={() =>
              checkIn.mutate({
                date,
                status: 'done',
                values: habit.target
                  ? [{ metric: habit.target.metricKey, value: habit.target.value }]
                  : [],
              })
            }
          >
            Done
          </Button>
        )}
      </span>
      {checkIn.error != null && <FormError message={errorMessage(checkIn.error)} />}
    </li>
  );
}
