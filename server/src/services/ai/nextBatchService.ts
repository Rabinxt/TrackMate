/**
 * Next-batch task generation for AI-planned trackers (D1, ARCHITECTURE §5.3): the next 2–4 weeks of
 * tasks are generated from the tracker's current milestones and progress, previewed, and applied
 * only after approval. Applying is a transaction that claims the proposal (TTL-safe, DATABASE
 * §2.14) and refuses stale proposals (the plan changed since generation → 409 PROPOSAL_STALE).
 */
import { Types } from 'mongoose';
import type { z } from 'zod';
import {
  addDays,
  nextBatchState,
  PLAN_AHEAD_LIMIT_DAYS,
  sessionDate,
  todayIn,
  weekEndDate,
  weekOf,
  type AiBrief,
  type ApplyBatchSchema,
  type OutlineOutput,
  type TaskBatchProposal,
} from '@trackmate/shared';
import {
  AiProposal,
  Milestone,
  Section,
  Task,
  Tracker,
  type MilestoneDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { withTransaction } from '../../utils/transaction.js';
import { refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from '../tracker/access.js';
import { logActivity } from '../tracker/activity.js';
import {
  aiStep,
  APPLY_SAFETY_MARGIN_MS,
  PROPOSAL_TTL_MS,
  type AiServiceDeps,
} from './proposalService.js';

interface BatchTask {
  ref: string;
  milestoneId: string | null;
  title: string;
  description: string;
  dueDate: string | null;
  estimatedMinutes: number | null;
  priority: 'low' | 'medium' | 'high' | 'critical';
  completionCriteria: string;
  dependsOn: string[];
  resources: string[];
}

interface BatchDraft {
  window: { from: string; to: string };
  generatedThrough: string;
  basePlanVersion: number;
  tasks: BatchTask[];
  warnings: string[];
}

interface BatchRow {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  trackerId: Types.ObjectId;
  status: TaskBatchProposal['status'];
  draft: BatchDraft;
  expiresAt?: Date | null;
}

const notFound = () => new AppError('NOT_FOUND', 404, 'Proposal not found.');

function toDto(p: BatchRow): TaskBatchProposal {
  return {
    id: p._id.toHexString(),
    trackerId: p.trackerId.toHexString(),
    status: p.status,
    window: p.draft.window,
    tasks: p.draft.tasks.map(
      ({ ref, milestoneId, title, description, dueDate, estimatedMinutes, priority }) => ({
        ref,
        milestoneId,
        title,
        description,
        dueDate,
        estimatedMinutes,
        priority,
      }),
    ),
    warnings: p.draft.warnings,
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
  };
}

/** The tracker's current plan in model form, with short aliases (m1, s1) for the model. */
function trackerOutline(
  tracker: TrackerDoc,
  milestones: MilestoneDoc[],
  sectionIds: Types.ObjectId[],
) {
  const sectionAlias = new Map(sectionIds.map((id, i) => [id.toHexString(), `s${i + 1}`]));
  const aliasToMilestone = new Map<string, Types.ObjectId>();
  const durationWeeks = tracker.targetDate ? weekOf(tracker.startDate, tracker.targetDate) : null;
  const outline: OutlineOutput = {
    title: tracker.title,
    description: tracker.description || tracker.title,
    category: tracker.category,
    goal: tracker.goal || tracker.title,
    durationWeeks,
    modules: tracker.configuration.modules,
    progressModel: tracker.configuration.progress.model,
    progressMetricKey: tracker.configuration.progress.metricKey,
    metrics: [],
    habits: [],
    sections: [
      ...[...sectionAlias.values()].map((a) => ({ tempId: a, title: a, description: '' })),
      { tempId: 'none', title: 'Other', description: '' },
    ],
    milestones: milestones.map((m, i) => {
      const alias = `m${i + 1}`;
      aliasToMilestone.set(alias, m._id);
      return {
        tempId: alias,
        sectionTempId: (m.sectionId && sectionAlias.get(m.sectionId.toHexString())) || 'none',
        title: m.title,
        description: m.description,
        endWeek: m.dueDate ? weekOf(tracker.startDate, m.dueDate) : (durationWeeks ?? 1),
        completionCriteria: m.completionCriteria || m.title,
        plannedTopics: m.plannedTopics,
        weight: m.weight,
      };
    }),
    recommendations: [],
    potentialDifficulties: [],
  };
  return { outline, aliasToMilestone };
}

/** A short, numbers-only summary of how the plan is going, so the next batch can adapt. */
async function progressSummary(trackerId: Types.ObjectId, today: string): Promise<string> {
  const tasks = await Task.find({ trackerId, deletedAt: null })
    .select('status dueDate estimatedMinutes actualMinutes')
    .lean();
  const due = tasks.filter((t) => t.dueDate && t.dueDate <= today);
  const count = (s: string) => due.filter((t) => t.status === s).length;
  const overdue = due.filter((t) => t.status !== 'completed' && t.status !== 'skipped').length;
  const timed = tasks.filter(
    (t) => t.status === 'completed' && t.actualMinutes && t.estimatedMinutes,
  );
  const ratio = timed.length
    ? timed.reduce((s, t) => s + (t.actualMinutes ?? 0), 0) /
      timed.reduce((s, t) => s + (t.estimatedMinutes ?? 1), 0)
    : null;
  return [
    `Tasks due so far: ${due.length}; completed: ${count('completed')}; skipped: ${count('skipped')}; still open: ${overdue}.`,
    ratio
      ? `Completed tasks took ${Math.round(ratio * 100)}% of their estimated time on average.`
      : '',
    overdue > 3
      ? 'The user is behind: keep the new tasks lighter and include catch-up on unfinished topics.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export async function generateNextBatch(
  deps: AiServiceDeps,
  actor: Actor,
  trackerId: Types.ObjectId,
  input: { weeks?: number; instruction?: string },
  now: Date,
): Promise<TaskBatchProposal> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'editor');
  if (!tracker.planning || !tracker.planning.brief) {
    throw new AppError(
      'INVALID_STATE',
      422,
      'Only AI-planned trackers can generate the next batch of tasks.',
    );
  }
  const brief = tracker.planning.brief as AiBrief;
  const calendar = { startDate: tracker.startDate, studyDays: brief.studyDays };
  const milestones = await Milestone.find({ trackerId })
    .sort({ order: 1, createdAt: 1 })
    .lean<MilestoneDoc[]>();
  const sections = await Section.find({ trackerId }).sort({ order: 1 }).select('_id').lean();
  const { outline, aliasToMilestone } = trackerOutline(
    tracker,
    milestones,
    sections.map((s) => s._id),
  );

  const gate = nextBatchState(
    tracker.planning.generatedThrough,
    tracker.targetDate ?? null,
    todayIn(actor.timezone, now),
  );
  if (gate.status === 'too_early') {
    throw new AppError(
      'INVALID_STATE',
      422,
      `Tasks are already planned ${PLAN_AHEAD_LIMIT_DAYS / 7} weeks ahead. You can plan the next weeks from ${gate.opensOn}.`,
    );
  }
  const fromWeek = weekOf(tracker.startDate, addDays(tracker.planning.generatedThrough, 1));
  const weeks = input.weeks ?? tracker.planning.batchWeeks ?? 2;
  const lastWeek = outline.durationWeeks ?? fromWeek + weeks - 1;
  if (fromWeek > lastWeek)
    throw new AppError('INVALID_STATE', 422, 'The whole plan already has tasks.');
  const window = { fromWeek, toWeek: Math.min(fromWeek + weeks - 1, lastWeek) };
  if (!outline.milestones.some((m) => m.endWeek >= window.fromWeek)) {
    throw new AppError(
      'INVALID_STATE',
      422,
      'There are no milestones left in the next weeks to plan for.',
    );
  }

  const summary = await progressSummary(trackerId, todayIn(actor.timezone, now));
  const instruction = [`<progress_so_far>\n${summary}\n</progress_so_far>`, input.instruction]
    .filter(Boolean)
    .join('\n\n');
  const proposalId = new Types.ObjectId();
  const result = await aiStep(deps, actor, proposalId, 'task_batch', now, (planner) =>
    planner.batch(brief, outline, calendar, window, instruction),
  );

  const prefix = `b${fromWeek}_`;
  const tasks: BatchTask[] = result.data.tasks.map((t) => ({
    ref: `${prefix}${t.tempId}`,
    milestoneId: aliasToMilestone.get(t.milestoneTempId)?.toHexString() ?? null,
    title: t.title,
    description: t.description,
    dueDate: sessionDate(calendar, t.week, t.session),
    estimatedMinutes: t.estimatedMinutes,
    priority: t.priority,
    completionCriteria: t.completionCriteria,
    dependsOn: t.dependsOn.map((d) => `${prefix}${d}`),
    resources: t.resources,
  }));
  const draft: BatchDraft = {
    window: {
      from: addDays(tracker.startDate, 7 * (window.fromWeek - 1)),
      to: weekEndDate(calendar, window.toWeek),
    },
    generatedThrough: weekEndDate(calendar, window.toWeek),
    basePlanVersion: tracker.planVersion,
    tasks,
    warnings: result.warnings
      .filter((w) => w.code !== 'EMPTY_SESSION')
      .map((w) => w.message)
      .slice(0, 5),
  };
  await AiProposal.create({
    _id: proposalId,
    userId: actor.userId,
    trackerId,
    kind: 'task_batch',
    status: 'ready',
    draft,
    expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS),
  });
  return toDto((await AiProposal.findById(proposalId).lean<BatchRow>())!);
}

