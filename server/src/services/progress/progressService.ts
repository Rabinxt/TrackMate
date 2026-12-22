/**
 * Loads records → shared progress engine → caches the result (ARCHITECTURE §2.2).
 * The cache and daily snapshots are derived and can be rebuilt from tasks and milestones.
 */
import { readTogether } from '../../utils/transaction.js';
import type { ClientSession, Types } from 'mongoose';
import {
  habitPeriodProgress,
  todayIn,
  trackerProgress,
  type TrackerProgress,
} from '@trackmate/shared';
import {
  Habit,
  TrackerMember,
  Milestone,
  ProgressSnapshot,
  Task,
  Tracker,
  User,
  type HabitDoc,
  type MilestoneDoc,
  type TrackerDoc,
} from '../../models/index.js';
import { checkInMaps, habitWindow, metricPoints, metricSummary } from '../tracker/trackingData.js';

async function ownerContext(
  tracker: Pick<TrackerDoc, 'ownerId'>,
  now: Date,
  session?: ClientSession,
): Promise<{ today: string; weekStartsOn: 1 | 7 }> {
  const owner = await User.findById(tracker.ownerId)
    .select('timezone preferences')
    .session(session ?? null)
    .lean();
  return {
    today: todayIn(owner?.timezone ?? 'UTC', now),
    weekStartsOn: (owner?.preferences?.weekStartsOn ?? 1) as 1 | 7,
  };
}

/**
 * Inputs for the habit and metric models. Habit progress is pooled across everyone who can check
 * in (owner and editors; Phase 9): per habit, the done and due check-ins of each participant
 * (each judged by their own "today" and week start) are added up. With one participant this is
 * exactly their own progress. Metric totals include every member's records.
 */
/** Owner and editors (viewers can't check in), each with their own today and week start. */
export async function habitParticipants(
  tracker: Pick<TrackerDoc, '_id' | 'ownerId'>,
  ownerCtx: { today: string; weekStartsOn: 1 | 7 },
  now: Date,
  session?: ClientSession,
) {
  const members = await TrackerMember.find({
    trackerId: tracker._id,
    role: { $in: ['owner', 'editor'] },
  })
    .select('userId')
    .session(session ?? null)
    .lean();
  const users = await User.find({ _id: { $in: members.map((m) => m.userId) } })
    .select('timezone preferences')
    .session(session ?? null)
    .lean();
  const out = users.map((u) => ({
    userId: u._id,
    today: todayIn(u.timezone ?? 'UTC', now),
    weekStartsOn: (u.preferences?.weekStartsOn ?? 1) as 1 | 7,
  }));
  return out.length ? out : [{ userId: tracker.ownerId, ...ownerCtx }];
}

async function trackingInputs(
  tracker: TrackerDoc,
  ctx: { today: string; weekStartsOn: 1 | 7 },
  now: Date,
  session?: ClientSession,
) {
  const model = tracker.configuration.progress.model;
  if (model === 'habit') {
    const [habits, participants] = await readTogether(session, [
      () =>
        Habit.find({ trackerId: tracker._id, archivedAt: null })
          .session(session ?? null)
          .lean<HabitDoc[]>(),
      () => habitParticipants(tracker, ctx, now, session),
    ] as const);
    const maps = await checkInMaps(
      habits.map((h) => h._id),
      participants.map((p) => p.userId),
      session,
    );
    const out = [];
    for (const h of habits) {
      let done = 0;
      let total = 0;
      let checkIns = 0;
      for (const p of participants) {
        const map = maps(h._id, p.userId);
        const r = habitPeriodProgress(habitWindow(h, p.weekStartsOn), map, p.today);
        done += r.done;
        total += r.total;
        checkIns += map.size;
      }
      out.push({
        done,
        total,
        percent: total ? Math.min(100, Math.round((done / total) * 1000) / 10) : 0,
        checkIns,
      });
    }
    return { habits: out };
  }
  if (model === 'metric_target') {
    const def = (tracker.configuration.metrics ?? []).find(
      (m) => m.key === tracker.configuration.progress.metricKey,
    );
    if (!def) return { metric: { percent: null, current: null } };
    const summary = metricSummary(def, (await metricPoints(tracker._id, session)).get(def.key));
    return { metric: { percent: summary.progress, current: summary.current } };
  }
  return {};
}

/** Computes progress for a tracker without writing anything. */
export async function computeProgress(
  tracker: TrackerDoc,
  now: Date,
  session?: ClientSession,
): Promise<{ progress: TrackerProgress; milestones: MilestoneDoc[]; today: string }> {
  const [tasks, milestones, ctx] = await readTogether(session, [
    () =>
      Task.find({ trackerId: tracker._id, deletedAt: null })
        .select('status weight milestoneId')
        .session(session ?? null)
        .lean(),
    () =>
      Milestone.find({ trackerId: tracker._id })
        .sort({ order: 1, createdAt: 1 })
        .session(session ?? null)
        .lean<MilestoneDoc[]>(),
    () => ownerContext(tracker, now, session),
  ] as const);
  const today = ctx.today;
  const extra = await trackingInputs(tracker, ctx, now, session);
  const progress = trackerProgress({
    ...extra,
    model: tracker.configuration.progress.model,
    skipped: tracker.configuration.progress.skipped,
    tasks: tasks.map((t) => ({
      status: t.status,
      weight: t.weight,
      milestoneId: t.milestoneId?.toHexString() ?? null,
    })),
    milestones: milestones.map((m) => ({
      id: m._id.toHexString(),
      weight: m.weight,
      dueDate: m.dueDate ?? null,
      manuallyCompleted: m.manuallyCompletedAt !== null,
    })),
    planning: tracker.planning ? { generatedThrough: tracker.planning.generatedThrough } : null,
    startDate: tracker.startDate,
    targetDate: tracker.targetDate ?? null,
    today,
  });
  return { progress, milestones, today };
}

/** Recomputes after a progress-changing write: updates the cache and upserts today's snapshot. */
export async function refreshProgress(
  trackerId: Types.ObjectId,
  now: Date,
  session?: ClientSession,
): Promise<TrackerProgress> {
  const tracker = await Tracker.findById(trackerId)
    .session(session ?? null)
    .lean<TrackerDoc>();
  if (!tracker) throw new Error(`refreshProgress: tracker ${trackerId.toHexString()} not found`);
  const { progress, today } = await computeProgress(tracker, now, session);
  await Tracker.updateOne(
    { _id: trackerId },
    {
      progressCache: {
        percent: progress.percent,
        completed: progress.completed,
        eligible: progress.eligible,
        isEmpty: progress.isEmpty,
        expectedPercent: progress.expectedPercent,
        computedAt: now,
      },
    },
    { session },
  );
  await ProgressSnapshot.updateOne(
    { trackerId, date: today },
    { percent: progress.percent, completed: progress.completed, eligible: progress.eligible },
    { upsert: true, session },
  );
  return progress;
}

export const summary = (p: TrackerProgress) => ({
  percent: p.percent,
  completed: p.completed,
  eligible: p.eligible,
  isEmpty: p.isEmpty,
  expectedPercent: p.expectedPercent,
});
