import type { Types } from 'mongoose';
import type { z } from 'zod';
import {
  CATEGORY_PRESETS,
  nextBatchState,
  todayIn,
  type TrackerCreateInput,
  type TrackerDetail,
  type TrackerUpdateInput,
  type TrackerListQuerySchema,
  type Tracker as TrackerDto,
} from '@trackmate/shared';
import {
  ActivityLog,
  AiProposal,
  Entry,
  Habit,
  Milestone,
  Note,
  ProgressSnapshot,
  Section,
  Task,
  Tracker,
  TrackerMember,
  type HabitDoc,
  type SectionDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { toHabitDto, toMilestoneDto, toSectionDto, toTrackerDto } from '../../utils/dto.js';
import { decodeCursor, page } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/transaction.js';
import { computeProgress, refreshProgress, summary } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';
import { metricPoints, metricSummary } from './trackingData.js';

export async function createTracker(
  actor: Actor,
  input: TrackerCreateInput,
  now: Date,
): Promise<TrackerDto> {
  const preset = CATEGORY_PRESETS[input.category];
  const trackerId = await withTransaction(async (session) => {
    const [tracker] = await Tracker.create(
      [
        {
          ownerId: actor.userId,
          title: input.title,
          description: input.description,
          goal: input.goal,
          category: input.category,
          startDate: input.startDate,
          targetDate: input.targetDate,
          configuration: {
            progress: { model: preset.progress.model, skipped: preset.progress.skipped },
          },
        },
      ],
      { session },
    );
    const id = tracker!._id;
    // The owner has a membership row too, so every access check is one lookup.
    await TrackerMember.create([{ trackerId: id, userId: actor.userId, role: 'owner' }], {
      session,
    });
    await logActivity(
      {
        userId: actor.userId,
        trackerId: id,
        action: 'tracker.created',
        entity: { type: 'tracker', id },
        description: `Created tracker "${input.title}"`,
      },
      session,
    );
    await refreshProgress(id, now, session);
    return id;
  });
  const tracker = await Tracker.findById(trackerId).lean<TrackerDoc>();
  return toTrackerDto(tracker!, 'owner');
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listTrackers(actor: Actor, q: z.infer<typeof TrackerListQuerySchema>) {
  const memberFilter: Record<string, unknown> = { userId: actor.userId };
  if (q.scope === 'mine') memberFilter.role = 'owner';
  if (q.scope === 'shared') memberFilter.role = { $ne: 'owner' };
  const memberships = await TrackerMember.find(memberFilter).lean();
  const roles = new Map(memberships.map((m) => [m.trackerId.toHexString(), m.role]));
  const filter: Record<string, unknown> = { _id: { $in: memberships.map((m) => m.trackerId) } };
  if (q.status) filter.status = q.status;
  else filter.status = { $ne: 'archived' };
  if (q.category) filter.category = q.category;
  if (q.q) filter.title = { $regex: escapeRegex(q.q), $options: 'i' };
  const sort: Record<string, 1 | -1> =
    q.sort === 'title'
      ? { title: 1, _id: 1 }
      : q.sort === 'deadline'
        ? { targetDate: 1, _id: 1 }
        : q.sort === 'progress'
          ? { 'progressCache.percent': -1, _id: 1 }
          : { updatedAt: -1, _id: 1 };
  const offset = decodeCursor(q.cursor);
  const docs = await Tracker.find(filter)
    .sort(sort)
    .skip(offset)
    .limit(q.limit + 1)
    .lean<TrackerDoc[]>();
  return page(
    docs.map((t) => toTrackerDto(t, roles.get(t._id.toHexString()) ?? 'viewer')),
    offset,
    q.limit,
  );
}

export async function getTrackerDetail(
  actor: Actor,
  trackerId: Types.ObjectId,
  now: Date,
): Promise<TrackerDetail> {
  const { tracker, role } = await requireTrackerRole(actor, trackerId, 'viewer');
  const [{ progress, milestones }, sections, habits] = await Promise.all([
    computeProgress(tracker, now),
    Section.find({ trackerId }).sort({ order: 1, createdAt: 1 }).lean<SectionDoc[]>(),
    Habit.find({ trackerId, archivedAt: null }).sort({ order: 1 }).lean<HabitDoc[]>(),
  ]);
  const byId = new Map(progress.milestones.map((p) => [p.id, p]));
  return {
    tracker: toTrackerDto(tracker, role, summary(progress)),
    sections: sections.map(toSectionDto),
    milestones: milestones.map((m) => toMilestoneDto(m, byId.get(m._id.toHexString())!)),
    habits: habits.map(toHabitDto),
    metrics: await metricSummaries(tracker),
    plannedThrough: tracker.planning?.generatedThrough ?? null,
    nextBatch: tracker.planning
      ? nextBatchState(
          tracker.planning.generatedThrough,
          tracker.targetDate ?? null,
          todayIn(actor.timezone, now),
        )
      : null,
    source: tracker.source?.kind ?? 'manual',
  };
}

export async function updateTracker(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: TrackerUpdateInput,
  now: Date,
): Promise<TrackerDto> {
  const ownerOnly = input.status !== undefined || input.progress !== undefined;
  const { tracker, role } = await requireTrackerRole(
    actor,
    trackerId,
    ownerOnly ? 'owner' : 'editor',
  );
  const startDate = input.startDate ?? tracker.startDate;
  const targetDate = input.targetDate !== undefined ? input.targetDate : tracker.targetDate;
  if (targetDate && targetDate < startDate) {
    throw new AppError('VALIDATION_ERROR', 400, 'Target date must be on or after the start date.', {
      targetDate: ['Must be on or after the start date'],
    });
  }
  // Habit and target progress need something to measure (Phase 5b: manual trackers can opt in).
  const model = input.progress?.model;
  let metricKey: string | null | undefined;
  if (model === 'habit' && !(await Habit.exists({ trackerId, archivedAt: null }))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Add a habit before basing progress on habits.', {
      'progress.model': ['Needs a habit'],
    });
  }
  if (model === 'metric_target') {
    metricKey = input.progress?.metricKey ?? tracker.configuration.progress.metricKey;
    const def = (tracker.configuration.metrics ?? []).find(
      (m) => m.key === metricKey && !m.archivedAt,
    );
    if (!def?.target) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Choose a metric with a target for target progress.',
        {
          'progress.metricKey': ['Needs a metric with a target'],
        },
      );
    }
  }
  const set: Record<string, unknown> = {};
  for (const k of ['title', 'description', 'goal', 'startDate', 'targetDate', 'status'] as const) {
    if (input[k] !== undefined) set[k] = input[k];
  }
  if (model) set['configuration.progress.model'] = model;
  if (metricKey !== undefined) set['configuration.progress.metricKey'] = metricKey;
  if (input.progress?.skipped) set['configuration.progress.skipped'] = input.progress.skipped;
  await Tracker.updateOne({ _id: trackerId }, { $set: set });
  await refreshProgress(trackerId, now); // dates and progress settings change expected/real progress
  const updated = await Tracker.findById(trackerId).lean<TrackerDoc>();
  return toTrackerDto(updated!, role);
}

