/** Today across all trackers: due/overdue tasks (tick to complete) and habits due (one-click Done). */
import type { TodayHabitSchema, TodaySchema } from '@trackmate/shared';
import { CalendarCheck2, Flame } from 'lucide-react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/feedback';
import { FormError } from '@/components/ui/field';
import { Badge, Card, EmptyState, LoadingRows } from '@/components/ui/primitives';
import { useCheckIn } from '@/hooks/useHabits';
import { useToday, useToggleTask } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';

type TodayHabit = z.infer<typeof TodayHabitSchema>;
type TodayTask = z.infer<typeof TodaySchema>['tasks'][number];

function TaskRow({ item }: { item: TodayTask }) {
  const toggle = useToggleTask(item.tracker.id);
  const toast = useToast();
  const { task, tracker, overdue } = item;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
      <input
        type="checkbox"
        className="size-4 accent-[var(--color-primary)]"
        checked={false}
        disabled={toggle.isPending}
        onChange={() =>
          toggle.mutate(task, {
            onSuccess: () => toast({ title: 'Task completed', description: task.title }),
          })
        }
        aria-label={`Complete ${task.title}`}
      />
      <Link
        to={`/app/trackers/${tracker.id}/tasks/${task.id}`}
        className="min-w-0 flex-1 font-medium hover:underline sm:truncate"
      >
        {task.title}
      </Link>
      <span className="basis-full pl-7 text-muted-foreground sm:basis-auto sm:pl-0">
        {tracker.title}
      </span>
      {overdue && <Badge variant="destructive">Overdue · {task.dueDate}</Badge>}
      {toggle.error != null && <FormError message={errorMessage(toggle.error)} />}
    </li>
  );
}

function HabitRow({ habit, date }: { habit: TodayHabit; date: string }) {
  const checkIn = useCheckIn(habit.tracker.id, habit.habitId);
  const toast = useToast();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
      <Link to={`/app/trackers/${habit.tracker.id}`} className="font-medium hover:underline">
        {habit.title}
      </Link>
      <span className="text-muted-foreground">{habit.tracker.title}</span>
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Flame className="size-3" /> {habit.currentStreak} {habit.unit === 'weeks' ? 'week' : 'day'}{' '}
        streak
      </span>
      <span className="ml-auto">
        {habit.status === 'done' ? (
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
              checkIn.mutate(
                {
                  date,
                  status: 'done',
                  values: habit.target
                    ? [{ metric: habit.target.metricKey, value: habit.target.value }]
                    : [],
                },
                { onSuccess: () => toast({ title: `${habit.title}: done for today` }) },
              )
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

export function TodayPanel() {
  const today = useToday();
  return (
    <section aria-labelledby="today-heading" className="space-y-3">
      <h2 id="today-heading" className="flex items-center gap-2 font-medium">
        <CalendarCheck2 className="size-4" /> Today
        {today.data && (
          <span className="text-sm font-normal text-muted-foreground">{today.data.date}</span>
        )}
      </h2>
      {today.isPending ? (
        <LoadingRows label="Loading today" />
      ) : today.isError ? (
        <FormError message={errorMessage(today.error)} />
      ) : today.data.tasks.length === 0 && today.data.habits.length === 0 ? (
        <EmptyState title="Nothing due today">
          Enjoy the breathing room, or get ahead on tomorrow.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {today.data.tasks.length > 0 && (
            <Card aria-label="Tasks due">
              <ul className="divide-y">
                {today.data.tasks.map((item) => (
                  <TaskRow key={item.task.id} item={item} />
                ))}
              </ul>
            </Card>
          )}
          {today.data.habits.length > 0 && (
            <Card aria-label="Habits today">
              <ul className="divide-y">
                {today.data.habits.map((h) => (
                  <HabitRow key={h.habitId} habit={h} date={today.data.date} />
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </section>
  );
}
