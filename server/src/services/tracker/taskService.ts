/**
 * Tasks (ARCHITECTURE §3.1). Every status change goes through setStatus: completion fields,
 * activity history and progress are updated in one transaction. Deletes are soft.
 */
import type { ClientSession, Types } from 'mongoose';
import type { z } from 'zod';
import {
  todayIn,
  type Task as TaskDto,
  type TaskCreateInput,
  type TaskListQuerySchema,
  type TaskStatus,
  type TaskUpdateInput,
} from '@trackmate/shared';
import { Milestone, Section, Task, type TaskDoc } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { toMilestoneProgressDto, toTaskDto } from '../../utils/dto.js';
import { oid } from '../../utils/ids.js';
import { decodeCursor, page } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/transaction.js';
import { refreshProgress, summary } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';

const taskNotFound = () => new AppError('NOT_FOUND', 404, 'Task not found.');
const invalid = (field: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { [field]: [message] });

async function liveIds(trackerId: Types.ObjectId): Promise<Set<string>> {
  const rows = await Task.find({ trackerId, deletedAt: null }).select('_id').lean();
  return new Set(rows.map((r) => r._id.toHexString()));
}

/** Loads a live task and checks the actor's role on its tracker (404 for non-members). */
async function loadTask(actor: Actor, taskId: Types.ObjectId, min: 'viewer' | 'editor') {
  const task = await Task.findOne({ _id: taskId, deletedAt: null }).lean<TaskDoc>();
  if (!task) throw taskNotFound();
  try {
    const access = await requireTrackerRole(actor, task.trackerId, min);
    return { task, ...access };
  } catch (err) {
    if ((err as AppError).status === 404) throw taskNotFound();
    throw err;
  }
}

async function assertRefs(
  trackerId: Types.ObjectId,
  refs: { milestoneId?: string | null; sectionId?: string | null },
): Promise<void> {
  if (refs.milestoneId && !(await Milestone.exists({ _id: oid(refs.milestoneId), trackerId }))) {
    throw invalid('milestoneId', 'Not a milestone of this tracker');
  }
  if (refs.sectionId && !(await Section.exists({ _id: oid(refs.sectionId), trackerId }))) {
    throw invalid('sectionId', 'Not a section of this tracker');
  }
}

/** Dependencies must be live tasks of the same tracker, not the task itself, and acyclic. */
async function assertDependencies(
  trackerId: Types.ObjectId,
  taskId: Types.ObjectId | null,
  deps: string[],
): Promise<void> {
  if (!deps.length) return;
  if (taskId && deps.includes(taskId.toHexString()))
    throw invalid('dependencies', 'A task cannot depend on itself');
  const tasks = await Task.find({ trackerId, deletedAt: null }).select('_id dependencies').lean();
  const graph = new Map(
    tasks.map((t) => [t._id.toHexString(), t.dependencies.map((d) => d.toHexString())]),
  );
  for (const d of deps)
    if (!graph.has(d)) throw invalid('dependencies', 'Dependencies must be tasks of this tracker');
  if (!taskId) return; // a new task cannot close a cycle
  graph.set(taskId.toHexString(), deps);
  // Is taskId reachable from any of its new dependencies?
  const target = taskId.toHexString();
  const seen = new Set<string>();
  const stack = [...deps];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === target)
      throw new AppError('INVALID_STATE', 422, 'These dependencies would create a cycle.', {
        dependencies: ['Creates a cycle'],
      });
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(graph.get(id) ?? []));
  }
}

export async function listTasks(
  actor: Actor,
  trackerId: Types.ObjectId,
  q: z.infer<typeof TaskListQuerySchema>,
) {
  await requireTrackerRole(actor, trackerId, 'viewer');
  const filter: Record<string, unknown> = { trackerId, deletedAt: null };
  if (q.status) filter.status = q.status;
  if (q.milestoneId) filter.milestoneId = oid(q.milestoneId);
  if (q.dueFrom || q.dueTo) {
    filter.dueDate = {
      ...(q.dueFrom ? { $gte: q.dueFrom } : {}),
      ...(q.dueTo ? { $lte: q.dueTo } : {}),
    };
  }
  const offset = decodeCursor(q.cursor);
  const [docs, live] = await Promise.all([
    Task.find(filter)
      .sort({ order: 1, createdAt: 1, _id: 1 })
      .skip(offset)
      .limit(q.limit + 1)
      .lean<TaskDoc[]>(),
    liveIds(trackerId),
  ]);
  return page(
    docs.map((d) => toTaskDto(d, live)),
    offset,
    q.limit,
  );
}

export async function getTask(actor: Actor, taskId: Types.ObjectId): Promise<TaskDto> {
  const { task } = await loadTask(actor, taskId, 'viewer');
  return toTaskDto(task, await liveIds(task.trackerId));
}