export async function deleteTracker(actor: Actor, trackerId: Types.ObjectId): Promise<void> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'owner');
  await withTransaction(async (session) => {
    // Sequential: a transaction's session must not run operations in parallel.
    const filter = { trackerId };
    await Task.deleteMany(filter, { session });
    await Milestone.deleteMany(filter, { session });
    await Section.deleteMany(filter, { session });
    await ProgressSnapshot.deleteMany(filter, { session });
    await TrackerMember.deleteMany(filter, { session });
    await Habit.deleteMany(filter, { session });
    await Entry.deleteMany(filter, { session });
    await Note.deleteMany(filter, { session });
    await AiProposal.deleteMany(filter, { session });
    await ActivityLog.deleteMany(filter, { session });
    await Tracker.deleteOne({ _id: trackerId }, { session });
    // A single tombstone on the user's own feed (DATABASE §5).
    await logActivity(
      {
        userId: actor.userId,
        trackerId: null,
        action: 'tracker.deleted',
        description: `Deleted tracker "${tracker.title}"`,
        audit: true,
      },
      session,
    );
  });
}

/** Each live metric with its current value and target progress (display units). */
async function metricSummaries(tracker: TrackerDoc) {
  const defs = (tracker.configuration.metrics ?? []).filter((m) => !m.archivedAt);
  if (!defs.length) return [];
  const points = await metricPoints(tracker._id);
  return defs.map((m) => metricSummary(m, points.get(m.key)));
}