async function loadOwnBatch(actor: Actor, id: Types.ObjectId): Promise<BatchRow> {
  const p = await AiProposal.findOne({
    _id: id,
    userId: actor.userId,
    kind: 'task_batch',
  }).lean<BatchRow>();
  if (!p) throw notFound();
  await requireTrackerRole(actor, p.trackerId, 'editor').catch((err: AppError) => {
    throw err.status === 404 ? notFound() : err;
  });
  return p;
}

export async function getBatch(actor: Actor, id: Types.ObjectId): Promise<TaskBatchProposal> {
  return toDto(await loadOwnBatch(actor, id));
}

/** Latest open batch for a tracker (so the preview survives a reload). */
export async function openBatch(
  actor: Actor,
  trackerId: Types.ObjectId,
): Promise<TaskBatchProposal | null> {
  await requireTrackerRole(actor, trackerId, 'editor');
  const p = await AiProposal.findOne({
    trackerId,
    userId: actor.userId,
    kind: 'task_batch',
    status: 'ready',
  })
    .sort({ createdAt: -1 })
    .lean<BatchRow>();
  return p ? toDto(p) : null;
}

export async function rejectBatch(actor: Actor, id: Types.ObjectId): Promise<void> {
  const p = await loadOwnBatch(actor, id);
  if (p.status !== 'ready') throw new AppError('CONFLICT', 409, 'This batch is no longer open.');
  await AiProposal.updateOne({ _id: id }, { $set: { status: 'rejected' } });
}

