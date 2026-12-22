/**
 * Analytics (Phase 8). Every number is computed here from stored facts; nothing is estimated or
 * invented:
 * - progress over time: daily snapshots (written on every progress change), carried forward
 *   between writes and absent before the first one; expected progress from the engine's rule;
 * - activity: tasks by completion date (`completedOn`, the completer's calendar day), habit
 *   check-ins (done) and log entries by their date;
 * - time: `actualMinutes` of completed tasks, and minutes logged through duration metrics, kept
 *   as separate series so nothing is counted twice;
 * - metrics: per-day values in display units, running totals for `sum` metrics;
 * - habits: the viewer's check-ins, judged by the schedule in force on each day.
 */
import type { Types } from 'mongoose';
import {
  addDays,
  carryForward,
  cumulative,
  dateRange,
  dayState,
  diffDays,
  expectedProgress,
  groupByWeek,
  habitStats,
  todayIn,
  type AnalyticsRange,
  type TrackerAnalytics,
  type WorkspaceAnalytics,
} from '@trackmate/shared';
import {
  Entry,
  Habit,
  ProgressSnapshot,
  Task,
  Tracker,
  TrackerMember,
  User,
  type EntryDoc,
  type HabitDoc,
  type TaskDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { computeProgress } from '../progress/progressService.js';
import { requireTrackerRole } from '../tracker/access.js';
import { checkInMaps, habitWindow, metricPoints, scaleOf } from '../tracker/trackingData.js';

const RANGE_DAYS: Record<Exclude<AnalyticsRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};
const MAX_DAYS = 400;
const HEATMAP_WEEKS = 26;

async function weekStartsOn(userId: Types.ObjectId): Promise<1 | 7> {
  const u = await User.findById(userId).select('preferences').lean();
  return u?.preferences?.weekStartsOn === 7 ? 7 : 1;
}

function window(key: AnalyticsRange, today: string, start: string | null) {
  let from =
    key === 'all' ? (start ?? addDays(today, -29)) : addDays(today, -(RANGE_DAYS[key] - 1));
  if (diffDays(from, today) + 1 > MAX_DAYS) from = addDays(today, -(MAX_DAYS - 1));
  if (from > today) from = today;
  return { key, from, to: today, today };
}

const inRange = (d: string | null | undefined, from: string, to: string) =>
  !!d && d >= from && d <= to;

