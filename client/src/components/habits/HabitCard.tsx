import type { Habit, HabitStatsDto, Metric } from '@trackmate/shared';
import { Check, Flame, RotateCcw, SkipForward } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { useCheckIn, useHabitStats, useUndoCheckIn } from '@/hooks/useHabits';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { formatMetric, toEntryValues, type RawValues } from '@/utils/metricValues';
import { MetricInput } from './MetricInput';

const SCHEDULE: Record<Habit['schedule']['type'], (h: Habit) => string> = {
  daily: () => 'Every day',
  weekdays: (h) =>
    h.schedule.weekdays
      .map((d) => ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d])
      .join(', '),
  times_per_week: (h) => `${h.schedule.timesPerWeek} times a week`,
  every_n_days: (h) => `Every ${h.schedule.intervalDays} days`,
};

const STATE_STYLE: Record<HabitStatsDto['days'][number]['state'], string> = {
  done: 'bg-success',
  skipped: 'bg-muted-foreground/40',
  missed: 'bg-destructive/60',
  pending: 'bg-primary/30 ring-1 ring-primary',
  not_scheduled: 'bg-muted',
  future: 'bg-transparent',
  before_start: 'bg-transparent',
};

export function HabitCard({
  habit,
  metrics,
  trackerId,
  canEdit,
}: {
  habit: Habit;
  metrics: Metric[];
  trackerId: string;
  canEdit: boolean;
}) {
  const stats = useHabitStats(habit.id);
  const checkIn = useCheckIn(trackerId, habit.id);
  const undo = useUndoCheckIn(trackerId, habit.id);
  const habitMetrics = metrics.filter((m) => habit.metricKeys.includes(m.key));
  const [raw, setRaw] = useState<RawValues | null>(null);

  if (stats.isPending)
    return (
      <div
        className="h-40 animate-pulse rounded-md border bg-card"
        aria-label={`Loading ${habit.title}`}
      />
    );
  if (stats.isError) return <FormError message={errorMessage(stats.error)} />;
  const s = stats.data;

  // Prefill: today's recorded values, else the habit's per-day target.
  const initial: RawValues = {};
  for (const v of s.todayCheckIn?.values ?? [])
    initial[v.metric] = typeof v.value === 'boolean' ? v.value : String(v.value);
  if (!s.todayCheckIn && habit.target) initial[habit.target.metricKey] = String(habit.target.value);
  const values = raw ?? initial;
  const busy = checkIn.isPending || undo.isPending;
  const unitLabel = s.unit === 'weeks' ? 'week' : 'day';
  const target = habit.target && metrics.find((m) => m.key === habit.target!.metricKey);

  return (
    <section
      aria-label={`Habit ${habit.title}`}
      className="space-y-3 rounded-md border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{habit.title}</h3>
          <p className="text-sm text-muted-foreground">
            {SCHEDULE[habit.schedule.type](habit)}
            {habit.target &&
              target &&
              ` · ${formatMetric(target, habit.target.value)} per ${habit.target.period}`}
            {habit.scheduleHistory.length > 0 &&
              ` · since ${habit.scheduleHistory.at(-1)!.effectiveFrom} (earlier days keep their old schedule)`}
          </p>
        </div>
        <div className="text-right text-sm" data-testid={`streak-${habit.id}`}>
          <p className="flex items-center justify-end gap-1 font-medium">
            <Flame className="size-4 text-primary" /> {s.currentStreak} {unitLabel}
            {s.currentStreak === 1 ? '' : 's'} streak
          </p>
          <p className="text-xs text-muted-foreground">
            Best {s.longestStreak} ·{' '}
            {s.completionRate === null
              ? 'no days due yet'
              : `${Math.round(s.completionRate * 100)}% done`}
            {s.thisWeek && ` · this week ${s.thisWeek.done}/${s.thisWeek.target}`}
          </p>
        </div>
      </div>

      {canEdit && s.todayScheduled && (
        <div className="space-y-2 rounded-md bg-muted/50 p-3">
          <p className="text-sm font-medium">
            Today ({s.today}):{' '}
            {s.todayStatus === 'done'
              ? 'done ✓'
              : s.todayStatus === 'skipped'
                ? 'skipped'
                : 'not checked in yet'}
          </p>
          {habitMetrics.length > 0 && s.todayStatus !== 'skipped' && (
            <div className="grid gap-2 sm:grid-cols-2">
              {habitMetrics.map((m) => (
                <MetricInput
                  key={m.key}
                  metric={m}
                  idPrefix={`h-${habit.id}`}
                  value={values[m.key]}
                  disabled={busy}
                  onChange={(v) => setRaw({ ...values, [m.key]: v })}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                checkIn.mutate(
                  { date: s.today, status: 'done', values: toEntryValues(habitMetrics, values) },
                  { onSuccess: () => setRaw(null) },
                )
              }
            >
              <Check /> {s.todayStatus === 'done' ? 'Update' : 'Done'}
            </Button>
            {s.todayStatus !== 'done' && s.todayStatus !== 'skipped' && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => checkIn.mutate({ date: s.today, status: 'skipped' })}
              >
                <SkipForward /> Skip today
              </Button>
            )}
            {(s.todayStatus === 'done' || s.todayStatus === 'skipped') && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => undo.mutate(s.today, { onSuccess: () => setRaw(null) })}
              >
                <RotateCcw /> Undo
              </Button>
            )}
          </div>
          <FormError message={errorMessage(checkIn.error ?? undo.error)} />
        </div>
      )}
      {!s.todayScheduled && <p className="text-sm text-muted-foreground">Not scheduled today.</p>}

      <div>
        <p className="mb-1 text-xs text-muted-foreground">Last 12 weeks</p>
        <div
          className="grid w-fit grid-flow-col grid-rows-7 gap-0.5"
          role="img"
          aria-label={`${habit.title}: last 12 weeks`}
        >
          {s.days.map((d) => (
            <span
              key={d.date}
              title={`${d.date}: ${d.state.replace('_', ' ')}`}
              className={cn('size-3 rounded-[2px]', STATE_STYLE[d.state])}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
