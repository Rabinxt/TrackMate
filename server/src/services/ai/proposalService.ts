/**
 * Prompt-to-tracker proposals (ARCHITECTURE §5.3, DATABASE §2.14).
 * intake → outline → first batch → user edits (autosave) → save. Nothing reaches the tracker
 * collections until the user saves; AI output is validated at every step and again on save.
 */
import { Types, type ClientSession } from 'mongoose';
import {
  applyBatch,
  draftToOutline,
  NewTrackerDraftSchema,
  outlineToDraft,
  todayIn,
  validateDraft,
  weekOf,
  type AiBrief,
  type IntakeRequest,
  type NewTrackerDraft,
  type Proposal,
  type ProposalSummary,
  type Tracker as TrackerDto,
} from '@trackmate/shared';
import {
  AiProposal,
  Habit,
  Milestone,
  Section,
  Task,
  Tracker,
  TrackerMember,
  type TrackerDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { toTrackerDto } from '../../utils/dto.js';
import { withTransaction } from '../../utils/transaction.js';
import { aiErrorToAppError } from '../gemini/errors.js';
import type { Planner } from '../gemini/planner.js';
import { PROMPT_VERSIONS } from '../gemini/planner.js';
import { refreshProgress } from '../progress/progressService.js';
import { logActivity } from '../tracker/activity.js';
import { assertQuota, recordUsage, type AiQuotas } from './usage.js';

export const PROPOSAL_TTL_MS = 7 * 86_400_000;
/** Apply refuses proposals this close to expiry: covers the TTL monitor cycle and the transaction. */
export const APPLY_SAFETY_MARGIN_MS = 5 * 60_000;

export interface AiServiceDeps {
  planner: Planner | null;
  quotas: AiQuotas;
}

interface ProposalRow {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  status: Proposal['status'];
  revision: number;
  input: {
    prompt: string;
    options: Record<string, unknown>;
    questions: Proposal['questions'];
    answers: unknown[];
  };
  startDate: string | null;
  brief: AiBrief | null;
  draft: NewTrackerDraft | null;
  expiresAt?: Date | null;
  appliedTrackerId: Types.ObjectId | null;
  generation?: {
    state: 'idle' | 'running' | 'done' | 'failed';
    step: 'outline' | 'tasks' | null;
    startedAt: Date | null;
    updatedAt: Date | null;
    error: { code: string; message: string } | null;
  } | null;
  updatedAt?: Date;
}

/** A running generation with no progress for this long was interrupted (e.g. a server restart). */
export const GENERATION_STALE_MS = 3 * 60_000;

export function generationDto(
  p: Pick<ProposalRow, 'generation'>,
  now: Date,
): Proposal['generation'] {
  const g = p.generation;
  if (!g || g.state === 'idle') return { state: 'idle', step: null, startedAt: null, error: null };
  const stale =
    g.state === 'running' && (g.updatedAt?.getTime() ?? 0) < now.getTime() - GENERATION_STALE_MS;
  return {
    state: stale ? 'failed' : g.state,
    step: g.step,
    startedAt: g.startedAt ? g.startedAt.toISOString() : null,
    error: stale
      ? { code: 'INTERRUPTED', message: 'Generation was interrupted. Please try again.' }
      : g.error,
  };
}

const notFound = () => new AppError('NOT_FOUND', 404, 'Proposal not found.');

export function needsTasks(p: Pick<ProposalRow, 'brief' | 'draft'>): boolean {
  return !!(
    p.draft &&
    p.brief?.needsDailyTasks &&
    p.draft.modules.plan &&
    p.draft.generatedThrough === null &&
    p.draft.milestones.length > 0
  );
}

export function toProposalDto(p: ProposalRow, now: Date = new Date()): Proposal {
  const warnings = p.draft
    ? validateDraft(p.draft)
        .filter((i) => i.severity === 'warning')
        .map((i) => i.message)
    : [];
  return {
    id: p._id.toHexString(),
    status: p.status,
    revision: p.revision,
    prompt: p.input.prompt,
    questions: p.status === 'clarifying' ? p.input.questions : [],
    brief: p.brief,
    draft: p.draft,
    needsTasks: needsTasks(p),
    warnings,
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
    appliedTrackerId: p.appliedTrackerId ? p.appliedTrackerId.toHexString() : null,
    generation: generationDto(p, now),
  };
}

function requirePlanner(deps: AiServiceDeps): Planner {
  if (!deps.planner) {
    throw new AppError(
      'AI_UNAVAILABLE',
      503,
      'AI generation is not available right now. You can still create the tracker manually.',
    );
  }
  return deps.planner;
}

export async function loadOwn(actor: Actor, id: Types.ObjectId): Promise<ProposalRow> {
  const p = await AiProposal.findOne({
    _id: id,
    userId: actor.userId,
    kind: 'new_tracker',
  }).lean<ProposalRow>();
  if (!p) throw notFound();
  return p;
}

export function assertEditable(p: ProposalRow): void {
  if (p.status === 'applied' || p.status === 'applying')
    throw new AppError('CONFLICT', 409, 'This plan has already been saved.');
  if (p.status === 'rejected') throw new AppError('CONFLICT', 409, 'This plan was discarded.');
}

const slideExpiry = (now: Date) => new Date(now.getTime() + PROPOSAL_TTL_MS);

/** Runs one AI step: quota check, call, usage record, and AI errors mapped to the API envelope. */
export async function aiStep<T>(
  deps: AiServiceDeps,
  actor: Actor,
  proposalId: Types.ObjectId | null,
  step: 'intake' | 'outline' | 'task_batch' | 'assist' | 'modify',
  now: Date,
  run: (planner: Planner) => Promise<T>,
): Promise<T> {
  const planner = requirePlanner(deps);
  const heavy = step === 'outline' || step === 'modify';
  await assertQuota(actor, deps.quotas, heavy ? 'generation' : 'request', now);
  const ctx = {
    actor,
    proposalId,
    requestType: step,
    model: step === 'intake' || step === 'assist' ? planner.models.light : planner.models.main,
    promptVersion: PROMPT_VERSIONS[step],
  };
  try {
    const result = await run(planner);
    await recordUsage(ctx, result, now);
    return result;
  } catch (err) {
    await recordUsage(ctx, err, now);
    throw aiErrorToAppError(err);
  }
}

// ---------------------------------------------------------------- intake

export async function intake(
  deps: AiServiceDeps,
  actor: Actor,
  input: IntakeRequest,
  now: Date,
): Promise<Proposal> {
  let existing: ProposalRow | null = null;
  if (input.proposalId) {
    existing = await loadOwn(actor, new Types.ObjectId(input.proposalId));
    if (existing.status !== 'clarifying')
      throw new AppError('CONFLICT', 409, 'This plan is past the questions step.');
  }
  const prompt = existing?.input.prompt ?? input.prompt;
  const options = (existing?.input.options ?? input.options) as IntakeRequest['options'];
  const answers = (input.answers ?? []).map((a) => ({
    question: existing?.input.questions.find((q) => q.id === a.questionId)?.text ?? a.questionId,
    answer: a.answer,
  }));
  const proposalId = existing?._id ?? new Types.ObjectId();

  const result = await aiStep(deps, actor, proposalId, 'intake', now, (planner) =>
    planner.intake({
      prompt,
      options: {
        ...(options.durationWeeks ? { durationWeeks: options.durationWeeks } : {}),
        ...(options.minutesPerDay ? { minutesPerDay: options.minutesPerDay } : {}),
        ...(options.studyDays ? { studyDays: options.studyDays } : {}),
        ...(options.extraInstructions ? { extraInstructions: options.extraInstructions } : {}),
      },
      answers,
    }),
  );
  // After one round of answers we proceed with the best brief, never loop on questions.
  const clarifying = result.data.status === 'needs_clarification' && answers.length === 0;
  const startDate = options.startDate ?? todayIn(actor.timezone, now);
  const update = {
    status: clarifying ? 'clarifying' : 'draft',
    'input.prompt': prompt,
    'input.options': options,
    'input.questions': clarifying ? result.data.questions : [],
    'input.answers': answers,
    startDate,
    brief: result.data.brief,
    expiresAt: slideExpiry(now),
  };
  await AiProposal.updateOne(
    { _id: proposalId },
    { $set: update, $setOnInsert: { userId: actor.userId, kind: 'new_tracker', revision: 0 } },
    { upsert: true },
  );
  return toProposalDto(await loadOwn(actor, proposalId));
}

// ---------------------------------------------------------------- outline & tasks

export async function generateOutline(
  deps: AiServiceDeps,
  actor: Actor,
  id: Types.ObjectId,
  instruction: string | undefined,
  now: Date,
): Promise<Proposal> {
  const p = await loadOwn(actor, id);
  assertEditable(p);
  if (!p.brief || p.status === 'clarifying')
    throw new AppError('INVALID_STATE', 422, 'Answer the questions first.');
  const brief = p.brief;
  const result = await aiStep(deps, actor, id, 'outline', now, (planner) =>
    planner.outline(brief, instruction),
  );
  const draft = outlineToDraft(result.data, {
    startDate: p.startDate ?? todayIn(actor.timezone, now),
    studyDays: brief.studyDays,
  });
  const next = { ...p, draft };
  await AiProposal.updateOne(
    { _id: id, userId: actor.userId },
    {
      $set: {
        draft,
        status: needsTasks(next) ? 'draft' : 'ready',
        'input.instruction': instruction ?? '',
        expiresAt: slideExpiry(now),
      },
      $inc: { revision: 1 },
    },
  );
  return toProposalDto(await loadOwn(actor, id));
}

export async function generateFirstTasks(
  deps: AiServiceDeps,
  actor: Actor,
  id: Types.ObjectId,
  now: Date,
): Promise<Proposal> {
  const p = await loadOwn(actor, id);
  assertEditable(p);
  if (!p.draft || !p.brief) throw new AppError('INVALID_STATE', 422, 'Generate the outline first.');
  if (!needsTasks(p))
    throw new AppError('INVALID_STATE', 422, 'This plan already has its first tasks.');
  const draft = structuredClone(p.draft);
  const brief = p.brief;
  const calendar = { startDate: draft.startDate, studyDays: brief.studyDays };
  const outline = draftToOutline(draft);
  const result = await aiStep(deps, actor, id, 'task_batch', now, (planner) =>
    planner.firstBatch(brief, outline, calendar),
  );
  applyBatch(draft, result.data, calendar, result.window);
  await AiProposal.updateOne(
    { _id: id, userId: actor.userId },
    { $set: { draft, status: 'ready', expiresAt: slideExpiry(now) }, $inc: { revision: 1 } },
  );
  return toProposalDto(await loadOwn(actor, id));
}

/** Replaces the generated tasks of one milestone (within the already-planned window). */
export async function regenerateMilestone(
  deps: AiServiceDeps,
  actor: Actor,
  id: Types.ObjectId,
  milestoneRef: string,
  instruction: string | undefined,
  now: Date,
): Promise<Proposal> {
  const p = await loadOwn(actor, id);
  assertEditable(p);
  if (!p.draft || !p.brief) throw new AppError('INVALID_STATE', 422, 'Generate the outline first.');
  const draft = structuredClone(p.draft);
  const index = draft.milestones.findIndex((m) => m.ref === milestoneRef);
  if (index < 0) throw new AppError('NOT_FOUND', 404, 'Milestone not found in this plan.');
  if (!draft.generatedThrough)
    throw new AppError(
      'INVALID_STATE',
      422,
      'Generate the first tasks before regenerating a milestone.',
    );
  const outline = draftToOutline(draft);
  const m = outline.milestones[index]!;
  const startWeek = index === 0 ? 1 : outline.milestones[index - 1]!.endWeek + 1;
  const plannedWeek = weekOf(draft.startDate, draft.generatedThrough);
  const window = {
    fromWeek: Math.min(startWeek, m.endWeek),
    toWeek: Math.min(m.endWeek, plannedWeek),
  };
  if (window.fromWeek > plannedWeek) {
    throw new AppError('INVALID_STATE', 422, 'Tasks for this milestone come in a later batch.');
  }
  const brief = p.brief;
  const calendar = { startDate: draft.startDate, studyDays: brief.studyDays };
  // Only this milestone is in scope for the model.
  const scoped = { ...outline, milestones: [{ ...m }] };
  const result = await aiStep(deps, actor, id, 'task_batch', now, (planner) =>
    planner.batch(brief, scoped, calendar, window, instruction),
  );
  const removed = new Set(
    draft.tasks.filter((t) => t.milestoneRef === milestoneRef).map((t) => t.ref),
  );
  draft.tasks = draft.tasks
    .filter((t) => !removed.has(t.ref))
    .map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => !removed.has(d)) }));
  const generatedThrough = draft.generatedThrough;
  applyBatch(draft, result.data, calendar, window, `r${p.revision + 1}_`);
  draft.generatedThrough = generatedThrough; // regenerating doesn't extend the planned window
  await AiProposal.updateOne(
    { _id: id, userId: actor.userId },
    { $set: { draft, expiresAt: slideExpiry(now) }, $inc: { revision: 1 } },
  );
  return toProposalDto(await loadOwn(actor, id));
}

