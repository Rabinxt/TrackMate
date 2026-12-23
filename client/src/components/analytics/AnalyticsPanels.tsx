/**
 * Analytics views (Phase 8): a tracker's analytics tab and the workspace analytics page. The
 * server computes every number; these components only choose the right form and draw it, with
 * a table view and an honest empty state for each chart. The range lives in the URL.
 */
import { ANALYTICS_RANGES, type AnalyticsRange, type TrackerAnalytics } from '@trackmate/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import {
  ChartCard,
  ColumnChart,
  DataTable,
  formatMinutes,
  HabitHeatmap,
  LineChart,
  shortDate,
  StatTile,
} from '@/components/charts/Charts';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { FormError } from '@/components/ui/field';
import { Badge, Card, EmptyState, Segmented, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { errorMessage } from '@/lib/errors';
import { analyticsApi } from '@/services/api/analytics';
import { formatMetric } from '@/utils/metricValues';

const RANGE_LABEL: Record<AnalyticsRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  all: 'All time',
};

function useRange(): [AnalyticsRange, (r: AnalyticsRange) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('range');
  const range = (ANALYTICS_RANGES as readonly string[]).includes(raw ?? '')
    ? (raw as AnalyticsRange)
    : '30d';
  return [range, (r) => setParams(r === '30d' ? {} : { range: r }, { replace: true })];
}

