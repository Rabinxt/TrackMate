/**
 * Manual habit and metric setup (Phase 5b). Metric keys and kinds never change once created;
 * metrics are archived, not deleted, so recorded history keeps its meaning (DATABASE §2.4).
 */
import type { Types } from 'mongoose';
import type { z } from 'zod';
import {
  todayIn,
  type CalendarDate,
  type HabitSchedule,
  type ScheduleVersion,
  type Habit as HabitDto,
  type HabitCreate,
  type HabitUpdateSchema,
  type Metric,
  type MetricCreate,
  type MetricUpdateSchema,
} from '@trackmate/shared';
import {
  Habit,
  Tracker,
  type HabitDoc,
  type TrackerDoc,
  type TrackerMetric,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { toHabitDto } from '../../utils/dto.js';
import { withTransaction } from '../../utils/transaction.js';
import { refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';
import { metricPoints, metricSummary, toSchedule } from './trackingData.js';

const invalid = (field: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { [field]: [message] });
const DEFAULT_AGGREGATION: Record<MetricCreate['kind'], TrackerMetric['aggregation']> = {
  number: 'latest',
  count: 'sum',
  duration_minutes: 'sum',
  currency: 'sum',
  rating_1_5: 'avg',
  boolean: 'none',
  text: 'none',
};

function slug(label: string): string {
  const s = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return /^[a-z]/.test(s) ? s : `m_${s || 'metric'}`.slice(0, 36);
}

const liveMetrics = (t: TrackerDoc) => (t.configuration.metrics ?? []).filter((m) => !m.archivedAt);

// ---------------------------------------------------------------- metrics

export async function createMetric(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: MetricCreate,
  now: Date,
): Promise<Metric> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'owner');
  const existing = tracker.configuration.metrics ?? [];
  if (liveMetrics(tracker).length >= 20)
    throw invalid('key', 'A tracker can have at most 20 metrics.');
  let key = input.key ?? slug(input.label);
  if (input.key && existing.some((m) => m.key === key))
    throw invalid('key', 'This key is already used.');
  for (let i = 2; existing.some((m) => m.key === key); i++) key = `${slug(input.label)}_${i}`;
  if (input.kind === 'currency' && !input.currency) throw invalid('currency', 'Choose a currency.');
  if ((input.kind === 'text' || input.kind === 'boolean') && input.target)
    throw invalid('target', 'Text and yes/no metrics cannot have a target.');
  const scale = input.kind === 'currency' ? 100 : 1;
  const metric: TrackerMetric = {
    key,
    label: input.label,
    kind: input.kind,
    unit: input.kind === 'currency' ? null : input.unit,
    currency: input.kind === 'currency' ? input.currency : null,
    aggregation: input.aggregation ?? DEFAULT_AGGREGATION[input.kind],
    target: input.target
      ? { value: Math.round(input.target.value * scale), direction: input.target.direction }
      : null,
    baseline: input.baseline === null ? null : Math.round(input.baseline * scale),
    allowOverTarget: false,
    archivedAt: null,
  };
  await Tracker.updateOne(
    { _id: trackerId },
    { $push: { 'configuration.metrics': metric }, $set: { 'configuration.modules.metrics': true } },
  );
  await logActivity({
    userId: actor.userId,
    trackerId,
    action: 'metric.created',
    description: `Started tracking "${input.label}"`,
  });
  await refreshProgress(trackerId, now);
  return metricSummary(metric, undefined);
}

export async function updateMetric(
  actor: Actor,
  trackerId: Types.ObjectId,
  key: string,
  input: z.infer<typeof MetricUpdateSchema>,
  now: Date,
): Promise<Metric> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'owner');
  const def = liveMetrics(tracker).find((m) => m.key === key);
  if (!def) throw new AppError('NOT_FOUND', 404, 'Metric not found.');
  if ((def.kind === 'text' || def.kind === 'boolean') && input.target)
    throw invalid('target', 'Text and yes/no metrics cannot have a target.');
  const scale = def.kind === 'currency' ? 100 : 1;
  const set: Record<string, unknown> = {};
  if (input.label !== undefined) set['configuration.metrics.$.label'] = input.label;
  if (input.unit !== undefined && def.kind !== 'currency')
    set['configuration.metrics.$.unit'] = input.unit;
  if (input.target !== undefined) {
    set['configuration.metrics.$.target'] = input.target
      ? { value: Math.round(input.target.value * scale), direction: input.target.direction }
      : null;
  }
  if (input.baseline !== undefined)
    set['configuration.metrics.$.baseline'] =
      input.baseline === null ? null : Math.round(input.baseline * scale);
  if (
    input.target === null &&
    tracker.configuration.progress.model === 'metric_target' &&
    tracker.configuration.progress.metricKey === key
  ) {
    throw new AppError(
      'CONFLICT',
      409,
      'This metric drives the tracker progress; choose another progress setting first.',
    );
  }
  await Tracker.updateOne({ _id: trackerId, 'configuration.metrics.key': key }, { $set: set });
  await refreshProgress(trackerId, now);
  const updated = await Tracker.findById(trackerId).lean<TrackerDoc>();
  const m = updated!.configuration.metrics.find((x) => x.key === key)!;
  return metricSummary(m, (await metricPoints(trackerId)).get(key));
}

