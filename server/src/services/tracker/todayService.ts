import { habitStats, isScheduled, todayIn, type Today } from '@trackmate/shared';
import {
  Habit,
  Task,
  Tracker,
  TrackerMember,
  User,
  type HabitDoc,
  type TaskDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { toTaskDto } from '../../utils/dto.js';
import { checkInMap, habitWindow } from './trackingData.js';

/**
 * Tasks due today or overdue, and habits due today, across the actor's active trackers.
 * "Today" is the actor's calendar day (D3); habit status uses the actor's own check-ins.
 */
export async function getToday(actor: Actor, now: Date): Promise<Today> {
  const today = todayIn(actor.timezone, now);
  const memberships = await TrackerMember.find({ userId: actor.userId }).select('trackerId').lean();
  const trackers = await Tracker.find({
    _id: { $in: memberships.map((m) => m.trackerId) },
    status: 'active',
  })
    .select('title')
    .lean();
  const titles = new Map(trackers.map((t) => [t._id.toHexString(), t.title]));
  const trackerIds = trackers.map((t) => t._id);

  const tasks = await Task.find({
    trackerId: { $in: trackerIds },
    deletedAt: null,
    status: { $nin: ['completed', 'skipped'] },
    dueDate: { $ne: null, $lte: today },
  })
    .sort({ dueDate: 1, order: 1 })
    .limit(200)
    .lean<TaskDoc[]>();

  const user = await User.findById(actor.userId).select('preferences').lean();
  const weekStartsOn = (user?.preferences?.weekStartsOn ?? 1) as 1 | 7;
  const habits = await Habit.find({ trackerId: { $in: trackerIds }, archivedAt: null })
    .sort({ order: 1 })
    .lean<HabitDoc[]>();
  const due = [];
  for (const h of habits) {
    const w = habitWindow(h, weekStartsOn);
    if (!isScheduled(w, today)) continue;
    const map = await checkInMap(h._id, actor.userId);
    const stats = habitStats(w, map, today);
    // A weekly habit whose target is already met this week isn't "due" today.
    if (
      stats.unit === 'weeks' &&
      stats.thisWeek &&
      stats.thisWeek.done >= stats.thisWeek.target &&
      !map.has(today)
    )
      continue;
    const status = map.get(today);
    due.push({
      habitId: h._id.toHexString(),
      title: h.title,
      tracker: {
        id: h.trackerId.toHexString(),
        title: titles.get(h.trackerId.toHexString()) ?? '',
      },
      status: status ?? ('pending' as const),
      target: h.target
        ? {
            metricKey: h.target.metricKey ?? '',
            value: h.target.value ?? 0,
            period: h.target.period ?? 'day',
          }
        : null,
      currentStreak: stats.currentStreak,
      unit: stats.unit,
    });
  }

  return {
    date: today,
    tasks: tasks.map((t) => ({
      task: toTaskDto(t),
      tracker: {
        id: t.trackerId.toHexString(),
        title: titles.get(t.trackerId.toHexString()) ?? '',
      },
      overdue: (t.dueDate ?? today) < today,
    })),
    habits: due,
  };
}