export async function trackerAnalytics(
  actor: Actor,
  trackerId: Types.ObjectId,
  rangeKey: AnalyticsRange,
  now: Date,
): Promise<TrackerAnalytics> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'viewer');
  const today = todayIn(actor.timezone, now);
  const range = window(rangeKey, today, tracker.startDate);
  const { from, to } = range;
  const [tasks, snapshots, entries, habits, { progress, milestones }, wso, allPoints] =
    await Promise.all([
      Task.find({ trackerId, deletedAt: null }).lean<TaskDoc[]>(),
      ProgressSnapshot.find({ trackerId, date: { $lte: to } })
        .sort({ date: 1 })
        .lean(),
      Entry.find({ trackerId, date: { $gte: from, $lte: to } }).lean<EntryDoc[]>(),
      Habit.find({ trackerId, archivedAt: null }).sort({ order: 1 }).lean<HabitDoc[]>(),
      computeProgress(tracker, now),
      weekStartsOn(actor.userId),
      metricPoints(trackerId),
    ]);

  // ------------------------------------------------ activity and time
  const completed = tasks.filter((t) => t.status === 'completed');
  const durationKeys = new Set(
    (tracker.configuration.metrics ?? [])
      .filter((m) => m.kind === 'duration_minutes')
      .map((m) => m.key),
  );
  const days = dateRange(from, to).map((date) => ({
    date,
    tasks: 0,
    checkIns: 0,
    logs: 0,
    taskMinutes: 0,
    loggedMinutes: 0,
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const t of completed) {
    const d = t.completedOn ? byDate.get(t.completedOn) : undefined;
    if (!d) continue;
    d.tasks += 1;
    d.taskMinutes += t.actualMinutes ?? 0;
  }
  for (const e of entries) {
    const d = byDate.get(e.date);
    if (!d) continue;
    if (e.kind === 'checkin') {
      if (e.status === 'done') d.checkIns += 1;
    } else d.logs += 1;
    if (e.kind === 'log' || e.status === 'done')
      for (const v of e.values)
        if (v.metric && durationKeys.has(v.metric) && typeof v.num === 'number')
          d.loggedMinutes += v.num;
  }
  const withDue = completed.filter((t) => t.dueDate && t.completedOn);
  const timed = completed.filter((t) => t.estimatedMinutes && t.actualMinutes);

  // ------------------------------------------------ progress over time
  const series = carryForward(
    snapshots.map((s) => ({ date: s.date, value: s.percent })),
    from,
    to,
  );
  const points = series.map((p) => ({
    date: p.date,
    percent: p.value,
    expected: expectedProgress(tracker.startDate, tracker.targetDate ?? null, p.date),
  }));

  // ------------------------------------------------ milestones
  const msProgress = new Map(progress.milestones.map((m) => [m.id, m]));
  const milestoneRows = milestones.map((m) => {
    const p = msProgress.get(m._id.toHexString());
    const status = p?.status ?? 'not_started';
    let completedOn: string | null = null;
    if (status === 'completed') {
      if (m.manuallyCompletedAt) completedOn = todayIn(actor.timezone, m.manuallyCompletedAt);
      else {
        const ds = completed
          .filter((t) => t.milestoneId?.equals(m._id) && t.completedOn)
          .map((t) => t.completedOn!);
        completedOn = ds.length ? ds.sort().at(-1)! : null;
      }
    }
    return {
      id: m._id.toHexString(),
      title: m.title,
      percent: p?.percent ?? 0,
      status,
      dueDate: m.dueDate ?? null,
      completedOn,
      onTime: completedOn && m.dueDate ? completedOn <= m.dueDate : null,
    };
  });

  // ------------------------------------------------ metrics (all members' entries, display units)
  const metrics = (tracker.configuration.metrics ?? [])
    .filter((m) => !m.archivedAt && m.kind !== 'text' && m.kind !== 'boolean')
    .map((m) => {
      const scale = scaleOf(m);
      const pts = (allPoints.get(m.key) ?? []).map((p) => ({
        date: p.date,
        value: p.value / scale,
      }));
      const isSum = m.aggregation === 'sum';
      let series: { date: string; value: number }[];
      if (isSum) {
        const perDay = new Map<string, number>();
        for (const p of pts) perDay.set(p.date, (perDay.get(p.date) ?? 0) + p.value);
        const before = [...perDay].filter(([d]) => d < from).reduce((s, [, v]) => s + v, 0);
        series = cumulative(
          [...perDay]
            .filter(([d]) => d >= from && d <= to)
            .map(([date, value]) => ({ date, value })),
          before,
        );
      } else {
        // The day's value: the last recorded that day (latest), or the day's own aggregate.
        const perDay = new Map<string, number[]>();
        for (const p of pts)
          if (p.date >= from && p.date <= to)
            perDay.set(p.date, [...(perDay.get(p.date) ?? []), p.value]);
        series = [...perDay].map(([date, vs]) => ({
          date,
          value:
            m.aggregation === 'max'
              ? Math.max(...vs)
              : m.aggregation === 'min'
                ? Math.min(...vs)
                : m.aggregation === 'avg'
                  ? Math.round((vs.reduce((s, v) => s + v, 0) / vs.length) * 100) / 100
                  : vs.at(-1)!,
        }));
      }
      return {
        key: m.key,
        label: m.label,
        kind: m.kind,
        unit: m.unit ?? null,
        currency: m.currency ?? null,
        aggregation: m.aggregation,
        series: isSum ? ('total' as const) : ('value' as const),
        target: m.target ? m.target.value / scale : null,
        points: series.sort((a, b) => (a.date < b.date ? -1 : 1)),
      };
    });

  // ------------------------------------------------ habits (the viewer's check-ins)
  const heatFrom = addDays(today, -(HEATMAP_WEEKS * 7 - 1));
  const maps = await checkInMaps(
    habits.map((h) => h._id),
    [actor.userId],
  );
  const habitRows = await Promise.all(
    habits.map((h) => {
      const w = habitWindow(h, wso);
      const map = maps(h._id, actor.userId);
      const s = habitStats(w, map, today);
      return {
        habitId: h._id.toHexString(),
        title: h.title,
        unit: s.unit,
        currentStreak: s.currentStreak,
        longestStreak: s.longestStreak,
        completionRate: s.completionRate,
        days: dateRange(heatFrom, today).map((date) => ({
          date,
          state: dayState(w, map, date, today),
        })),
      };
    }),
  );

  const activityDays = days.map(({ date, tasks: t, checkIns, logs }) => ({
    date,
    tasks: t,
    checkIns,
    logs,
  }));
  const minuteDays = days.map(({ date, taskMinutes, loggedMinutes }) => ({
    date,
    taskMinutes,
    loggedMinutes,
  }));
  return {
    range,
    summary: {
      tasksCompleted: days.reduce((s, d) => s + d.tasks, 0),
      tasksCompletedTotal: completed.length,
      onTimeRate: withDue.length
        ? Math.round(
            (withDue.filter((t) => t.completedOn! <= t.dueDate!).length / withDue.length) * 1000,
          ) / 10
        : null,
      taskMinutes: days.reduce((s, d) => s + d.taskMinutes, 0),
      loggedMinutes: days.reduce((s, d) => s + d.loggedMinutes, 0),
      checkInsDone: days.reduce((s, d) => s + d.checkIns, 0),
      activeDays: days.filter((d) => d.tasks + d.checkIns + d.logs > 0).length,
    },
    progress: { points, firstRecorded: snapshots[0]?.date ?? null },
    activity: {
      days: activityDays,
      weeks: groupByWeek(activityDays, ['tasks', 'checkIns', 'logs'], wso),
    },
    time: {
      days: minuteDays,
      weeks: groupByWeek(minuteDays, ['taskMinutes', 'loggedMinutes'], wso),
      estimates: {
        tasks: timed.length,
        estimated: timed.reduce((s, t) => s + (t.estimatedMinutes ?? 0), 0),
        actual: timed.reduce((s, t) => s + (t.actualMinutes ?? 0), 0),
      },
    },
    milestones: milestoneRows,
    metrics,
    habits: habitRows,
  };
}

/** Across every tracker the actor belongs to. */
export async function workspaceAnalytics(
  actor: Actor,
  rangeKey: AnalyticsRange,
  now: Date,
): Promise<WorkspaceAnalytics> {
  const today = todayIn(actor.timezone, now);
  const ids = (await TrackerMember.find({ userId: actor.userId }).select('trackerId').lean()).map(
    (m) => m.trackerId,
  );
  const trackers = await Tracker.find({ _id: { $in: ids }, status: { $ne: 'archived' } }).lean<
    TrackerDoc[]
  >();
  const earliest = trackers.map((t) => t.startDate).sort()[0] ?? null;
  const range = window(rangeKey, today, earliest);
  const { from, to } = range;
  const liveIds = trackers.map((t) => t._id);
  const [tasks, entries, wso] = await Promise.all([
    Task.find({
      trackerId: { $in: liveIds },
      deletedAt: null,
      status: 'completed',
      completedOn: { $gte: from, $lte: to },
    })
      .select('trackerId completedOn actualMinutes')
      .lean(),
    Entry.find({ trackerId: { $in: liveIds }, date: { $gte: from, $lte: to } })
      .select('trackerId kind status date values')
      .lean(),
    weekStartsOn(actor.userId),
  ]);
  // Minutes logged through duration metrics, per tracker: a separate figure from task time.
  const durationKeys = new Map(
    trackers.map((t) => [
      t._id.toHexString(),
      new Set(
        (t.configuration.metrics ?? [])
          .filter((m) => m.kind === 'duration_minutes')
          .map((m) => m.key),
      ),
    ]),
  );
  const loggedByTracker = new Map<string, number>();
  for (const e of entries) {
    if (e.kind === 'checkin' && e.status !== 'done') continue;
    const keys = durationKeys.get(e.trackerId.toHexString());
    if (!keys?.size) continue;
    for (const v of e.values ?? [])
      if (v.metric && keys.has(v.metric) && typeof v.num === 'number') {
        const k = e.trackerId.toHexString();
        loggedByTracker.set(k, (loggedByTracker.get(k) ?? 0) + v.num);
      }
  }
  const days = dateRange(from, to).map((date) => ({ date, tasks: 0, checkIns: 0, logs: 0 }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const t of tasks)
    if (inRange(t.completedOn, from, to)) byDate.get(t.completedOn!)!.tasks += 1;
  for (const e of entries) {
    const d = byDate.get(e.date);
    if (!d) continue;
    if (e.kind === 'checkin') {
      if (e.status === 'done') d.checkIns += 1;
    } else d.logs += 1;
  }
  const perTracker = new Map<string, { tasks: number; minutes: number }>();
  for (const t of tasks) {
    const k = t.trackerId.toHexString();
    const acc = perTracker.get(k) ?? { tasks: 0, minutes: 0 };
    acc.tasks += 1;
    acc.minutes += t.actualMinutes ?? 0;
    perTracker.set(k, acc);
  }
  return {
    range,
    summary: {
      tasksCompleted: tasks.length,
      checkInsDone: days.reduce((s, d) => s + d.checkIns, 0),
      taskMinutes: tasks.reduce((s, t) => s + (t.actualMinutes ?? 0), 0),
      loggedMinutes: [...loggedByTracker.values()].reduce((s, v) => s + v, 0),
      activeDays: days.filter((d) => d.tasks + d.checkIns + d.logs > 0).length,
    },
    activity: { days, weeks: groupByWeek(days, ['tasks', 'checkIns', 'logs'], wso) },
    trackers: trackers
      .map((t) => {
        const c = t.progressCache;
        const k = t._id.toHexString();
        return {
          id: k,
          title: t.title,
          category: t.category,
          percent: c?.percent ?? 0,
          expectedPercent: c?.expectedPercent ?? null,
          isEmpty: c?.isEmpty ?? true,
          tasksCompleted: perTracker.get(k)?.tasks ?? 0,
          taskMinutes: perTracker.get(k)?.minutes ?? 0,
          loggedMinutes: loggedByTracker.get(k) ?? 0,
        };
      })
      .sort((a, b) => b.tasksCompleted - a.tasksCompleted || a.title.localeCompare(b.title)),
  };
}
