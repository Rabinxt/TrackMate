/**
 * Modification proposals (ARCHITECTURE §5.6): Gemini proposes typed operations on aliases; the
 * server resolves them to ids, drops no-op changes, records "before" values for the side-by-side
 * diff, and stores a proposal. Nothing changes until the user applies a selection, which runs in
 * one transaction with: the atomic claim (TTL-safe, DATABASE §2.14), the plan-version and
 * per-entity staleness checks, a re-check that no completed/skipped/deleted work is touched, and
 * the tracker's date range. Removals are soft deletes of not-started tasks, applied only when
 * that operation was selected individually.
 */
import { Types, type ClientSession } from 'mongoose';
import {
  addDays,
  type ChangeFields,
  type ModificationProposal,
  type ModifyOp,
  type ModifyRequest,
  type Priority,
} from '@trackmate/shared';
import {
  AiProposal,
  Milestone,
  Task,
  Tracker,
  type MilestoneDoc,
  type TaskDoc,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { withTransaction } from '../../utils/transaction.js';
import { refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from '../tracker/access.js';
import { logActivity } from '../tracker/activity.js';
import { buildTrackerContext } from './contextBuilder.js';
import {
  aiStep,
  APPLY_SAFETY_MARGIN_MS,
  PROPOSAL_TTL_MS,
  type AiServiceDeps,
} from './proposalService.js';

interface Changes {
  title?: string;
  description?: string;
  priority?: Priority;
  estimatedMinutes?: number;
  dueDate?: string;
  /** Existing milestone id, or the op id of a new milestone in this proposal. */
  milestone?: { id: string } | { newOp: string };
}

interface StoredOp {
  id: string;
  op: ModifyOp;
  target: { kind: 'task' | 'milestone'; id: string; title: string } | null;
  newRef: string | null;
  changes: Changes;
  before: ChangeFields | null;
  reason: string;
}

interface StoredDraft {
  preset: ModificationProposal['preset'];
  instruction: string;
  summary: string;
  operations: StoredOp[];
  warnings: string[];
  basePlanVersion: number;
  /** updatedAt (ISO) of every targeted task/milestone when the proposal was made. */
  entityVersions: Record<string, string>;
}

interface ModRow {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  trackerId: Types.ObjectId;
  status: ModificationProposal['status'];
  draft: StoredDraft;
  expiresAt?: Date | null;
}

const notFound = () => new AppError('NOT_FOUND', 404, 'Proposal not found.');

type Diffable = 'title' | 'description' | 'priority' | 'estimatedMinutes' | 'dueDate';
/** Collects only real changes, with the current value kept for the "before" side of the diff. */
function differ() {
  const changes: Changes = {};
  const before: ChangeFields = {};
  const change = <K extends Diffable>(
    key: K,
    next: NonNullable<Changes[K]> | null,
    current: ChangeFields[K] | null,
  ) => {
    if (next === null || next === current) return;
    (changes as Record<Diffable, unknown>)[key] = next;
    (before as Record<Diffable, unknown>)[key] = current;
  };
  return { changes, before, change };
}

function milestoneTitle(
  ref: Changes['milestone'],
  milestones: Map<string, MilestoneDoc>,
  ops: StoredOp[],
): string | null {
  if (!ref) return null;
  if ('id' in ref) return milestones.get(ref.id)?.title ?? 'Unknown milestone';
  return ops.find((o) => o.id === ref.newOp)?.changes.title ?? 'New milestone';
}

function toDto(p: ModRow, milestones: Map<string, MilestoneDoc>): ModificationProposal {
  const ops = p.draft.operations;
  return {
    id: p._id.toHexString(),
    trackerId: p.trackerId.toHexString(),
    status: p.status,
    preset: p.draft.preset,
    instruction: p.draft.instruction,
    summary: p.draft.summary,
    warnings: p.draft.warnings,
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
    operations: ops.map((o) => {
      const { milestone, ...rest } = o.changes;
      const after: ChangeFields = { ...rest };
      if (milestone) after.milestone = milestoneTitle(milestone, milestones, ops);
      return {
        id: o.id,
        op: o.op,
        removal: o.op === 'propose_remove_task',
        target: o.target,
        before: o.before,
        after,
        reason: o.reason,
        requires: milestone && 'newOp' in milestone ? [milestone.newOp] : [],
      };
    }),
  };
}

async function milestonesOf(trackerId: Types.ObjectId, session?: ClientSession) {
  const list = await Milestone.find({ trackerId })
    .session(session ?? null)
    .lean<MilestoneDoc[]>();
  return new Map(list.map((m) => [m._id.toHexString(), m]));
}

export async function generateModification(
  deps: AiServiceDeps,
  actor: Actor,
  trackerId: Types.ObjectId,
  input: ModifyRequest,
  now: Date,
): Promise<ModificationProposal> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'editor');
  const focus = input.milestoneId ? new Types.ObjectId(input.milestoneId) : undefined;
  if (focus && !(await Milestone.exists({ _id: focus, trackerId })))
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown milestone.', {
      milestoneId: ['Not a milestone of this tracker'],
    });
  const ctx = await buildTrackerContext(actor, tracker, now, {
    focusMilestoneId: focus,
    includeNotes: input.includeNotes,
  });
  const proposalId = new Types.ObjectId();
  const result = await aiStep(deps, actor, proposalId, 'modify', now, (planner) =>
    planner.modify({
      preset: input.preset,
      context: ctx.text,
      instruction: input.instruction,
      validation: ctx.validation,
    }),
  );

  const msById = await milestonesOf(trackerId);
  const newMilestoneOps = new Map<string, string>(); // NM# → op id
  const ops: StoredOp[] = [];
  const warnings = result.warnings.map((w) => w.message);
  const entityVersions: Record<string, string> = {};
  const due = (n: number | null) => (n === null ? undefined : addDays(ctx.today, n));
  const msRef = (ref: string | null): Changes['milestone'] => {
    if (!ref) return undefined;
    const existing = ctx.milestones.get(ref);
    if (existing) return { id: existing._id.toHexString() };
    const op = newMilestoneOps.get(ref);
    return op ? { newOp: op } : undefined;
  };
  // New milestones first, so tasks can point at them.
  const ordered = [
    ...result.data.operations.filter((o) => o.op === 'create_milestone'),
    ...result.data.operations.filter((o) => o.op !== 'create_milestone'),
  ];
  for (const o of ordered) {
    const id = `op${ops.length + 1}`;
    const base = { id, op: o.op, reason: ctx.humanize(o.reason), newRef: null as string | null };
    if (o.op === 'create_milestone') {
      newMilestoneOps.set(o.ref!, id);
      ops.push({
        ...base,
        newRef: o.ref,
        target: null,
        before: null,
        changes: {
          title: o.title!,
          ...(o.description ? { description: o.description } : {}),
          ...(o.dueOffsetDays !== null ? { dueDate: due(o.dueOffsetDays)! } : {}),
        },
      });
    } else if (o.op === 'create_task') {
      ops.push({
        ...base,
        target: null,
        before: null,
        changes: {
          title: o.title!,
          ...(o.description ? { description: o.description } : {}),
          priority: o.priority ?? 'medium',
          ...(o.estimatedMinutes !== null ? { estimatedMinutes: o.estimatedMinutes } : {}),
          ...(o.dueOffsetDays !== null ? { dueDate: due(o.dueOffsetDays)! } : {}),
          ...(msRef(o.milestoneRef) ? { milestone: msRef(o.milestoneRef)! } : {}),
        },
      });
    } else if (o.op === 'update_milestone') {
      const m = ctx.milestones.get(o.ref!)!;
      const { changes, before, change } = differ();
      change('title', o.title, m.title);
      change('description', o.description, m.description);
      change('dueDate', due(o.dueOffsetDays) ?? null, m.dueDate ?? null);
      if (!Object.keys(changes).length) continue; // nothing actually changes
      entityVersions[m._id.toHexString()] = m.updatedAt.toISOString();
      ops.push({
        ...base,
        target: { kind: 'milestone', id: m._id.toHexString(), title: m.title },
        before,
        changes,
      });
    } else {
      const t = ctx.tasks.get(o.ref!) as TaskDoc;
      entityVersions[t._id.toHexString()] = t.updatedAt.toISOString();
      const target = { kind: 'task' as const, id: t._id.toHexString(), title: t.title };
      if (o.op === 'propose_remove_task') {
        ops.push({
          ...base,
          target,
          before: { title: t.title, dueDate: t.dueDate ?? null },
          changes: {},
        });
        continue;
      }
      const { changes, before, change } = differ();
      change('title', o.title, t.title);
      change('description', o.description, t.description);
      change('priority', o.priority, t.priority);
      change('estimatedMinutes', o.estimatedMinutes, t.estimatedMinutes ?? null);
      change('dueDate', due(o.dueOffsetDays) ?? null, t.dueDate ?? null);
      const m = msRef(o.milestoneRef);
      if (m && !('id' in m && m.id === t.milestoneId?.toHexString())) {
        changes.milestone = m;
        before.milestone = t.milestoneId
          ? (msById.get(t.milestoneId.toHexString())?.title ?? null)
          : null;
      }
      if (!Object.keys(changes).length) {
        delete entityVersions[t._id.toHexString()];
        continue;
      }
      ops.push({ ...base, target, before, changes });
    }
  }
  const dropped = result.data.operations.length - ops.length;
  if (dropped > 0)
    warnings.push(
      `${dropped} suggested change${dropped === 1 ? '' : 's'} matched the current plan and ${dropped === 1 ? 'was' : 'were'} left out.`,
    );

  const draft: StoredDraft = {
    preset: input.preset,
    instruction: input.instruction ?? '',
    summary:
      ops.length === 0 && result.data.operations.length > 0
        ? 'Your plan already matches these suggestions, so there is nothing to change.'
        : ctx.humanize(result.data.summary),
    operations: ops,
    warnings,
    basePlanVersion: tracker.planVersion,
    entityVersions,
  };
  await AiProposal.create({
    _id: proposalId,
    userId: actor.userId,
    trackerId,
    kind: 'modification',
    status: 'ready',
    draft,
    expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS),
  });
  return toDto((await AiProposal.findById(proposalId).lean<ModRow>())!, msById);
}