export async function archiveMetric(
  actor: Actor,
  trackerId: Types.ObjectId,
  key: string,
  now: Date,
): Promise<void> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'owner');
  const def = liveMetrics(tracker).find((m) => m.key === key);
  if (!def) throw new AppError('NOT_FOUND', 404, 'Metric not found.');
  if (
    tracker.configuration.progress.model === 'metric_target' &&
    tracker.configuration.progress.metricKey === key
  ) {
    throw new AppError(
      'CONFLICT',
      409,
      'This metric drives the tracker progress; choose another progress setting first.',
    );
  }
  const usedBy = await Habit.findOne({ trackerId, archivedAt: null, metricKeys: key })
    .select('title')
    .lean();
  if (usedBy)
    throw new AppError(
      'CONFLICT',
      409,
      `"${usedBy.title}" records this metric; remove it from the habit first.`,
    );
  await Tracker.updateOne(
    { _id: trackerId, 'configuration.metrics.key': key },
    { $set: { 'configuration.metrics.$.archivedAt': now } },
  );
}

// ---------------------------------------------------------------- habits

function assertHabitMetrics(
  tracker: TrackerDoc,
  metricKeys: string[],
  target: HabitCreate['target'],
): void {
  const keys = new Set(liveMetrics(tracker).map((m) => m.key));
  for (const k of metricKeys)
    if (!keys.has(k)) throw invalid('metricKeys', `Unknown metric "${k}".`);
  if (target && !metricKeys.includes(target.metricKey))
    throw invalid('target', 'The target must use one of the habit’s metrics.');
}

export async function createHabit(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: HabitCreate,
  now: Date,
): Promise<HabitDto> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'editor');
  assertHabitMetrics(tracker, input.metricKeys, input.target);
  const today = todayIn(actor.timezone, now);
  const startDate = input.startDate ?? (today > tracker.startDate ? today : tracker.startDate);
  const endDate = input.endDate === undefined ? (tracker.targetDate ?? null) : input.endDate;
  if (input.startDate && input.startDate < tracker.startDate)
    throw invalid('startDate', 'A habit cannot start before its tracker.');
  if (endDate && endDate < startDate)
    throw invalid('endDate', 'The end date must be after the start date.');
  if ((await Habit.countDocuments({ trackerId, archivedAt: null })) >= 10)
    throw invalid('title', 'A tracker can have at most 10 habits.');
  const order = await Habit.countDocuments({ trackerId });
  const id = await withTransaction(async (session) => {
    const [doc] = await Habit.create(
      [
        {
          trackerId,
          title: input.title,
          description: input.description,
          schedule: input.schedule,
          startDate,
          endDate,
          metricKeys: input.metricKeys,
          target: input.target,
          order,
        },
      ],
      { session },
    );
    await Tracker.updateOne(
      { _id: trackerId },
      { $set: { 'configuration.modules.habits': true } },
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'habit.created',
        entity: { type: 'habit', id: doc!._id },
        description: `Added habit "${input.title}"`,
      },
      session,
    );
    await refreshProgress(trackerId, now, session);
    return doc!._id;
  });
  return toHabitDto((await Habit.findById(id).lean<HabitDoc>())!);
}

async function loadHabitForEdit(actor: Actor, habitId: Types.ObjectId) {
  const habit = await Habit.findOne({ _id: habitId, archivedAt: null }).lean<HabitDoc>();
  if (!habit) throw new AppError('NOT_FOUND', 404, 'Habit not found.');
  try {
    return { habit, ...(await requireTrackerRole(actor, habit.trackerId, 'editor')) };
  } catch (err) {
    if ((err as AppError).status === 404) throw new AppError('NOT_FOUND', 404, 'Habit not found.');
    throw err;
  }
}