// ---------------------------------------------------------------- edits, reject

function draftIssuesToError(draft: NewTrackerDraft): void {
  const errors = validateDraft(draft).filter((i) => i.severity === 'error');
  if (!errors.length) return;
  const fieldErrors: Record<string, string[]> = {};
  for (const e of errors) (fieldErrors[e.path] ??= []).push(e.message);
  throw new AppError('VALIDATION_ERROR', 400, errors[0]!.message, fieldErrors);
}

export async function getProposal(
  actor: Actor,
  id: Types.ObjectId,
  now: Date = new Date(),
): Promise<Proposal> {
  return toProposalDto(await loadOwn(actor, id), now);
}

/** Your in-progress plans (not saved or discarded), most recently changed first. */
export async function listOpenProposals(actor: Actor, now: Date): Promise<ProposalSummary[]> {
  const rows = await AiProposal.find({
    userId: actor.userId,
    kind: 'new_tracker',
    status: { $in: ['clarifying', 'draft', 'ready', 'failed'] },
  })
    .sort({ updatedAt: -1 })
    .limit(20)
    .lean<ProposalRow[]>();
  return rows.map((p) => ({
    id: p._id.toHexString(),
    status: p.status,
    title: p.draft?.title ?? null,
    prompt: p.input.prompt.slice(0, 200),
    generation: generationDto(p, now),
    updatedAt: (p.updatedAt ?? now).toISOString(),
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
  }));
}