function RangePicker({
  value,
  onChange,
}: {
  value: AnalyticsRange;
  onChange: (r: AnalyticsRange) => void;
}) {
  return (
    <Segmented<AnalyticsRange>
      label="Time range"
      value={value}
      onChange={onChange}
      options={ANALYTICS_RANGES.map((r) => ({ value: r, label: RANGE_LABEL[r] }))}
    />
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading analytics" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

const pct = (v: number) => `${Math.round(v)}%`;
const count = (v: number) => String(Math.round(v));
/** Weekly bars past a month of days; daily otherwise. */
const byWeek = (range: AnalyticsRange) => range === '90d' || range === 'all';
const weekLabel = (d: string) => `Wk of ${shortDate(d)}`;

function ProgressChart({ a }: { a: TrackerAnalytics }) {
  const pts = a.progress.points;
  const recorded = pts.some((p) => p.percent !== null);
  const hasExpected = pts.some((p) => p.expected !== null);
  return (
    <ChartCard
      title="Progress over time"
      description={
        a.progress.firstRecorded && a.progress.firstRecorded > a.range.from
          ? `Recorded since ${shortDate(a.progress.firstRecorded)}; earlier days have no history.`
          : 'Your progress each day, with the pace needed to finish on time.'
      }
      legend={[
        { label: 'Your progress', color: 1, shape: 'line' },
        ...(hasExpected
          ? [{ label: 'Expected by then', color: 2 as const, shape: 'line' as const }]
          : []),
      ]}
      empty={
        recorded
          ? null
          : {
              title: 'No progress recorded yet',
              body: 'Progress is recorded each day something changes: complete a task or check in to start the line.',
            }
      }
      table={
        <DataTable
          caption="Progress by day"
          head={['Date', 'Progress', ...(hasExpected ? ['Expected'] : [])]}
          rows={pts.map((p) => [
            shortDate(p.date),
            p.percent === null ? '—' : pct(p.percent),
            ...(hasExpected ? [p.expected === null ? '—' : pct(p.expected)] : []),
          ])}
        />
      }
    >
      <LineChart
        label={`Progress over time, ${RANGE_LABEL[a.range.key]}`}
        dates={pts.map((p) => p.date)}
        yMax={100}
        format={pct}
        series={[
          { key: 'actual', label: 'Your progress', color: 1, values: pts.map((p) => p.percent) },
          ...(hasExpected
            ? [
                {
                  key: 'expected',
                  label: 'Expected by then',
                  color: 2 as const,
                  values: pts.map((p) => p.expected),
                },
              ]
            : []),
        ]}
      />
    </ChartCard>
  );
}

function ActivityChart({
  activity,
  range,
  showLogs,
  showCheckIns,
}: {
  activity: TrackerAnalytics['activity'];
  range: AnalyticsRange;
  showLogs: boolean;
  showCheckIns: boolean;
}) {
  const weekly = byWeek(range);
  const rows = weekly
    ? activity.weeks.map((w) => ({
        key: w.weekStart,
        tasks: w.tasks,
        checkIns: w.checkIns,
        logs: w.logs,
      }))
    : activity.days.map((d) => ({
        key: d.date,
        tasks: d.tasks,
        checkIns: d.checkIns,
        logs: d.logs,
      }));
  const total = rows.reduce((s, r) => s + r.tasks + r.checkIns + r.logs, 0);
  const series = [
    { key: 'tasks', label: 'Tasks completed', color: 1 as const, values: rows.map((r) => r.tasks) },
    ...(showCheckIns
      ? [
          {
            key: 'checkIns',
            label: 'Habit check-ins',
            color: 2 as const,
            values: rows.map((r) => r.checkIns),
          },
        ]
      : []),
    ...(showLogs
      ? [
          {
            key: 'logs',
            label: 'Entries logged',
            color: 3 as const,
            values: rows.map((r) => r.logs),
          },
        ]
      : []),
  ];
  const fmt = weekly ? weekLabel : shortDate;
  return (
    <ChartCard
      title={weekly ? 'Weekly activity' : 'Daily activity'}
      legend={series.map((s) => ({ label: s.label, color: s.color, shape: 'rect' as const }))}
      empty={
        total
          ? null
          : {
              title: 'No activity in this period',
              body: 'Completed tasks, habit check-ins and logged entries appear here by the day they happened.',
            }
      }
      table={
        <DataTable
          caption="Activity"
          head={[weekly ? 'Week' : 'Date', ...series.map((s) => s.label)]}
          rows={rows.map((r, k) => [fmt(r.key), ...series.map((s) => s.values[k]!)])}
        />
      }
    >
      <ColumnChart
        label={`Activity, ${RANGE_LABEL[range]}`}
        labels={rows.map((r) => r.key)}
        labelFormat={fmt}
        series={series}
        format={count}
      />
    </ChartCard>
  );
}

export function TrackerAnalyticsPanel({ trackerId }: { trackerId: string }) {
  const [range, setRange] = useRange();
  const me = useMe();
  const q = useQuery({
    queryKey: ['analytics', trackerId, range],
    queryFn: () => analyticsApi.tracker(trackerId, range),
  });
  const head = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-extrabold">Analytics</h2>
      <RangePicker value={range} onChange={setRange} />
    </div>
  );
  if (q.isPending)
    return (
      <div className="space-y-4">
        {head}
        <Loading />
      </div>
    );
  if (q.isError)
    return (
      <div className="space-y-4">
        {head}
        <FormError message={errorMessage(q.error)} />
      </div>
    );
  const a = q.data;
  const s = a.summary;
  const weekly = byWeek(range);
  const timeRows = weekly
    ? a.time.weeks.map((w) => ({ key: w.weekStart, task: w.taskMinutes, logged: w.loggedMinutes }))
    : a.time.days.map((d) => ({ key: d.date, task: d.taskMinutes, logged: d.loggedMinutes }));
  const hasLogged = timeRows.some((r) => r.logged > 0);
  const timeSeries = [
    {
      key: 'task',
      label: 'On completed tasks',
      color: 1 as const,
      values: timeRows.map((r) => r.task),
    },
    ...(hasLogged
      ? [
          {
            key: 'logged',
            label: 'Logged as minutes',
            color: 2 as const,
            values: timeRows.map((r) => r.logged),
          },
        ]
      : []),
  ];
  const days = a.activity.days.length;
  const est = a.time.estimates;
  return (
    <div className="space-y-6">
      {head}
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Tasks completed"
          value={String(s.tasksCompleted)}
          hint={`${s.tasksCompletedTotal} in total`}
        />
        <StatTile
          label="Done by the due date"
          value={s.onTimeRate === null ? '—' : `${s.onTimeRate}%`}
          hint={
            s.onTimeRate === null
              ? 'No dated tasks completed yet'
              : 'Of completed tasks with a due date'
          }
        />
        <StatTile
          label="Time invested"
          value={formatMinutes(s.taskMinutes + s.loggedMinutes)}
          hint={
            s.taskMinutes + s.loggedMinutes ? undefined : 'Add actual minutes when completing tasks'
          }
        />
        <StatTile label="Active days" value={`${s.activeDays} of ${days}`} />
      </section>

      <ProgressChart a={a} />
      <ActivityChart
        activity={a.activity}
        range={range}
        showCheckIns={a.habits.length > 0}
        showLogs={a.metrics.length > 0}
      />

      <ChartCard
        title="Time invested"
        description={
          est.tasks
            ? `Across ${est.tasks} timed tasks you estimated ${formatMinutes(est.estimated)} and spent ${formatMinutes(est.actual)}.`
            : undefined
        }
        legend={timeSeries.map((x) => ({ label: x.label, color: x.color, shape: 'rect' as const }))}
        empty={
          timeRows.some((r) => r.task + r.logged > 0)
            ? null
            : {
                title: 'No time recorded in this period',
                body: 'Enter actual minutes when you complete a task, or log a minutes metric.',
              }
        }
        table={
          <DataTable
            caption="Time invested"
            head={[weekly ? 'Week' : 'Date', ...timeSeries.map((x) => x.label)]}
            rows={timeRows.map((r, k) => [
              (weekly ? weekLabel : shortDate)(r.key),
              ...timeSeries.map((x) => formatMinutes(x.values[k]!)),
            ])}
          />
        }
      >
        <ColumnChart
          label="Time invested"
          labels={timeRows.map((r) => r.key)}
          labelFormat={weekly ? weekLabel : shortDate}
          series={timeSeries}
          format={(v) => (v >= 60 ? `${Math.round(v / 60)} h` : `${Math.round(v)}m`)}
        />
      </ChartCard>

      {a.milestones.length > 0 && (
        <Card className="space-y-3 p-4" role="region" aria-label="Milestones">
          <h3 className="text-lg font-bold">Milestones</h3>
          <ul className="space-y-3">
            {a.milestones.map((m) => (
              <li key={m.id} className="space-y-1 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{m.title}</span>
                  <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span className="tabular-nums">{m.percent}%</span>
                    {m.completedOn ? (
                      <Badge variant={m.onTime === false ? 'warning' : 'success'}>
                        {m.onTime === false
                          ? `Done ${shortDate(m.completedOn)}, after the due date`
                          : `Done ${shortDate(m.completedOn)}`}
                      </Badge>
                    ) : m.dueDate ? (
                      <span>Due {shortDate(m.dueDate)}</span>
                    ) : null}
                  </span>
                </div>
                <ProgressBar percent={m.percent} label={`${m.title} progress`} className="h-1.5" />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {a.metrics.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          {a.metrics.map((m) => {
            const fmt = (v: number) => formatMetric(m, Math.round(v * 100) / 100);
            return (
              <ChartCard
                key={m.key}
                title={m.label}
                description={
                  m.series === 'total' ? 'Running total' : 'Value on each day it was recorded'
                }
                empty={
                  m.points.length
                    ? null
                    : {
                        title: 'Nothing logged in this period',
                        body: `Log ${m.label.toLowerCase()} to see it here.`,
                      }
                }
                table={
                  <DataTable
                    caption={m.label}
                    head={['Date', m.series === 'total' ? 'Total' : 'Value']}
                    rows={m.points.map((p) => [shortDate(p.date), fmt(p.value)])}
                  />
                }
              >
                <LineChart
                  label={`${m.label} over time`}
                  dates={m.points.map((p) => p.date)}
                  format={fmt}
                  series={[
                    { key: m.key, label: m.label, color: 1, values: m.points.map((p) => p.value) },
                  ]}
                  {...(m.target !== null
                    ? { reference: { value: m.target, label: `Target ${fmt(m.target)}` } }
                    : {})}
                />
              </ChartCard>
            );
          })}
        </div>
      )}

      {a.habits.map((h) => (
        <ChartCard
          key={h.habitId}
          title={`${h.title}: last 26 weeks`}
          description={`Streak ${h.currentStreak} ${h.currentStreak === 1 ? h.unit.slice(0, -1) : h.unit} · best ${h.longestStreak} · ${h.completionRate === null ? 'nothing due yet' : `${Math.round(h.completionRate * 100)}% of due check-ins done`}`}
          empty={
            h.days.every((d) => d.state === 'before_start' || d.state === 'future')
              ? {
                  title: 'This habit has not started yet',
                  body: 'Check-ins appear here from its start date.',
                }
              : null
          }
          table={
            <DataTable
              caption={`${h.title} by day`}
              head={['Date', 'State']}
              rows={h.days
                .filter((d) => d.state !== 'before_start' && d.state !== 'future')
                .reverse()
                .map((d) => [shortDate(d.date), d.state.replace('_', ' ')])}
            />
          }
        >
          <HabitHeatmap
            days={h.days}
            weekStartsOn={me.data?.preferences.weekStartsOn ?? 1}
            label={`${h.title} check-ins for the last 26 weeks`}
          />
        </ChartCard>
      ))}
    </div>
  );
}

export function WorkspaceAnalyticsPanel() {
  const [range, setRange] = useRange();
  const q = useQuery({
    queryKey: ['analytics', 'me', range],
    queryFn: () => analyticsApi.workspace(range),
  });
  const head = <RangePicker value={range} onChange={setRange} />;
  if (q.isPending)
    return (
      <div className="space-y-4">
        {head}
        <Loading />
      </div>
    );
  if (q.isError)
    return (
      <div className="space-y-4">
        {head}
        <FormError message={errorMessage(q.error)} />
      </div>
    );
  const w = q.data;
  if (!w.trackers.length)
    return (
      <div className="space-y-4">
        {head}
        <EmptyState title="No trackers yet">
          Create a tracker and your analytics will build up as you work.
        </EmptyState>
      </div>
    );
  return (
    <div className="space-y-6">
      {head}
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Tasks completed" value={String(w.summary.tasksCompleted)} />
        <StatTile label="Habit check-ins" value={String(w.summary.checkInsDone)} />
        <StatTile
          label="Time on tasks"
          value={formatMinutes(w.summary.taskMinutes)}
          hint="Actual minutes of completed tasks"
        />
        <StatTile
          label="Logged as minutes"
          value={formatMinutes(w.summary.loggedMinutes)}
          hint="Through minutes metrics; counted separately"
        />
        <StatTile
          label="Active days"
          value={`${w.summary.activeDays} of ${w.activity.days.length}`}
        />
      </section>
      <ActivityChart activity={w.activity} range={range} showCheckIns showLogs />
      <Card className="space-y-3 p-4" role="region" aria-label="By tracker">
        <h3 className="text-lg font-bold">By tracker</h3>
        <ul className="space-y-3">
          {w.trackers.map((t) => (
            <li key={t.id} className="space-y-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  to={`/app/trackers/${t.id}/analytics`}
                  className="min-w-0 truncate font-medium underline-offset-2 hover:underline"
                >
                  {t.title}
                </Link>
                <span className="text-muted-foreground tabular-nums">
                  {t.isEmpty ? 'Nothing to measure yet' : `${t.percent}%`}
                  {t.expectedPercent !== null &&
                    !t.isEmpty &&
                    ` · expected ${t.expectedPercent}%`}{' '}
                  · {t.tasksCompleted} done
                  {t.taskMinutes ? ` · ${formatMinutes(t.taskMinutes)} on tasks` : ''}
                  {t.loggedMinutes ? ` · ${formatMinutes(t.loggedMinutes)} logged` : ''}
                </span>
              </div>
              <ProgressBar
                percent={t.percent}
                expected={t.expectedPercent}
                label={`${t.title} progress`}
                className="h-1.5"
              />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