const sameSchedule = (a: HabitSchedule, b: HabitSchedule) =>
  a.type === b.type &&
  a.weekdays.join() === b.weekdays.join() &&
  a.timesPerWeek === b.timesPerWeek &&
  a.intervalDays === b.intervalDays;

/**
 * The schedule versions after changing to `next` on `effectiveFrom` (the editor's today), or null
 * when nothing changes. The change applies from that day: earlier days keep the schedule in force
 * then. Before the habit starts there is no past to keep, so the schedule is simply replaced; a
 * second change on the same day replaces that day's version; changing back drops the extra version.
 */
export function nextScheduleHistory(
  habit: Pick<HabitDoc, 'schedule' | 'scheduleHistory' | 'startDate'>,
  next: HabitSchedule,
  effectiveFrom: CalendarDate,
): ScheduleVersion[] | null {
  const current = toSchedule(habit.schedule!);
  if (sameSchedule(current, next)) return null;
  if (effectiveFrom <= habit.startDate) return [];
  const history: ScheduleVersion[] = (habit.scheduleHistory ?? []).length
    ? habit.scheduleHistory.map((v) => ({
        effectiveFrom: v.effectiveFrom,
        schedule: toSchedule(v.schedule!),
      }))
    : [{ effectiveFrom: habit.startDate, schedule: current }];
  if (history.at(-1)!.effectiveFrom === effectiveFrom) history.pop();
  const prev = history.at(-1);
  if (prev && sameSchedule(prev.schedule, next)) return history.length === 1 ? [] : history;
  history.push({ effectiveFrom, schedule: next });
  return history;
}

/** A schedule change applies from today (editor's timezone); past days keep their schedule. */
export async function updateHabit(
  actor: Actor,
  habitId: Types.ObjectId,
  input: z.infer<typeof HabitUpdateSchema>,
  now: Date,
): Promise<HabitDto> {
  const { habit, tracker } = await loadHabitForEdit(actor, habitId);
  const metricKeys = input.metricKeys ?? habit.metricKeys;
  const target =
    input.target !== undefined ? input.target : (habit.target as HabitCreate['target']);
  assertHabitMetrics(tracker, metricKeys, target);
  if (input.endDate && input.endDate < habit.startDate)
    throw invalid('endDate', 'The end date must be after the start date.');
  const set: Record<string, unknown> = { ...input };
  if (input.schedule) {
    const effectiveFrom = todayIn(actor.timezone, now);
    const scheduleHistory = nextScheduleHistory(habit, input.schedule, effectiveFrom);
    if (scheduleHistory === null)
      delete set.schedule; // unchanged
    else set.scheduleHistory = scheduleHistory;
  }
  await withTransaction(async (session) => {
    await Habit.updateOne({ _id: habitId }, { $set: set }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId: habit.trackerId,
        action: 'habit.updated',
        entity: { type: 'habit', id: habitId },
        description: `Updated habit "${input.title ?? habit.title}"`,
      },
      session,
    );
    await refreshProgress(habit.trackerId, now, session);
  });
  return toHabitDto((await Habit.findById(habitId).lean<HabitDoc>())!);
}

/** Archived habits disappear from views and progress; their check-ins are kept. */
export async function archiveHabit(
  actor: Actor,
  habitId: Types.ObjectId,
  now: Date,
): Promise<void> {
  const { habit, tracker } = await loadHabitForEdit(actor, habitId);
  const remaining = await Habit.countDocuments({
    trackerId: habit.trackerId,
    archivedAt: null,
    _id: { $ne: habitId },
  });
  if (tracker.configuration.progress.model === 'habit' && remaining === 0) {
    throw new AppError(
      'CONFLICT',
      409,
      'Progress is based on habits; choose another progress setting before archiving the last one.',
    );
  }
  await withTransaction(async (session) => {
    await Habit.updateOne({ _id: habitId }, { $set: { archivedAt: now } }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId: habit.trackerId,
        action: 'habit.archived',
        entity: { type: 'habit', id: habitId },
        description: `Archived habit "${habit.title}"`,
      },
      session,
    );
    await refreshProgress(habit.trackerId, now, session);
  });
}