export async function applyBatch(
  actor: Actor,
  id: Types.ObjectId,
  input: z.infer<typeof ApplyBatchSchema>,
  now: Date,
): Promise<{ applied: number; plannedThrough: string }> {
  const p = await loadOwnBatch(actor, id);
  const accepted = new Set(input.acceptedRefs);
  const unknown = input.acceptedRefs.filter((r) => !p.draft.tasks.some((t) => t.ref === r));
  if (unknown.length)
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown tasks in this batch.', {
      acceptedRefs: unknown,
    });

  return withTransaction(async (session) => {
    const claimed = await AiProposal.findOneAndUpdate(
      {
        _id: id,
        userId: actor.userId,
        status: 'ready',
        expiresAt: { $gt: new Date(now.getTime() + APPLY_SAFETY_MARGIN_MS) },
      },
      { $set: { status: 'applying' }, $unset: { expiresAt: 1 } },
      { session, new: true },
    ).lean<BatchRow>();
    if (!claimed) {
      const current = await AiProposal.findById(id).lean<BatchRow>();
      if (current?.status !== 'ready')
        throw new AppError('CONFLICT', 409, 'This batch was already applied or discarded.');
      throw new AppError('PROPOSAL_EXPIRED', 410, 'This batch expired. Please generate it again.');
    }
    const tracker = await Tracker.findById(p.trackerId).session(session).lean<TrackerDoc>();
    if (!tracker || tracker.planVersion !== p.draft.basePlanVersion) {
      throw new AppError(
        'PROPOSAL_STALE',
        409,
        'The plan changed since this batch was generated. Please generate it again.',
      );
    }
    const milestoneIds = new Set(
      (await Milestone.find({ trackerId: p.trackerId }).select('_id').session(session).lean()).map(
        (m) => m._id.toHexString(),
      ),
    );
    const chosen = p.draft.tasks.filter((t) => accepted.has(t.ref));
    const ids = new Map(chosen.map((t) => [t.ref, new Types.ObjectId()]));
    const nextOrder = new Map<string, number>();
    for (const t of chosen) {
      const key = t.milestoneId && milestoneIds.has(t.milestoneId) ? t.milestoneId : '';
      if (!nextOrder.has(key)) {
        const last = await Task.findOne({
          trackerId: p.trackerId,
          milestoneId: key ? new Types.ObjectId(key) : null,
        })
          .sort({ order: -1 })
          .select('order')
          .session(session)
          .lean();
        nextOrder.set(key, (last?.order ?? -1) + 1);
      }
    }
    if (chosen.length) {
      await Task.insertMany(
        chosen.map((t) => {
          const edit = input.edits[t.ref] ?? {};
          const key = t.milestoneId && milestoneIds.has(t.milestoneId) ? t.milestoneId : '';
          const order = nextOrder.get(key)!;
          nextOrder.set(key, order + 1);
          const dueDate = edit.dueDate !== undefined ? edit.dueDate : t.dueDate;
          if (
            dueDate &&
            (dueDate < tracker.startDate || (tracker.targetDate && dueDate > tracker.targetDate))
          ) {
            throw new AppError(
              'VALIDATION_ERROR',
              400,
              `"${t.title}" is due outside the tracker dates.`,
              { edits: [t.ref] },
            );
          }
          return {
            _id: ids.get(t.ref),
            trackerId: p.trackerId,
            milestoneId: key ? new Types.ObjectId(key) : null,
            title: edit.title ?? t.title,
            description: t.resources.length
              ? `${t.description}\n\nResources: ${t.resources.join('; ')}`.trim()
              : t.description,
            completionCriteria: t.completionCriteria,
            priority: t.priority,
            dueDate,
            estimatedMinutes: t.estimatedMinutes,
            order,
            dependencies: t.dependsOn.filter((d) => ids.has(d)).map((d) => ids.get(d)!),
            source: { kind: 'ai', batchProposalId: id },
          };
        }),
        { session },
      );
    }
    // The window counts as planned even if the user declined some tasks.
    const plannedThrough =
      tracker.planning!.generatedThrough > p.draft.generatedThrough
        ? tracker.planning!.generatedThrough
        : p.draft.generatedThrough;
    await Tracker.updateOne(
      { _id: p.trackerId },
      { $set: { 'planning.generatedThrough': plannedThrough }, $inc: { planVersion: 1 } },
      { session },
    );
    await AiProposal.updateOne(
      { _id: id },
      { $set: { status: 'applied', appliedAt: now } },
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId: p.trackerId,
        action: 'plan.changed',
        entity: { type: 'proposal', id },
        description: `Added ${chosen.length} AI-planned task${chosen.length === 1 ? '' : 's'} for ${p.draft.window.from} – ${p.draft.window.to}`,
        metadata: {
          proposalId: id,
          added: chosen.length,
          declined: p.draft.tasks.length - chosen.length,
        },
      },
      session,
    );
    await refreshProgress(p.trackerId, now, session);
    return { applied: chosen.length, plannedThrough };
  });
}