export async function createTask(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: TaskCreateInput,
  now: Date,
) {
  await requireTrackerRole(actor, trackerId, 'editor');
  await assertRefs(trackerId, input);
  await assertDependencies(trackerId, null, input.dependencies);
  const last = await Task.findOne({
    trackerId,
    milestoneId: input.milestoneId ? oid(input.milestoneId) : null,
  })
    .sort({ order: -1 })
    .select('order')
    .lean();
  const id = await withTransaction(async (session) => {
    const [doc] = await Task.create(
      [
        {
          ...input,
          trackerId,
          milestoneId: input.milestoneId ? oid(input.milestoneId) : null,
          sectionId: input.sectionId ? oid(input.sectionId) : null,
          dependencies: input.dependencies.map(oid),
          order: (last?.order ?? -1) + 1,
        },
      ],
      { session },
    );
    await refreshProgress(trackerId, now, session); // a new task changes the denominator
    return doc!._id;
  });
  const created = await Task.findById(id).lean<TaskDoc>();
  return toTaskDto(created!, await liveIds(trackerId));
}

async function applyStatus(
  task: TaskDoc,
  status: TaskStatus,
  actor: Actor,
  now: Date,
  extra: { actualMinutes?: number },
  session: ClientSession,
): Promise<void> {
  if (status === task.status && extra.actualMinutes === undefined) return;
  const set: Record<string, unknown> = { status };
  if (extra.actualMinutes !== undefined) set.actualMinutes = extra.actualMinutes;
  if (status === 'completed' && task.status !== 'completed') {
    set.completedAt = now;
    set.completedOn = todayIn(actor.timezone, now); // the completer's calendar day
    set.completedBy = actor.userId;
  } else if (status !== 'completed' && task.status === 'completed') {
    set.completedAt = null;
    set.completedOn = null;
    set.completedBy = null;
  }
  await Task.updateOne({ _id: task._id }, { $set: set }, { session });
  if (status !== task.status) {
    const action =
      status === 'completed'
        ? 'task.completed'
        : task.status === 'completed'
          ? 'task.reopened'
          : 'task.status_changed';
    await logActivity(
      {
        userId: actor.userId,
        trackerId: task.trackerId,
        action,
        entity: { type: 'task', id: task._id },
        description: `${action === 'task.completed' ? 'Completed' : action === 'task.reopened' ? 'Reopened' : 'Updated'} "${task.title}"`,
        metadata: { from: task.status, to: status },
      },
      session,
    );
  }
}

/** Complete / reopen / any status change, plus updated tracker progress for the UI. */
export async function setTaskStatus(
  actor: Actor,
  taskId: Types.ObjectId,
  status: TaskStatus,
  now: Date,
  extra: { actualMinutes?: number } = {},
) {
  const { task } = await loadTask(actor, taskId, 'editor');
  const progress = await withTransaction(async (session) => {
    await applyStatus(task, status, actor, now, extra, session);
    return refreshProgress(task.trackerId, now, session);
  });
  const updated = await Task.findById(taskId).lean<TaskDoc>();
  return {
    task: toTaskDto(updated!, await liveIds(task.trackerId)),
    progress: summary(progress),
    // So the UI can update milestone percentages together with the tracker's (Phase 6).
    milestones: progress.milestones.map((m) => ({ id: m.id, progress: toMilestoneProgressDto(m) })),
  };
}

export async function updateTask(
  actor: Actor,
  taskId: Types.ObjectId,
  input: TaskUpdateInput,
  now: Date,
): Promise<TaskDto> {
  const { task } = await loadTask(actor, taskId, 'editor');
  await assertRefs(task.trackerId, input);
  if (input.dependencies) await assertDependencies(task.trackerId, task._id, input.dependencies);
  const { status, ...fields } = input;
  const set: Record<string, unknown> = { ...fields };
  if (fields.milestoneId !== undefined)
    set.milestoneId = fields.milestoneId ? oid(fields.milestoneId) : null;
  if (fields.sectionId !== undefined)
    set.sectionId = fields.sectionId ? oid(fields.sectionId) : null;
  if (fields.dependencies) set.dependencies = fields.dependencies.map(oid);
  await withTransaction(async (session) => {
    if (Object.keys(set).length) await Task.updateOne({ _id: taskId }, { $set: set }, { session });
    if (status !== undefined) await applyStatus(task, status, actor, now, {}, session);
    const affectsProgress =
      status !== undefined || set.weight !== undefined || set.milestoneId !== undefined;
    if (affectsProgress) await refreshProgress(task.trackerId, now, session);
  });
  const updated = await Task.findById(taskId).lean<TaskDoc>();
  return toTaskDto(updated!, await liveIds(task.trackerId));
}

/** Soft delete: leaves history intact and drops the task from progress. */
export async function deleteTask(actor: Actor, taskId: Types.ObjectId, now: Date): Promise<void> {
  const { task } = await loadTask(actor, taskId, 'editor');
  await withTransaction(async (session) => {
    await Task.updateOne({ _id: taskId }, { deletedAt: now }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId: task.trackerId,
        action: 'task.deleted',
        entity: { type: 'task', id: taskId },
        description: `Deleted "${task.title}"`,
        metadata: { status: task.status },
      },
      session,
    );
    await refreshProgress(task.trackerId, now, session);
  });
}