/** Autosave of user edits: validated, optimistic concurrency on `revision`. */
export async function patchDraft(
  actor: Actor,
  id: Types.ObjectId,
  draft: NewTrackerDraft,
  revision: number,
  now: Date,
): Promise<Proposal> {
  const p = await loadOwn(actor, id);
  assertEditable(p);
  if (!p.draft) throw new AppError('INVALID_STATE', 422, 'There is no draft to edit yet.');
  draftIssuesToError(draft);
  const res = await AiProposal.updateOne(
    { _id: id, userId: actor.userId, revision, status: { $in: ['draft', 'ready'] } },
    { $set: { draft, expiresAt: slideExpiry(now) }, $inc: { revision: 1 } },
  );
  if (res.matchedCount === 0)
    throw new AppError('CONFLICT', 409, 'This plan changed in another tab. Reload to continue.');
  return toProposalDto(await loadOwn(actor, id));
}

export async function rejectProposal(actor: Actor, id: Types.ObjectId): Promise<void> {
  const p = await loadOwn(actor, id);
  assertEditable(p);
  await AiProposal.updateOne({ _id: id, userId: actor.userId }, { $set: { status: 'rejected' } });
}

// ---------------------------------------------------------------- save (apply)

/**
 * Creates the tracker from the approved draft. Everything happens in one transaction that starts by
 * atomically claiming the proposal and removing its expiresAt (DATABASE §2.14), so the TTL index can
 * never delete an applied or in-flight proposal; if anything fails, the claim rolls back too.
 */
