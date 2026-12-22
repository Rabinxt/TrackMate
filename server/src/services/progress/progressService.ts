/**
 * Loads records → shared progress engine → caches the result (ARCHITECTURE §2.2).
 * The cache and daily snapshots are derived and can be rebuilt from tasks and milestones.
 */
import type { ClientSession, Types } from 'mongoose';
import {
  habitPeriodProgress,
  todayIn,
  trackerProgress,
  type TrackerProgress,
} from '@trackmate/shared';
import {
  Habit,
  Milestone,
  ProgressSnapshot,
  Task,
  Tracker,
  User,
  type HabitDoc,
  type MilestoneDoc,
  type TrackerDoc,
} from '../../models/index.js';
import { checkInMap, habitWindow, metricPoints, metricSummary } from '../tracker/trackingData.js';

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
 * Inputs for the habit and metric models. Tracker-level habit progress uses the owner's check-ins
 * and "today" (sharing arrives in Phase 9); metric totals include every member's records.
 */
async function trackingInputs(
  tracker: TrackerDoc,
  ctx: { today: string; weekStartsOn: 1 | 7 },
  session?: ClientSession,
) {
  const model = tracker.configuration.progress.model;
  if (model === 'habit') {
    const habits = await Habit.find({ trackerId: tracker._id, archivedAt: null })
      .session(session ?? null)
      .lean<HabitDoc[]>();
    const out = [];
    for (const h of habits) {
      const map = await checkInMap(h._id, tracker.ownerId, session);
      out.push({
        ...habitPeriodProgress(habitWindow(h, ctx.weekStartsOn), map, ctx.today),
        checkIns: map.size,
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
  // Sequential: inside a transaction the session must not run operations in parallel.
  const tasks = await Task.find({ trackerId: tracker._id, deletedAt: null })
    .select('status weight milestoneId')
    .session(session ?? null)
    .lean();
  const milestones = await Milestone.find({ trackerId: tracker._id })
    .sort({ order: 1, createdAt: 1 })
    .session(session ?? null)
    .lean<MilestoneDoc[]>();
  const ctx = await ownerContext(tracker, now, session);
  const today = ctx.today;
  const extra = await trackingInputs(tracker, ctx, session);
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
