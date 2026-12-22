/**
 * Shared helpers for habits and metrics: value validation and unit conversion, check-in maps,
 * metric summaries. Used by the habit/entry service and the progress service.
 */
import type { ClientSession, Types } from 'mongoose';
import {
  aggregateMetric,
  metricTargetProgress,
  type CheckInStatus,
  type EntryValue,
  type HabitSchedule,
  type HabitWindow,
  type Metric,
  type MetricPoint,
} from '@trackmate/shared';
import {
  Entry,
  type EntryDoc,
  type HabitDoc,
  type TrackerDoc,
  type TrackerMetric,
} from '../../models/index.js';
import { AppError } from '../../utils/appError.js';

export interface StoredValue {
  metric: string;
  num?: number;
  text?: string;
  bool?: boolean;
}

const invalid = (message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { values: [message] });

export const scaleOf = (m: Pick<TrackerMetric, 'kind'>) => (m.kind === 'currency' ? 100 : 1);

/** Validates API values against the tracker's metric definitions and converts to storage form. */
export function toStoredValues(
  values: EntryValue[],
  metrics: TrackerMetric[],
  allowed?: string[],
): StoredValue[] {
  const byKey = new Map(metrics.filter((m) => !m.archivedAt).map((m) => [m.key, m]));
  const seen = new Set<string>();
  return values.map(({ metric, value }) => {
    const def = byKey.get(metric);
    if (!def) throw invalid(`Unknown metric "${metric}".`);
    if (allowed && !allowed.includes(metric))
      throw invalid(`"${def.label}" is not recorded by this habit.`);
    if (seen.has(metric)) throw invalid(`"${def.label}" is recorded twice.`);
    seen.add(metric);
    switch (def.kind) {
      case 'text':
        if (typeof value !== 'string' || !value.trim())
          throw invalid(`"${def.label}" needs some text.`);
        return { metric, text: value.trim() };
      case 'boolean':
        if (typeof value !== 'boolean') throw invalid(`"${def.label}" must be yes or no.`);
        return { metric, bool: value };
      default: {
        if (typeof value !== 'number') throw invalid(`"${def.label}" must be a number.`);
        if (def.kind === 'count' && (!Number.isInteger(value) || value < 0))
          throw invalid(`"${def.label}" must be a whole number of 0 or more.`);
        if (def.kind === 'duration_minutes' && (value < 0 || value > 1440))
          throw invalid(`"${def.label}" must be between 0 and 1440 minutes.`);
        if (def.kind === 'rating_1_5' && (!Number.isInteger(value) || value < 1 || value > 5))
          throw invalid(`"${def.label}" must be a rating from 1 to 5.`);
        if (Math.abs(value) > 1e12) throw invalid(`"${def.label}" is too large.`);
        // Currency → whole minor units; other numbers keep two decimals.
        return {
          metric,
          num: def.kind === 'currency' ? Math.round(value * 100) : Math.round(value * 100) / 100,
        };
      }
    }
  });
}

/** Storage form → API display units. */
export function toDisplayValues(values: StoredValue[], metrics: TrackerMetric[]): EntryValue[] {
  const byKey = new Map(metrics.map((m) => [m.key, m]));
  return values.map((v) => {
    if (v.text !== undefined && v.text !== null) return { metric: v.metric, value: v.text };
    if (v.bool !== undefined && v.bool !== null) return { metric: v.metric, value: v.bool };
    const def = byKey.get(v.metric);
    return { metric: v.metric, value: (v.num ?? 0) / (def ? scaleOf(def) : 1) };
  });
}

type StoredSchedule = NonNullable<HabitDoc['schedule']>;
export const toSchedule = (s: StoredSchedule): HabitSchedule => ({
  type: s.type,
  weekdays: [...s.weekdays],
  timesPerWeek: s.timesPerWeek ?? null,
  intervalDays: s.intervalDays ?? null,
});