export async function saveFromProposal(
  actor: Actor,
  input: { proposalId: string; revision: number; draft: NewTrackerDraft },
  now: Date,
  hooks: { beforeCommit?: (session: ClientSession) => Promise<void> } = {},
): Promise<TrackerDto> {
  const id = new Types.ObjectId(input.proposalId);
  const draft = NewTrackerDraftSchema.parse(input.draft); // defence in depth (route already parsed)
  draftIssuesToError(draft);

  const trackerId = await withTransaction(async (session) => {
    const claimed = await AiProposal.findOneAndUpdate(
      {
        _id: id,
        userId: actor.userId,
        kind: 'new_tracker',
        status: { $in: ['draft', 'ready'] },
        revision: input.revision,
        expiresAt: { $gt: new Date(now.getTime() + APPLY_SAFETY_MARGIN_MS) },
      },
      { $set: { status: 'applying', draft }, $unset: { expiresAt: 1 } },
      { session, new: true },
    ).lean<ProposalRow>();
    if (!claimed) throw await claimFailure(actor, id, input.revision, now);

    const tid = await createTrackerFromDraft(actor, draft, claimed, now, session);
    await AiProposal.updateOne(
      { _id: id },
      { $set: { status: 'applied', appliedAt: now, appliedTrackerId: tid } },
      { session },
    );
    if (hooks.beforeCommit) await hooks.beforeCommit(session);
    return tid;
  });
  const tracker = await Tracker.findById(trackerId).lean<TrackerDoc>();
  return toTrackerDto(tracker!, 'owner');
}

