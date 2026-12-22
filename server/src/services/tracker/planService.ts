/** Sections and milestones (editor+). Milestone status is derived; manual completion overrides it. */
import type { Types } from 'mongoose';
import type { z } from 'zod';
import type {
  Milestone as MilestoneDto,
  MilestoneCreateSchema,
  MilestoneUpdateSchema,
  Section as SectionDto,
  SectionCreateSchema,
  SectionUpdateSchema,
} from '@trackmate/shared';
import {
  Milestone,
  Section,
  Task,
  Tracker,
  type MilestoneDoc,
  type SectionDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { toMilestoneDto, toSectionDto } from '../../utils/dto.js';
import { oid } from '../../utils/ids.js';
import { withTransaction } from '../../utils/transaction.js';
import { computeProgress, refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';

const notFound = (what: string) => new AppError('NOT_FOUND', 404, `${what} not found.`);

async function nextOrder(
  model: typeof Section | typeof Milestone,
  filter: Record<string, unknown>,
): Promise<number> {
  const last = await (model as typeof Section)
    .findOne(filter)
    .sort({ order: -1 })
    .select('order')
    .lean();
  return (last?.order ?? -1) + 1;
}

/** Ensures a referenced section belongs to the same tracker. */
async function assertSection(
  trackerId: Types.ObjectId,
  sectionId: string | null | undefined,
): Promise<void> {
  if (!sectionId) return;
  if (!(await Section.exists({ _id: oid(sectionId), trackerId }))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown section.', {
      sectionId: ['Not a section of this tracker'],
    });
  }
}

const bumpPlan = (trackerId: Types.ObjectId) =>
  Tracker.updateOne({ _id: trackerId }, { $inc: { planVersion: 1 } });

// ---------------------------------------------------------------- sections

export async function listSections(actor: Actor, trackerId: Types.ObjectId): Promise<SectionDto[]> {
  await requireTrackerRole(actor, trackerId, 'viewer');
  const docs = await Section.find({ trackerId })
    .sort({ order: 1, createdAt: 1 })
    .lean<SectionDoc[]>();
  return docs.map(toSectionDto);
}

export async function createSection(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: z.infer<typeof SectionCreateSchema>,
) {
  await requireTrackerRole(actor, trackerId, 'editor');
  const doc = await Section.create({
    ...input,
    trackerId,
    order: await nextOrder(Section, { trackerId }),
  });
  await bumpPlan(trackerId);
  return toSectionDto(doc.toObject() as SectionDoc);
}

async function loadSection(actor: Actor, sectionId: Types.ObjectId) {
  const section = await Section.findById(sectionId).lean<SectionDoc>();
  if (!section) throw notFound('Section');
  try {
    await requireTrackerRole(actor, section.trackerId, 'editor');
  } catch (err) {
    if ((err as AppError).status === 404) throw notFound('Section');
    throw err;
  }
  return section;
}

export async function updateSection(
  actor: Actor,
  sectionId: Types.ObjectId,
  input: z.infer<typeof SectionUpdateSchema>,
) {
  const section = await loadSection(actor, sectionId);
  const doc = await Section.findByIdAndUpdate(
    section._id,
    { $set: input },
    { new: true },
  ).lean<SectionDoc>();
  await bumpPlan(section.trackerId);
  return toSectionDto(doc!);
}

/** Deleting a section keeps its milestones and tasks (they move to "no section"). */
export async function deleteSection(actor: Actor, sectionId: Types.ObjectId): Promise<void> {
  const section = await loadSection(actor, sectionId);
  await withTransaction(async (session) => {
    await Milestone.updateMany({ sectionId }, { sectionId: null }, { session });
    await Task.updateMany({ sectionId }, { sectionId: null }, { session });
    await Section.deleteOne({ _id: sectionId }, { session });
    await Tracker.updateOne({ _id: section.trackerId }, { $inc: { planVersion: 1 } }, { session });
  });
}

// ---------------------------------------------------------------- milestones

async function milestoneDto(
  trackerId: Types.ObjectId,
  milestoneId: Types.ObjectId,
  now: Date,
): Promise<MilestoneDto> {
  const tracker = await Tracker.findById(trackerId).lean<TrackerDoc>();
  const { progress, milestones } = await computeProgress(tracker!, now);
  const doc = milestones.find((m) => m._id.equals(milestoneId))!;
  return toMilestoneDto(
    doc,
    progress.milestones.find((p) => p.id === milestoneId.toHexString())!,
  );
}