export function habitWindow(h: HabitDoc, weekStartsOn: 1 | 7): HabitWindow {
  return {
    schedule: toSchedule(h.schedule!),
    startDate: h.startDate,
    endDate: h.endDate ?? null,
    weekStartsOn,
    history: (h.scheduleHistory ?? []).map((v) => ({
      effectiveFrom: v.effectiveFrom,
      schedule: toSchedule(v.schedule!),
    })),
  };
}

/** date → status of one user's check-ins for a habit. */
export async function checkInMap(
  habitId: Types.ObjectId,
  userId: Types.ObjectId,
  session?: ClientSession,
): Promise<Map<string, CheckInStatus>> {
  const rows = await Entry.find({ kind: 'checkin', habitId, userId })
    .select('date status')
    .session(session ?? null)
    .lean();
  return new Map(rows.map((r) => [r.date, (r.status ?? 'done') as CheckInStatus]));
}

/**
 * Check-in maps for many habits and users in one query (instead of one query per pair, which
 * cost a database round trip each). Look up with `checkInKey(habitId, userId)`; missing pairs
 * are empty maps.
 */
export async function checkInMaps(
  habitIds: Types.ObjectId[],
  userIds: Types.ObjectId[],
  session?: ClientSession,
): Promise<(habitId: Types.ObjectId, userId: Types.ObjectId) => Map<string, CheckInStatus>> {
  const all = new Map<string, Map<string, CheckInStatus>>();
  if (habitIds.length && userIds.length) {
    const rows = await Entry.find({
      kind: 'checkin',
      habitId: { $in: habitIds },
      userId: { $in: userIds },
    })
      .select('habitId userId date status')
      .session(session ?? null)
      .lean();
    for (const r of rows) {
      const key = `${String(r.habitId)}|${String(r.userId)}`;
      let m = all.get(key);
      if (!m) all.set(key, (m = new Map()));
      m.set(r.date, (r.status ?? 'done') as CheckInStatus);
    }
  }
  return (habitId, userId) => all.get(`${String(habitId)}|${String(userId)}`) ?? new Map();
}

/**
 * Points for each metric from logs and *done* check-ins (all members' records count toward a
 * shared total). Returned in storage units.
 */
export async function metricPoints(
  trackerId: Types.ObjectId,
  session?: ClientSession,
): Promise<Map<string, MetricPoint[]>> {
  const rows = await Entry.find({
    trackerId,
    $or: [{ kind: 'log' }, { kind: 'checkin', status: 'done' }],
  })
    .select('date values')
    .sort({ date: 1, recordedAt: 1 })
    .session(session ?? null)
    .lean<EntryDoc[]>();
  const points = new Map<string, MetricPoint[]>();
  for (const r of rows) {
    for (const v of r.values) {
      if (typeof v.num !== 'number' || !v.metric) continue;
      points.set(v.metric, [...(points.get(v.metric) ?? []), { date: r.date, value: v.num }]);
    }
  }
  return points;
}

/** Current value and target progress of a metric, in display units. */
export function metricSummary(m: TrackerMetric, points: MetricPoint[] | undefined): Metric {
  const scale = scaleOf(m);
  const current = aggregateMetric(m.aggregation, points ?? []);
  const progress = m.target
    ? metricTargetProgress({
        current,
        target: m.target.value,
        direction: m.target.direction,
        baseline: m.baseline,
        firstValue: points?.[0]?.value ?? null,
        allowOverTarget: m.allowOverTarget,
      })
    : null;
  return {
    key: m.key,
    label: m.label,
    kind: m.kind,
    unit: m.unit,
    currency: m.currency,
    aggregation: m.aggregation,
    target: m.target ? { value: m.target.value / scale, direction: m.target.direction } : null,
    current: current === null ? null : Math.round((current / scale) * 100) / 100,
    progress,
  };
}

/** Live metrics of a tracker with totals and target progress (display units). */
export async function metricSummaries(tracker: Pick<TrackerDoc, '_id' | 'configuration'>) {
  const defs = (tracker.configuration.metrics ?? []).filter((m) => !m.archivedAt);
  if (!defs.length) return [];
  const points = await metricPoints(tracker._id);
  return defs.map((m) => metricSummary(m, points.get(m.key)));
}
