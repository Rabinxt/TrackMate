/**
 * Month calendar (Phase 6): tasks by due date and habit check-ins, for every tracker or one. Weeks
 * start on the user's preferred day; "today" is the server's (user's timezone). Selecting a day
 * lists everything on it.
 */
import { addDays, weekStart, type CalendarData } from '@trackmate/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { useCalendar } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { formatLongDay } from '@/utils/time';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const shiftMonth = (first: string, by: number) => {
  const [y, m] = first.split('-').map(Number) as [number, number];
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return t.toISOString().slice(0, 10);
};
// The app's fixed date style ("January 2027", "Friday 8 January"), never the browser locale.
const monthLabel = (first: string) =>
  new Intl.DateTimeFormat('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${first}T00:00:00Z`),
  );
const dayLabel = (d: string) => formatLongDay(d);

const HABIT_STYLE: Record<CalendarData['habits'][number]['days'][number]['state'], string> = {
  done: 'bg-success',
  skipped: 'bg-muted-foreground/50',
  missed: 'bg-destructive/70',
  pending: 'bg-primary/40 ring-1 ring-primary',
  upcoming: 'border border-muted-foreground/50',
};
const HABIT_LABEL = {
  done: 'done',
  skipped: 'skipped',
  missed: 'missed',
  pending: 'due today',
  upcoming: 'scheduled',
};

export function MonthCalendar({ trackerId, today }: { trackerId?: string; today: string }) {
  const me = useMe();
  const weekStartsOn = me.data?.preferences.weekStartsOn ?? 1;
  const [month, setMonth] = useState(monthStart(today));
  const [selected, setSelected] = useState<string>(today);
  const first = weekStart(month, weekStartsOn);
  const lastOfMonth = addDays(shiftMonth(month, 1), -1);
  const last = addDays(weekStart(lastOfMonth, weekStartsOn), 6);
  const cal = useCalendar({ from: first, to: last, ...(trackerId ? { trackerId } : {}) });

  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const headers = weekStartsOn === 7 ? ['Sun', ...WEEKDAYS.slice(0, 6)] : WEEKDAYS;
  const tasksOn = (d: string) => cal.data?.tasks.filter((t) => t.dueDate === d) ?? [];
  const habitsOn = (d: string) =>
    (cal.data?.habits ?? []).flatMap((h) => {
      const day = h.days.find((x) => x.date === d);
      return day ? [{ habit: h, state: day.state }] : [];
    });

  const go = (by: number) => {
    const m = shiftMonth(month, by);
    setMonth(m);
    setSelected(m);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold" aria-live="polite">
          {monthLabel(month)}
        </h2>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => go(-1)}>
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => {
              setMonth(monthStart(today));
              setSelected(today);
            }}
          >
            Today
          </Button>
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => go(1)}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      <FormError message={cal.isError ? errorMessage(cal.error) : null} />

      <Card className="overflow-hidden">
        <div
          aria-hidden
          className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground"
        >
          {headers.map((h) => (
            <div key={h} className="py-2">
              {h}
            </div>
          ))}
        </div>
        <div role="grid" aria-label={`Calendar for ${monthLabel(month)}`}>
          {weeks.map((week) => (
            <div key={week[0]} role="row" className="grid grid-cols-7">
              {week.map((d) => {
                const inMonth = d.slice(0, 7) === month.slice(0, 7);
                const tasks = tasksOn(d);
                const habits = habitsOn(d);
                const isToday = d === today;
                return (
                  <div
                    key={d}
                    role="gridcell"
                    aria-selected={d === selected}
                    className="border-b border-r [&:nth-child(7n)]:border-r-0"
                  >
                    <button
                      type="button"
                      onClick={() => setSelected(d)}
                      className={cn(
                        'flex h-full min-h-16 w-full flex-col gap-1 p-1 text-left align-top transition-colors hover:bg-muted/50 sm:min-h-24 sm:p-1.5',
                        !inMonth && 'bg-muted/20 text-muted-foreground',
                        d === selected && 'bg-primary/5 ring-2 ring-inset ring-primary',
                      )}
                    >
                      {/* The accessible name: full date and counts, then the visible content. */}
                      <span className="sr-only">
                        {`${dayLabel(d)}: ${tasks.length} task${tasks.length === 1 ? '' : 's'}${habits.length ? `, ${habits.length} habit${habits.length === 1 ? '' : 's'}` : ''}. `}
                      </span>
                      <span
                        className={cn(
                          'inline-flex size-6 items-center justify-center rounded-full text-xs',
                          isToday && 'bg-primary font-bold text-primary-foreground',
                        )}
                      >
                        {Number(d.slice(8))}
                      </span>
                      {cal.isPending ? (
                        <Skeleton className="h-3 w-3/4" />
                      ) : (
                        <>
                          <span className="hidden w-full space-y-0.5 sm:block">
                            {tasks.slice(0, 2).map((t) => (
                              <span
                                key={t.id}
                                className={cn(
                                  'block truncate rounded bg-primary/15 px-1 text-[11px] text-foreground',
                                  t.status === 'completed' &&
                                    'bg-muted text-muted-foreground line-through',
                                )}
                              >
                                {t.title}
                              </span>
                            ))}
                            {tasks.length > 2 && (
                              <span className="block text-[11px] text-muted-foreground">
                                +{tasks.length - 2} more
                              </span>
                            )}
                          </span>
                          <span className="flex flex-wrap gap-0.5">
                            {tasks.length > 0 && (
                              <span
                                className="size-1.5 rounded-full bg-primary sm:hidden"
                                aria-hidden
                              />
                            )}
                            {habits.slice(0, 4).map(({ habit, state }) => (
                              <span
                                key={habit.habitId}
                                className={cn('size-1.5 rounded-full', HABIT_STYLE[state])}
                                aria-hidden
                              />
                            ))}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </Card>

      <section aria-label={`Selected day ${selected}`} className="space-y-2">
        <h3 className="text-lg font-bold">{dayLabel(selected)}</h3>
        {(() => {
          const tasks = tasksOn(selected);
          const habits = habitsOn(selected);
          if (cal.isPending) return <Skeleton className="h-10" />;
          if (!tasks.length && !habits.length)
            return <p className="text-sm text-muted-foreground">Nothing scheduled.</p>;
          return (
            <Card>
              <ul className="divide-y text-sm">
                {tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                    <Link
                      to={`/app/trackers/${t.trackerId}/tasks/${t.id}`}
                      className={cn(
                        'font-medium hover:underline',
                        t.status === 'completed' && 'text-muted-foreground line-through',
                      )}
                    >
                      {t.title}
                    </Link>
                    {!trackerId && <span className="text-muted-foreground">{t.trackerTitle}</span>}
                    {t.dueDate < today && t.status !== 'completed' && t.status !== 'skipped' && (
                      <Badge variant="destructive">Overdue</Badge>
                    )}
                  </li>
                ))}
                {habits.map(({ habit, state }) => (
                  <li
                    key={habit.habitId}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
                  >
                    <span className={cn('size-2 rounded-full', HABIT_STYLE[state])} aria-hidden />
                    <Link
                      to={`/app/trackers/${habit.trackerId}/habits`}
                      className="font-medium hover:underline"
                    >
                      {habit.title}
                    </Link>
                    {!trackerId && (
                      <span className="text-muted-foreground">{habit.trackerTitle}</span>
                    )}
                    <span className="text-muted-foreground">{HABIT_LABEL[state]}</span>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })()}
      </section>
    </div>
  );
}
