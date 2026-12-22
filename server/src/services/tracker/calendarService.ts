/**
 * Calendar feed (Phase 6): tasks due in a date range across the actor's trackers (or one tracker),
 * and each habit's day states for the actor, judged by the schedule in force on each day.
 */
import { Types } from 'mongoose';
import {
  addDays,
  CALENDAR_MAX_DAYS,
  dayState,
  diffDays,
  isScheduled,
  todayIn,
  type CalendarData,
} from '@trackmate/shared';
import { Habit, Task, Tracker, TrackerMember, User, type HabitDoc } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { requireTrackerRole } from './access.js';
import { checkInMaps, habitWindow } from './trackingData.js';

type Day = CalendarData['habits'][number]['days'][number];

export async function calendar(
  actor: Actor,
  q: { from: string; to: string; trackerId?: string | undefined },
  now: Date,
): Promise<CalendarData> {
  if (diffDays(q.from, q.to) + 1 > CALENDAR_MAX_DAYS) {
    throw new AppError('VALIDATION_ERROR', 400, `At most ${CALENDAR_MAX_DAYS} days at a time.`, {
      to: [`At most ${CALENDAR_MAX_DAYS} days after from`],
    });
  }
  let trackerIds: Types.ObjectId[];
  if (q.trackerId) {
    const id = new Types.ObjectId(q.trackerId);
    await requireTrackerRole(actor, id, 'viewer');
    trackerIds = [id];
  } else {
    trackerIds = (
      await TrackerMember.find({ userId: actor.userId }).select('trackerId').lean()
    ).map((m) => m.trackerId);
  }
  const [trackers, tasks, habits, me] = await Promise.all([
    Tracker.find({ _id: { $in: trackerIds }, status: { $ne: 'archived' } })
      .select('title')
      .lean(),
    Task.find({
      trackerId: { $in: trackerIds },
      deletedAt: null,
      dueDate: { $gte: q.from, $lte: q.to },
    })
      .sort({ dueDate: 1, order: 1 })
      .limit(1000)
      .lean(),
    Habit.find({ trackerId: { $in: trackerIds }, archivedAt: null }).lean<HabitDoc[]>(),
    User.findById(actor.userId).select('preferences').lean(),
  ]);
  const titles = new Map(trackers.map((t) => [t._id.toHexString(), t.title]));
  const today = todayIn(actor.timezone, now);
  const weekStartsOn = (me?.preferences?.weekStartsOn === 7 ? 7 : 1) as 1 | 7;

  const shown = habits.filter((h) => titles.has(h.trackerId.toHexString()));
  const maps = await checkInMaps(
    shown.map((h) => h._id),
    [actor.userId],
  );
  const habitRows = await Promise.all(
    shown.map((h) => {
      const w = habitWindow(h, weekStartsOn);
      const checkIns = maps(h._id, actor.userId);
      const days: Day[] = [];
      for (let d = q.from; d <= q.to; d = addDays(d, 1)) {
        if (d > today) {
          if (isScheduled(w, d) && w.schedule.type !== 'times_per_week')
            days.push({ date: d, state: 'upcoming' });
          continue;
        }
        const s = dayState(w, checkIns, d, today);
        if (s === 'done' || s === 'skipped' || s === 'missed' || s === 'pending')
          days.push({ date: d, state: s });
      }
      return {
        habitId: h._id.toHexString(),
        trackerId: h.trackerId.toHexString(),
        trackerTitle: titles.get(h.trackerId.toHexString())!,
        title: h.title,
        days,
      };
    }),
  );

  return {
    from: q.from,
    to: q.to,
    today,
    tasks: tasks
      .filter((t) => titles.has(t.trackerId.toHexString()))
      .map((t) => ({
        id: t._id.toHexString(),
        trackerId: t.trackerId.toHexString(),
        trackerTitle: titles.get(t.trackerId.toHexString())!,
        milestoneId: t.milestoneId ? t.milestoneId.toHexString() : null,
        title: t.title,
        dueDate: t.dueDate!,
        status: t.status,
        priority: t.priority,
      })),
    habits: habitRows,
  };
}
