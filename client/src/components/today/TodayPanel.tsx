/**
 * Today as a departures board (Phase 11 redesign): tasks due today or overdue and habits due,
 * across every tracker. Ticking a task sends it off the board (it slides out and the rows close
 * up); a habit marked done changes in place.
 */
import type { TodayHabitSchema, TodaySchema } from '@trackmate/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { LineBullet } from '@/components/line/LineDiagram';
import { Button } from '@/components/ui/button';
import { useNotify, useToast } from '@/components/ui/feedback';
import { useCheckIn } from '@/hooks/useHabits';
import { useToday, useToggleTask } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';
import { useMotionPresets } from '@/lib/motion';
import { formatDay } from '@/utils/time';

type TodayHabit = z.infer<typeof TodayHabitSchema>;
type TodayTask = z.infer<typeof TodaySchema>['tasks'][number];

const ROW =
  'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-board-rule px-4 py-4 last:border-b-0 sm:grid-cols-[auto_minmax(0,1fr)_7rem_8rem_auto] sm:px-6';

function BoardError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="col-span-full text-sm font-bold text-board-accent">
      {message}
    </p>
  );
}

function TaskRow({ item }: { item: TodayTask }) {
  const toggle = useToggleTask(item.tracker.id);
  const notify = useNotify();
  const { task, tracker, overdue } = item;
  return (
    <>
      <LineBullet trackerId={tracker.id} title={tracker.title} label={tracker.title} />
      <div className="min-w-0">
        <Link
          to={`/app/trackers/${tracker.id}/tasks/${task.id}`}
          className="font-display text-lg font-bold leading-snug text-board-foreground hover:underline"
        >
          {task.title}
        </Link>
        <p className="text-sm text-board-muted">
          {tracker.title}
          {task.priority === 'high' && ', high priority'}
        </p>
      </div>
      <span className="hidden text-board-foreground sm:block">
        {task.estimatedMinutes ? `${task.estimatedMinutes} min` : ''}
      </span>
      <span className="col-start-2 font-bold text-board-accent sm:col-start-auto">
        {overdue && task.dueDate ? `Overdue since ${formatDay(task.dueDate)}` : 'Due today'}
      </span>
      <label className="row-span-2 row-start-1 col-start-3 flex cursor-pointer items-center gap-2 justify-self-end sm:col-start-auto sm:row-span-1 sm:row-start-auto">
        <input
          type="checkbox"
          className="size-6 cursor-pointer accent-[var(--color-board-accent)]"
          checked={false}
          disabled={toggle.isPending}
          onChange={() => void notify(toggle.mutateAsync(task), 'Task completed', task.title)}
          aria-label={`Complete ${task.title}`}
        />
        <span className="hidden text-sm font-bold text-board-foreground sm:inline">Done</span>
      </label>
      {toggle.error != null && <BoardError message={errorMessage(toggle.error)} />}
    </>
  );
}

function HabitRow({ habit, date }: { habit: TodayHabit; date: string }) {
  const checkIn = useCheckIn(habit.tracker.id, habit.habitId);
  const toast = useToast();
  const unit = habit.unit === 'weeks' ? 'week' : 'day';
  return (
    <>
      <LineBullet
        trackerId={habit.tracker.id}
        title={habit.tracker.title}
        label={habit.tracker.title}
      />
      <div className="min-w-0">
        <Link
          to={`/app/trackers/${habit.tracker.id}`}
          className="font-display text-lg font-bold leading-snug text-board-foreground hover:underline"
        >
          {habit.title}
        </Link>
        <p className="text-sm text-board-muted">
          {habit.tracker.title}, streak {habit.currentStreak} {unit}
          {habit.currentStreak === 1 ? '' : 's'}
        </p>
      </div>
      <span className="hidden text-board-foreground sm:block">Habit</span>
      <span className="col-start-2 font-bold text-board-accent sm:col-start-auto">
        {habit.status === 'done' ? 'Done ✓' : habit.status === 'skipped' ? 'Skipped' : 'Not yet'}
      </span>
      <span className="row-span-2 row-start-1 col-start-3 justify-self-end sm:col-start-auto sm:row-span-1 sm:row-start-auto">
        {habit.status === 'pending' && (
          <Button
            size="sm"
            variant="signal"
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
      {checkIn.error != null && <BoardError message={errorMessage(checkIn.error)} />}
    </>
  );
}

/** Loading: the board's frame with dim rows, so the page doesn't jump when data arrives. */
function BoardLoading() {
  return (
    <div role="status" aria-label="Loading today" className="space-y-px">
      {[0, 1].map((i) => (
        <div key={i} className={ROW}>
          <span className="size-8 rounded-full bg-board-rule" />
          <span className="h-5 w-3/5 rounded bg-board-rule motion-safe:animate-pulse" />
          <span />
        </div>
      ))}
    </div>
  );
}

export function TodayPanel() {
  const today = useToday();
  const { reduce, panel, layout } = useMotionPresets();
  const rows = today.data
    ? [
        ...today.data.tasks.map((t) => ({ key: `t-${t.task.id}`, task: t })),
        ...today.data.habits.map((h) => ({ key: `h-${h.habitId}`, habit: h })),
      ]
    : [];
  return (
    <section
      aria-labelledby="today-heading"
      className="overflow-hidden rounded-lg bg-board text-board-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pb-2 pt-4 sm:px-6">
        <h2 id="today-heading" className="text-2xl font-extrabold text-board-accent">
          Today
        </h2>
        <span className="text-sm text-board-muted">
          {today.data
            ? `${formatDay(today.data.date)}. Due today or overdue`
            : 'Due today or overdue'}
        </span>
      </div>
      <div
        aria-hidden
        className="hidden grid-cols-[auto_minmax(0,1fr)_7rem_8rem_auto] gap-x-4 border-b border-board-rule px-6 pb-2 font-display text-xs font-bold text-board-muted sm:grid"
      >
        <span className="w-8" />
        <span>Task or habit</span>
        <span>Time</span>
        <span>Status</span>
        <span className="w-16" />
      </div>
      {today.isPending ? (
        <BoardLoading />
      ) : today.isError ? (
        <div className="px-4 py-6 sm:px-6">
          <p role="alert" className="font-bold text-board-accent">
            The board couldn't load. {errorMessage(today.error)}
          </p>
          <Button variant="signal" size="sm" className="mt-4" onClick={() => void today.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        // The list and the empty message take turns: the last row fades out with its list
        // (instead of vanishing) before "Nothing due today" fades in.
        <AnimatePresence initial={false} mode="wait">
          {rows.length === 0 ? (
            <motion.div
              key="empty"
              className="px-4 py-6 sm:px-6"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={panel}
            >
              <p className="font-display text-lg font-bold">Nothing due today</p>
              <p className="text-board-muted">
                No departures. Enjoy the breathing room, or get ahead on tomorrow.
              </p>
            </motion.div>
          ) : (
            <motion.ul
              key="rows"
              aria-label="Due today"
              exit={{ opacity: 0, x: 48 }}
              transition={panel}
            >
              <AnimatePresence initial={false}>
                {rows.map((r) => (
                  <motion.li
                    key={r.key}
                    layout={reduce ? false : 'position'}
                    className={ROW}
                    exit={{ opacity: 0, x: 48 }}
                    transition={{ default: panel, layout }}
                  >
                    {'task' in r && r.task ? (
                      <TaskRow item={r.task} />
                    ) : (
                      'habit' in r && r.habit && <HabitRow habit={r.habit} date={today.data.date} />
                    )}
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
        </AnimatePresence>
      )}
    </section>
  );
}
