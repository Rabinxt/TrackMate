/**
 * Notes (DATABASE §2.11) and the activity feed. Notes are markdown stored as written; the client
 * renders them without raw HTML. Only the author edits or deletes a note.
 */
import { Types } from 'mongoose';
import type { z } from 'zod';
import type {
  Activity,
  ActivityQuerySchema,
  Note as NoteDto,
  NoteCreateSchema,
  NoteListQuerySchema,
  NoteUpdateSchema,
} from '@trackmate/shared';
import { ActivityLog, Note, Task, TrackerMember, User, type NoteDoc } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { decodeCursor, page } from '../../utils/pagination.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';

const noteNotFound = () => new AppError('NOT_FOUND', 404, 'Note not found.');
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function names(ids: Types.ObjectId[]): Promise<Map<string, string>> {
  const users = await User.find({ _id: { $in: ids } })
    .select('name')
    .lean();
  return new Map(users.map((u) => [u._id.toHexString(), u.name]));
}

async function toNoteDtos(docs: NoteDoc[], actor: Actor): Promise<NoteDto[]> {
  const n = await names(
    [...new Set(docs.map((d) => d.userId.toHexString()))].map((id) => new Types.ObjectId(id)),
  );
  return docs.map((d) => ({
    id: d._id.toHexString(),
    trackerId: d.trackerId.toHexString(),
    taskId: d.taskId ? d.taskId.toHexString() : null,
    title: d.title,
    content: d.content,
    author: { id: d.userId.toHexString(), name: n.get(d.userId.toHexString()) ?? 'Unknown' },
    mine: d.userId.equals(actor.userId),
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  }));
}

export async function createNote(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: z.infer<typeof NoteCreateSchema>,
): Promise<NoteDto> {
  await requireTrackerRole(actor, trackerId, 'editor');
  if (input.taskId && !(await Task.exists({ _id: input.taskId, trackerId, deletedAt: null }))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown task.', {
      taskId: ['Not a task of this tracker'],
    });
  }
  const doc = await Note.create({ ...input, trackerId, userId: actor.userId });
  await logActivity({
    userId: actor.userId,
    trackerId,
    action: 'note.created',
    entity: { type: 'note', id: doc._id },
    description: `Added a note${input.title ? ` "${input.title}"` : ''}`,
  });
  return (await toNoteDtos([doc.toObject() as NoteDoc], actor))[0]!;
}

/** All notes the actor can see (one tracker, or every tracker they belong to). */
export async function listNotes(actor: Actor, q: z.infer<typeof NoteListQuerySchema>) {
  let trackerIds: Types.ObjectId[];
  if (q.trackerId) {
    await requireTrackerRole(actor, new Types.ObjectId(q.trackerId), 'viewer');
    trackerIds = [new Types.ObjectId(q.trackerId)];
  } else {
    trackerIds = (
      await TrackerMember.find({ userId: actor.userId }).select('trackerId').lean()
    ).map((m) => m.trackerId);
  }
  const filter: Record<string, unknown> = { trackerId: { $in: trackerIds } };
  if (q.taskId) filter.taskId = new Types.ObjectId(q.taskId);
  if (q.q) {
    const re = { $regex: escapeRegex(q.q), $options: 'i' };
    filter.$or = [{ title: re }, { content: re }];
  }
  const offset = decodeCursor(q.cursor);
  const docs = await Note.find(filter)
    .sort({ updatedAt: -1, _id: -1 })
    .skip(offset)
    .limit(q.limit + 1)
    .lean<NoteDoc[]>();
  return page(await toNoteDtos(docs, actor), offset, q.limit);
}

async function loadOwnNote(actor: Actor, noteId: Types.ObjectId): Promise<NoteDoc> {
  const note = await Note.findById(noteId).lean<NoteDoc>();
  if (!note) throw noteNotFound();
  try {
    await requireTrackerRole(actor, note.trackerId, 'editor');
  } catch (err) {
    if ((err as AppError).status === 404) throw noteNotFound();
    throw err;
  }
  // "Do not overwrite user-written notes" (spec §18): nobody edits someone else's note.
  if (!note.userId.equals(actor.userId))
    throw new AppError('FORBIDDEN', 403, 'Only the author can change this note.');
  return note;
}

export async function updateNote(
  actor: Actor,
  noteId: Types.ObjectId,
  input: z.infer<typeof NoteUpdateSchema>,
): Promise<NoteDto> {
  await loadOwnNote(actor, noteId);
  const doc = await Note.findByIdAndUpdate(noteId, { $set: input }, { new: true }).lean<NoteDoc>();
  return (await toNoteDtos([doc!], actor))[0]!;
}

export async function deleteNote(actor: Actor, noteId: Types.ObjectId): Promise<void> {
  await loadOwnNote(actor, noteId);
  await Note.deleteOne({ _id: noteId });
}

// ---------------------------------------------------------------- activity feed

async function toActivityDtos(
  rows: {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    trackerId?: Types.ObjectId | null;
    action: string;
    description: string;
    createdAt: Date;
  }[],
): Promise<Activity[]> {
  const n = await names(
    [...new Set(rows.map((r) => r.userId.toHexString()))].map((id) => new Types.ObjectId(id)),
  );
  return rows.map((r) => ({
    id: r._id.toHexString(),
    action: r.action,
    description: r.description,
    trackerId: r.trackerId ? r.trackerId.toHexString() : null,
    actor: { id: r.userId.toHexString(), name: n.get(r.userId.toHexString()) ?? 'Unknown' },
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function trackerActivity(
  actor: Actor,
  trackerId: Types.ObjectId,
  q: z.infer<typeof ActivityQuerySchema>,
) {
  await requireTrackerRole(actor, trackerId, 'viewer');
  const offset = decodeCursor(q.cursor);
  const rows = await ActivityLog.find({ trackerId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(offset)
    .limit(q.limit + 1)
    .lean();
  return page(await toActivityDtos(rows), offset, q.limit);
}

/** The actor's feed: activity on every tracker they belong to, plus their own account events. */
export async function myActivity(actor: Actor, q: z.infer<typeof ActivityQuerySchema>) {
  const trackerIds = (
    await TrackerMember.find({ userId: actor.userId }).select('trackerId').lean()
  ).map((m) => m.trackerId);
  const offset = decodeCursor(q.cursor);
  const rows = await ActivityLog.find({
    $or: [{ trackerId: { $in: trackerIds } }, { trackerId: null, userId: actor.userId }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .skip(offset)
    .limit(q.limit + 1)
    .lean();
  return page(await toActivityDtos(rows), offset, q.limit);
}
