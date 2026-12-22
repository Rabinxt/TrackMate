import { todayIn, type Today } from '@trackmate/shared';
import { Task, Tracker, TrackerMember, type TaskDoc } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { toTaskDto } from '../../utils/dto.js';

/** Tasks due today or overdue across the actor's active trackers; "today" in the actor's timezone (D3). */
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
  const tasks = await Task.find({
    trackerId: { $in: trackers.map((t) => t._id) },
    deletedAt: null,
    status: { $nin: ['completed', 'skipped'] },
    dueDate: { $ne: null, $lte: today },
  })
    .sort({ dueDate: 1, order: 1 })
    .limit(200)
    .lean<TaskDoc[]>();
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
  };
}