async function claimFailure(
  actor: Actor,
  id: Types.ObjectId,
  revision: number,
  now: Date,
): Promise<AppError> {
  const p = await AiProposal.findOne({ _id: id, userId: actor.userId }).lean<ProposalRow>();
  // Not yours, or already removed by the TTL index after expiring.
  if (!p)
    return new AppError('NOT_FOUND', 404, 'This plan no longer exists (it may have expired).');
  if (p.status === 'applied' || p.status === 'applying')
    return new AppError('CONFLICT', 409, 'This plan has already been saved.');
  if (p.status === 'rejected') return new AppError('CONFLICT', 409, 'This plan was discarded.');
  if (p.status === 'clarifying')
    return new AppError('INVALID_STATE', 422, 'Answer the questions first.');
  if (p.revision !== revision)
    return new AppError('CONFLICT', 409, 'This plan changed in another tab. Reload to continue.');
  if (!p.expiresAt || p.expiresAt.getTime() <= now.getTime() + APPLY_SAFETY_MARGIN_MS) {
    return new AppError('PROPOSAL_EXPIRED', 410, 'This plan expired. Please generate it again.');
  }
  return new AppError('CONFLICT', 409, 'This plan cannot be saved right now.');
}

async function createTrackerFromDraft(
  actor: Actor,
  d: NewTrackerDraft,
  proposal: ProposalRow,
  now: Date,
  session: ClientSession,
): Promise<Types.ObjectId> {
  const trackerId = new Types.ObjectId();
  const ids = new Map<string, Types.ObjectId>();
  const idFor = (ref: string) => {
    if (!ids.has(ref)) ids.set(ref, new Types.ObjectId());
    return ids.get(ref)!;
  };
  const isMoney = (kind: string) => kind === 'currency';

  await Tracker.create(
    [
      {
        _id: trackerId,
        ownerId: actor.userId,
        title: d.title,
        description: d.description,
        goal: d.goal,
        category: d.category,
        startDate: d.startDate,
        targetDate: d.targetDate,
        configuration: {
          modules: d.modules,
          progress: {
            model: d.progressModel,
            metricKey: d.progressMetricKey,
            skipped: 'incomplete',
          },
          // Money is stored in minor units (DATABASE §1).
          metrics: d.metrics.map((m) => ({
            key: m.key,
            label: m.label,
            kind: m.kind,
            unit: isMoney(m.kind) ? null : m.unit,
            currency: isMoney(m.kind) ? (m.unit ?? null) : null,
            aggregation: m.aggregation,
            target:
              m.targetValue !== null && m.targetDirection
                ? {
                    value: isMoney(m.kind) ? Math.round(m.targetValue * 100) : m.targetValue,
                    direction: m.targetDirection,
                  }
                : null,
            baseline:
              m.baseline === null
                ? null
                : isMoney(m.kind)
                  ? Math.round(m.baseline * 100)
                  : m.baseline,
          })),
        },
        planning: d.generatedThrough
          ? {
              generatedThrough: d.generatedThrough,
              batchWeeks: d.batchWeeks,
              brief: proposal.brief,
            }
          : null,
        source: { kind: 'ai', proposalId: proposal._id },
      },
    ],
    { session },
  );
  await TrackerMember.create([{ trackerId, userId: actor.userId, role: 'owner' }], { session });

  if (d.sections.length) {
    await Section.insertMany(
      d.sections.map((s, i) => ({
        _id: idFor(s.ref),
        trackerId,
        title: s.title,
        description: s.description,
        order: i,
      })),
      { session },
    );
  }
  if (d.milestones.length) {
    await Milestone.insertMany(
      d.milestones.map((m, i) => ({
        _id: idFor(m.ref),
        trackerId,
        sectionId: m.sectionRef ? idFor(m.sectionRef) : null,
        title: m.title,
        description: m.description,
        dueDate: m.dueDate,
        order: i,
        weight: m.weight,
        completionCriteria: m.completionCriteria,
        plannedTopics: m.plannedTopics,
      })),
      { session },
    );
  }
  if (d.tasks.length) {
    const orderInMilestone = new Map<string, number>();
    await Task.insertMany(
      d.tasks.map((t) => {
        const key = t.milestoneRef ?? '';
        const order = orderInMilestone.get(key) ?? 0;
        orderInMilestone.set(key, order + 1);
        const milestone = d.milestones.find((m) => m.ref === t.milestoneRef);
        return {
          _id: idFor(t.ref),
          trackerId,
          milestoneId: t.milestoneRef ? idFor(t.milestoneRef) : null,
          sectionId: milestone?.sectionRef ? idFor(milestone.sectionRef) : null,
          title: t.title,
          // AI resources are names only (no URLs, to avoid invented links); kept in the description.
          description: t.resources.length
            ? `${t.description}\n\nResources: ${t.resources.join('; ')}`.trim()
            : t.description,
          completionCriteria: t.completionCriteria,
          priority: t.priority,
          dueDate: t.dueDate,
          estimatedMinutes: t.estimatedMinutes,
          order,
          dependencies: t.dependsOn.map(idFor),
          source: { kind: 'ai' },
        };
      }),
      { session },
    );
  }
  if (d.habits.length) {
    await Habit.insertMany(
      d.habits.map((h, i) => ({
        trackerId,
        title: h.title,
        description: h.description,
        schedule: {
          type: h.scheduleType,
          weekdays: h.weekdays,
          timesPerWeek: h.timesPerWeek,
          intervalDays: h.intervalDays,
        },
        startDate: d.startDate,
        endDate: d.targetDate,
        metricKeys: h.metricKeys,
        target: h.target,
        order: i,
      })),
      { session },
    );
  }
  await logActivity(
    {
      userId: actor.userId,
      trackerId,
      action: 'tracker.created',
      entity: { type: 'tracker', id: trackerId },
      description: `Created tracker "${d.title}" from an AI plan`,
      metadata: {
        source: 'ai',
        proposalId: proposal._id,
        tasks: d.tasks.length,
        milestones: d.milestones.length,
      },
    },
    session,
  );
  await refreshProgress(trackerId, now, session);
  return trackerId;
}