export async function listMilestones(
  actor: Actor,
  trackerId: Types.ObjectId,
  now: Date,
): Promise<MilestoneDto[]> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'viewer');
  const { progress, milestones } = await computeProgress(tracker, now);
  return milestones.map((m, i) => toMilestoneDto(m, progress.milestones[i]!));
}

export async function createMilestone(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: z.infer<typeof MilestoneCreateSchema>,
  now: Date,
): Promise<MilestoneDto> {
  await requireTrackerRole(actor, trackerId, 'editor');
  await assertSection(trackerId, input.sectionId);
  const doc = await Milestone.create({
    ...input,
    sectionId: input.sectionId ? oid(input.sectionId) : null,
    trackerId,
    order: await nextOrder(Milestone, { trackerId }),
  });
  await bumpPlan(trackerId);
  await refreshProgress(trackerId, now); // a new (empty) milestone changes milestone-weighted progress
  return milestoneDto(trackerId, doc._id, now);
}

async function loadMilestone(
  actor: Actor,
  milestoneId: Types.ObjectId,
  min: 'viewer' | 'editor' = 'editor',
) {
  const milestone = await Milestone.findById(milestoneId).lean<MilestoneDoc>();
  if (!milestone) throw notFound('Milestone');
  try {
    await requireTrackerRole(actor, milestone.trackerId, min);
  } catch (err) {
    if ((err as AppError).status === 404) throw notFound('Milestone');
    throw err;
  }
  return milestone;
}

export async function updateMilestone(
  actor: Actor,
  milestoneId: Types.ObjectId,
  input: z.infer<typeof MilestoneUpdateSchema>,
  now: Date,
): Promise<MilestoneDto> {
  const milestone = await loadMilestone(actor, milestoneId);
  await assertSection(milestone.trackerId, input.sectionId);
  const set: Record<string, unknown> = { ...input };
  if (input.sectionId !== undefined) set.sectionId = input.sectionId ? oid(input.sectionId) : null;
  await Milestone.updateOne({ _id: milestoneId }, { $set: set });
  await bumpPlan(milestone.trackerId);
  await refreshProgress(milestone.trackerId, now); // weight / due date affect progress
  return milestoneDto(milestone.trackerId, milestoneId, now);
}

/** `moveTasksTo`: another milestone of the same tracker, or null to leave tasks without a milestone. */
export async function deleteMilestone(
  actor: Actor,
  milestoneId: Types.ObjectId,
  moveTasksTo: Types.ObjectId | null,
  now: Date,
): Promise<void> {
  const milestone = await loadMilestone(actor, milestoneId);
  if (moveTasksTo) {
    if (
      moveTasksTo.equals(milestoneId) ||
      !(await Milestone.exists({ _id: moveTasksTo, trackerId: milestone.trackerId }))
    ) {
      throw new AppError('VALIDATION_ERROR', 400, 'Choose another milestone of this tracker.', {
        moveTasksTo: ['Invalid milestone'],
      });
    }
  }
  await withTransaction(async (session) => {
    await Task.updateMany({ milestoneId }, { milestoneId: moveTasksTo }, { session });
    await Milestone.deleteOne({ _id: milestoneId }, { session });
    await Tracker.updateOne(
      { _id: milestone.trackerId },
      { $inc: { planVersion: 1 } },
      { session },
    );
    await refreshProgress(milestone.trackerId, now, session);
  });
}

export async function setMilestoneCompleted(
  actor: Actor,
  milestoneId: Types.ObjectId,
  completed: boolean,
  now: Date,
): Promise<MilestoneDto> {
  const milestone = await loadMilestone(actor, milestoneId);
  await withTransaction(async (session) => {
    await Milestone.updateOne(
      { _id: milestoneId },
      { manuallyCompletedAt: completed ? now : null },
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId: milestone.trackerId,
        action: completed ? 'milestone.completed' : 'milestone.reopened',
        entity: { type: 'milestone', id: milestoneId },
        description: `${completed ? 'Completed' : 'Reopened'} milestone "${milestone.title}"`,
      },
      session,
    );
    await refreshProgress(milestone.trackerId, now, session);
  });
  return milestoneDto(milestone.trackerId, milestoneId, now);
}
