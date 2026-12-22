/**
 * Habit check-ins, habit stats and metric entries (DATABASE §2.9–2.10, ARCHITECTURE §2.3).
 * "Today" is always the acting user's calendar day (D3); future dates are refused.
 */
import type { Types } from 'mongoose';
import type { z } from 'zod';
import {
  addDays,
  dayState,
  habitStats,
  isScheduled,
  todayIn,
  type CheckInUpsert,
  type Entry as EntryDto,
  type EntryCreate,
  type EntryListQuerySchema,
  type EntryUpdateSchema,
  type HabitStatsDto,
} from '@trackmate/shared';
import {
  Entry,
  Habit,
  Task,
  User,
  type EntryDoc,
  type HabitDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { decodeCursor, page } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/transaction.js';
import { refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';
import {
  checkInMap,
  habitWindow,
  toDisplayValues,
  toStoredValues,
  type StoredValue,
} from './trackingData.js';

const habitNotFound = () => new AppError('NOT_FOUND', 404, 'Habit not found.');
const entryNotFound = () => new AppError('NOT_FOUND', 404, 'Entry not found.');
const invalidDate = (message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { date: [message] });

async function weekStartsOn(userId: Types.ObjectId): Promise<1 | 7> {
  const u = await User.findById(userId).select('preferences').lean();
  return (u?.preferences?.weekStartsOn ?? 1) as 1 | 7;
}

async function loadHabit(actor: Actor, habitId: Types.ObjectId, min: 'viewer' | 'editor') {
  const habit = await Habit.findOne({ _id: habitId, archivedAt: null }).lean<HabitDoc>();
  if (!habit) throw habitNotFound();
  try {
    const access = await requireTrackerRole(actor, habit.trackerId, min);
    return { habit, ...access };
  } catch (err) {
    if ((err as AppError).status === 404) throw habitNotFound();
    throw err;
  }
}

export function toEntryDto(e: EntryDoc, tracker: Pick<TrackerDoc, 'configuration'>): EntryDto {
  return {
    id: e._id.toHexString(),
    trackerId: e.trackerId.toHexString(),
    kind: e.kind,
    habitId: e.habitId ? e.habitId.toHexString() : null,
    taskId: e.taskId ? e.taskId.toHexString() : null,
    date: e.date,
    status: (e.status ?? null) as EntryDto['status'],
    values: toDisplayValues(e.values as StoredValue[], tracker.configuration.metrics ?? []),
    note: e.note,
    userId: e.userId.toHexString(),
    recordedAt: e.recordedAt.toISOString(),
  };
}

// ---------------------------------------------------------------- check-ins

/** Idempotent upsert of the actor's check-in for one day. */
export async function upsertCheckIn(
  actor: Actor,
  habitId: Types.ObjectId,
  date: string,
  input: CheckInUpsert,
  now: Date,
): Promise<EntryDto> {
  const { habit, tracker } = await loadHabit(actor, habitId, 'editor');
  const today = todayIn(actor.timezone, now);
  if (date > today) throw invalidDate("You can't check in for a day that hasn't happened yet.");
  if (date < habit.startDate) throw invalidDate('This habit had not started on that day.');
  if (habit.endDate && date > habit.endDate)
    throw invalidDate('This habit had already ended on that day.');
  if (!isScheduled(habitWindow(habit, 1), date)) {
    throw new AppError('INVALID_STATE', 422, 'This habit is not scheduled on that day.', {
      date: ['Not a scheduled day'],
    });
  }
  // Skips carry no values; done check-ins may record the habit's metrics.
  const values =
    input.status === 'done'
      ? toStoredValues(input.values, tracker.configuration.metrics ?? [], habit.metricKeys)
      : [];

  await withTransaction(async (session) => {
    await Entry.updateOne(
      { kind: 'checkin', habitId, userId: actor.userId, date },
      {
        $set: { status: input.status, values, note: input.note, recordedAt: now },
        $setOnInsert: {
          trackerId: habit.trackerId,
          kind: 'checkin',
          habitId,
          userId: actor.userId,
          date,
        },
      },
      { upsert: true, session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId: habit.trackerId,
        action: 'checkin.recorded',
        entity: { type: 'habit', id: habitId },
        description: `${input.status === 'done' ? 'Checked in' : 'Skipped'} "${habit.title}" for ${date}`,
        metadata: { date, status: input.status },
      },
      session,
    );
    await refreshProgress(habit.trackerId, now, session);
  });
  const doc = await Entry.findOne({
    kind: 'checkin',
    habitId,
    userId: actor.userId,
    date,
  }).lean<EntryDoc>();
  return toEntryDto(doc!, tracker);
}

export async function deleteCheckIn(
  actor: Actor,
  habitId: Types.ObjectId,
  date: string,
  now: Date,
): Promise<void> {
  const { habit } = await loadHabit(actor, habitId, 'editor');
  await withTransaction(async (session) => {
    const res = await Entry.deleteOne(
      { kind: 'checkin', habitId, userId: actor.userId, date },
      { session },
    );
    if (res.deletedCount === 0) throw new AppError('NOT_FOUND', 404, 'No check-in for that day.');
    await refreshProgress(habit.trackerId, now, session);
  });
}

export async function listCheckIns(
  actor: Actor,
  habitId: Types.ObjectId,
  range: { from?: string; to?: string },
): Promise<EntryDto[]> {
  const { tracker } = await loadHabit(actor, habitId, 'viewer');
  const filter: Record<string, unknown> = { kind: 'checkin', habitId, userId: actor.userId };
  if (range.from || range.to)
    filter.date = {
      ...(range.from ? { $gte: range.from } : {}),
      ...(range.to ? { $lte: range.to } : {}),
    };
  const rows = await Entry.find(filter).sort({ date: 1 }).limit(400).lean<EntryDoc[]>();
  return rows.map((r) => toEntryDto(r, tracker));
}

/** Streaks and the last 12 weeks, from the viewer's own check-ins in the viewer's timezone. */
export async function getHabitStats(
  actor: Actor,
  habitId: Types.ObjectId,
  now: Date,
): Promise<HabitStatsDto> {
  const { habit, tracker } = await loadHabit(actor, habitId, 'viewer');
  const today = todayIn(actor.timezone, now);
  const w = habitWindow(habit, await weekStartsOn(actor.userId));
  const map = await checkInMap(habitId, actor.userId);
  const stats = habitStats(w, map, today);
  const todayDoc = await Entry.findOne({
    kind: 'checkin',
    habitId,
    userId: actor.userId,
    date: today,
  }).lean<EntryDoc>();
  const days = [];
  for (let d = addDays(today, -83); d <= today; d = addDays(d, 1))
    days.push({ date: d, state: dayState(w, map, d, today) });
  return {
    habitId: habitId.toHexString(),
    today,
    unit: stats.unit,
    currentStreak: stats.currentStreak,
    longestStreak: stats.longestStreak,
    completionRate: stats.completionRate,
    done: stats.done,
    skipped: stats.skipped,
    missed: stats.missed,
    todayScheduled: stats.today.scheduled,
    todayStatus: stats.today.status,
    todayCheckIn: todayDoc ? toEntryDto(todayDoc, tracker) : null,
    thisWeek: stats.thisWeek,
    days,
  };
}

// ---------------------------------------------------------------- metric entries (logs)

export async function createEntry(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: EntryCreate,
  now: Date,
): Promise<EntryDto> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'editor');
  const today = todayIn(actor.timezone, now);
  if (input.date > today) throw invalidDate("You can't log a day that hasn't happened yet.");
  if (input.date < tracker.startDate) throw invalidDate('That day is before this tracker started.');
  if (input.taskId && !(await Task.exists({ _id: input.taskId, trackerId, deletedAt: null }))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown task.', {
      taskId: ['Not a task of this tracker'],
    });
  }
  const values = toStoredValues(input.values, tracker.configuration.metrics ?? []);
  const id = await withTransaction(async (session) => {
    const [doc] = await Entry.create(
      [
        {
          trackerId,
          userId: actor.userId,
          kind: 'log',
          taskId: input.taskId,
          date: input.date,
          values,
          note: input.note,
          recordedAt: now,
        },
      ],
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'entry.recorded',
        entity: { type: 'entry', id: doc!._id },
        description: `Logged values for ${input.date}`,
      },
      session,
    );
    await refreshProgress(trackerId, now, session);
    return doc!._id;
  });
  return toEntryDto((await Entry.findById(id).lean<EntryDoc>())!, tracker);
}