async function loadOwn(actor: Actor, id: Types.ObjectId): Promise<ModRow> {
  const p = await AiProposal.findOne({
    _id: id,
    userId: actor.userId,
    kind: 'modification',
  }).lean<ModRow>();
  if (!p) throw notFound();
  await requireTrackerRole(actor, p.trackerId, 'editor').catch((err: AppError) => {
    throw err.status === 404 ? notFound() : err;
  });
  return p;
}

export async function getModification(
  actor: Actor,
  id: Types.ObjectId,
): Promise<ModificationProposal> {
  const p = await loadOwn(actor, id);
  return toDto(p, await milestonesOf(p.trackerId));
}

export async function rejectModification(actor: Actor, id: Types.ObjectId): Promise<void> {
  const p = await loadOwn(actor, id);
  if (p.status !== 'ready') throw new AppError('CONFLICT', 409, 'This proposal is no longer open.');
  await AiProposal.updateOne({ _id: id }, { $set: { status: 'rejected' } });
}

const stale = () =>
  new AppError(
    'PROPOSAL_STALE',
    409,
    'The plan changed since these suggestions were made. Please ask again.',
  );

export async function applyModification(
  actor: Actor,
  id: Types.ObjectId,
  input: { acceptedOperationIds: string[] },
  now: Date,
): Promise<{ applied: number; created: number; updated: number; removed: number }> {
  const p = await loadOwn(actor, id);
  const byId = new Map(p.draft.operations.map((o) => [o.id, o]));
  const unknown = input.acceptedOperationIds.filter((x) => !byId.has(x));
  if (unknown.length)
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown changes in this proposal.', {
      acceptedOperationIds: unknown,
    });
  const accepted = new Set(input.acceptedOperationIds);
  for (const x of accepted) {
    const m = byId.get(x)!.changes.milestone;
    if (m && 'newOp' in m && !accepted.has(m.newOp)) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'A selected task needs its new milestone. Select that milestone too.',
        {
          acceptedOperationIds: [m.newOp],
        },
      );
    }
  }
  const chosen = p.draft.operations.filter((o) => accepted.has(o.id));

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
    ).lean();
    if (!claimed) {
      const current = await AiProposal.findById(id).lean<ModRow>();
      if (current?.status !== 'ready')
        throw new AppError('CONFLICT', 409, 'This proposal was already applied or discarded.');
      throw new AppError('PROPOSAL_EXPIRED', 410, 'These suggestions expired. Please ask again.');
    }
    const tracker = await Tracker.findById(p.trackerId).session(session).lean<TrackerDoc>();
    if (!tracker || tracker.planVersion !== p.draft.basePlanVersion) throw stale();
    const inRange = (d: string | undefined) =>
      !d || (d >= tracker.startDate && (!tracker.targetDate || d <= tracker.targetDate));

    // Re-check every target: unchanged since the proposal, and never completed/skipped/deleted.
    for (const o of chosen) {
      if (!o.target) continue;
      const version = p.draft.entityVersions[o.target.id];
      if (o.target.kind === 'task') {
        const t = await Task.findById(o.target.id).session(session).lean<TaskDoc>();
        if (!t || t.deletedAt || t.updatedAt.toISOString() !== version) throw stale();
        if (t.status === 'completed' || t.status === 'skipped')
          throw new AppError(
            'CONFLICT',
            409,
            `"${t.title}" is ${t.status}; completed work can't be changed.`,
          );
        if (o.op === 'propose_remove_task' && t.status !== 'not_started') throw stale();
      } else {
        const m = await Milestone.findById(o.target.id).session(session).lean<MilestoneDoc>();
        if (!m || m.updatedAt.toISOString() !== version) throw stale();
        if (m.manuallyCompletedAt)
          throw new AppError('CONFLICT', 409, `"${m.title}" is completed; it can't be changed.`);
      }
      if (!inRange(o.changes.dueDate))
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          `"${o.target.title}" would be due outside the tracker dates.`,
        );
    }

    let created = 0;
    let updated = 0;
    let removed = 0;
    const newMilestoneIds = new Map<string, Types.ObjectId>();
    const lastMsOrder = await Milestone.findOne({ trackerId: p.trackerId })
      .sort({ order: -1 })
      .select('order')
      .session(session)
      .lean();
    let msOrder = (lastMsOrder?.order ?? -1) + 1;
    for (const o of chosen.filter((x) => x.op === 'create_milestone')) {
      if (!inRange(o.changes.dueDate))
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          `"${o.changes.title}" would be due outside the tracker dates.`,
        );
      const [doc] = await Milestone.create(
        [
          {
            trackerId: p.trackerId,
            title: o.changes.title,
            description: o.changes.description ?? '',
            dueDate: o.changes.dueDate ?? null,
            order: msOrder++,
          },
        ],
        { session },
      );
      newMilestoneIds.set(o.id, doc!._id);
      created += 1;
    }
    const milestoneId = (m: Changes['milestone']) =>
      !m ? undefined : 'id' in m ? new Types.ObjectId(m.id) : newMilestoneIds.get(m.newOp)!;
    const nextOrder = new Map<string, number>();
    for (const o of chosen) {
      if (o.op === 'update_milestone') {
        const set: Record<string, unknown> = {};
        for (const k of ['title', 'description', 'dueDate'] as const)
          if (o.changes[k] !== undefined) set[k] = o.changes[k];
        await Milestone.updateOne({ _id: o.target!.id }, { $set: set }, { session });
        updated += 1;
      } else if (o.op === 'update_task') {
        const { milestone, ...rest } = o.changes;
        const set: Record<string, unknown> = { ...rest };
        if (milestone) set.milestoneId = milestoneId(milestone);
        await Task.updateOne({ _id: o.target!.id }, { $set: set }, { session });
        updated += 1;
      } else if (o.op === 'propose_remove_task') {
        await Task.updateOne({ _id: o.target!.id }, { $set: { deletedAt: now } }, { session });
        removed += 1;
      } else if (o.op === 'create_task') {
        if (!inRange(o.changes.dueDate))
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `"${o.changes.title}" would be due outside the tracker dates.`,
          );
        const ms = milestoneId(o.changes.milestone) ?? null;
        const key = ms?.toHexString() ?? '';
        if (!nextOrder.has(key)) {
          const last = await Task.findOne({ trackerId: p.trackerId, milestoneId: ms })
            .sort({ order: -1 })
            .select('order')
            .session(session)
            .lean();
          nextOrder.set(key, (last?.order ?? -1) + 1);
        }
        const order = nextOrder.get(key)!;
        nextOrder.set(key, order + 1);
        await Task.create(
          [
            {
              trackerId: p.trackerId,
              milestoneId: ms,
              title: o.changes.title,
              description: o.changes.description ?? '',
              priority: o.changes.priority ?? 'medium',
              dueDate: o.changes.dueDate ?? null,
              estimatedMinutes: o.changes.estimatedMinutes ?? null,
              order,
              source: { kind: 'ai' },
            },
          ],
          { session },
        );
        created += 1;
      }
    }
    if (chosen.length) {
      await Tracker.updateOne({ _id: p.trackerId }, { $inc: { planVersion: 1 } }, { session });
      await logActivity(
        {
          userId: actor.userId,
          trackerId: p.trackerId,
          action: 'plan.changed',
          entity: { type: 'proposal', id },
          description: `Applied ${chosen.length} AI-suggested change${chosen.length === 1 ? '' : 's'}${removed ? ` (${removed} task${removed === 1 ? '' : 's'} removed)` : ''}`,
          metadata: {
            proposalId: id,
            created,
            updated,
            removed,
            declined: p.draft.operations.length - chosen.length,
          },
        },
        session,
      );
    }
    await AiProposal.updateOne(
      { _id: id },
      { $set: { status: 'applied', appliedAt: now } },
      { session },
    );
    await refreshProgress(p.trackerId, now, session);
    return { applied: chosen.length, created, updated, removed };
  });
}