export async function listEntries(
  actor: Actor,
  trackerId: Types.ObjectId,
  q: z.infer<typeof EntryListQuerySchema>,
) {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'viewer');
  const filter: Record<string, unknown> = { trackerId };
  if (q.kind) filter.kind = q.kind;
  if (q.metric) filter['values.metric'] = q.metric;
  if (q.from || q.to)
    filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  const offset = decodeCursor(q.cursor);
  const rows = await Entry.find(filter)
    .sort({ date: -1, recordedAt: -1 })
    .skip(offset)
    .limit(q.limit + 1)
    .lean<EntryDoc[]>();
  return page(
    rows.map((r) => toEntryDto(r, tracker)),
    offset,
    q.limit,
  );
}

/** Authors edit their own entries; the owner can edit any. Check-ins change through their own route. */
async function loadOwnEntry(actor: Actor, entryId: Types.ObjectId) {
  const entry = await Entry.findOne({ _id: entryId, kind: 'log' }).lean<EntryDoc>();
  if (!entry) throw entryNotFound();
  let access;
  try {
    access = await requireTrackerRole(actor, entry.trackerId, 'editor');
  } catch (err) {
    if ((err as AppError).status === 404) throw entryNotFound();
    throw err;
  }
  if (access.role !== 'owner' && !entry.userId.equals(actor.userId)) {
    throw new AppError('FORBIDDEN', 403, 'You can only change your own entries.');
  }
  return { entry, tracker: access.tracker };
}

export async function updateEntry(
  actor: Actor,
  entryId: Types.ObjectId,
  input: z.infer<typeof EntryUpdateSchema>,
  now: Date,
): Promise<EntryDto> {
  const { entry, tracker } = await loadOwnEntry(actor, entryId);
  const set: Record<string, unknown> = {};
  if (input.date !== undefined) {
    if (input.date > todayIn(actor.timezone, now))
      throw invalidDate("You can't log a day that hasn't happened yet.");
    if (input.date < tracker.startDate)
      throw invalidDate('That day is before this tracker started.');
    set.date = input.date;
  }
  if (input.values) set.values = toStoredValues(input.values, tracker.configuration.metrics ?? []);
  if (input.note !== undefined) set.note = input.note;
  await withTransaction(async (session) => {
    await Entry.updateOne({ _id: entryId }, { $set: set }, { session });
    await refreshProgress(entry.trackerId, now, session);
  });
  return toEntryDto((await Entry.findById(entryId).lean<EntryDoc>())!, tracker);
}

export async function deleteEntry(actor: Actor, entryId: Types.ObjectId, now: Date): Promise<void> {
  const { entry } = await loadOwnEntry(actor, entryId);
  await withTransaction(async (session) => {
    await Entry.deleteOne({ _id: entryId }, { session });
    await refreshProgress(entry.trackerId, now, session);
  });
}
