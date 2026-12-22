/**
 * Sharing (Phase 9): invitations (single-use links or a named user), members and roles, leaving,
 * ownership transfer, and per-member habit progress. Every change is authorised here and logged
 * as tracker activity (the audit trail). Link tokens are 32 random bytes; only their SHA-256 hash
 * is stored and the token is shown once.
 */
import { randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import {
  habitPeriodProgress,
  habitStats,
  INVITATION_TTL_DAYS,
  todayIn,
  type HabitMemberProgress,
  type Invitation as InvitationDto,
  type InvitationPreview,
  type InviteRole,
  type Member,
} from '@trackmate/shared';
import {
  Habit,
  Invitation,
  Tracker,
  TrackerMember,
  User,
  type HabitDoc,
  type InvitationDoc,
} from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { withTransaction } from '../../utils/transaction.js';
import { hashToken } from '../auth/authService.js';
import { refreshProgress } from '../progress/progressService.js';
import { requireTrackerRole } from './access.js';
import { logActivity } from './activity.js';
import { checkInMaps, habitWindow } from './trackingData.js';

const MAX_PENDING = 20;
const invitationNotFound = () =>
  new AppError('NOT_FOUND', 404, 'This invitation does not exist or is no longer available.');

type UserLite = { _id: Types.ObjectId; name: string; username: string };
async function people(ids: Types.ObjectId[]): Promise<Map<string, UserLite>> {
  const users = await User.find({ _id: { $in: ids } })
    .select('name username')
    .lean<UserLite[]>();
  return new Map(users.map((u) => [u._id.toHexString(), u]));
}
const person = (u: UserLite | undefined) =>
  u
    ? { id: u._id.toHexString(), name: u.name, username: u.username }
    : { id: '', name: 'Unknown', username: '' };

const effectiveStatus = (
  i: Pick<InvitationDoc, 'status' | 'expiresAt'>,
  now: Date,
): InvitationDto['status'] =>
  i.status === 'pending' && i.expiresAt.getTime() <= now.getTime() ? 'expired' : i.status;

async function toDtos(rows: InvitationDoc[], now: Date): Promise<InvitationDto[]> {
  const ids = rows.flatMap((r) => [r.invitedBy, ...(r.inviteeUserId ? [r.inviteeUserId] : [])]);
  const [users, trackers] = await Promise.all([
    people(ids),
    Tracker.find({ _id: { $in: rows.map((r) => r.trackerId) } })
      .select('title')
      .lean(),
  ]);
  const titles = new Map(trackers.map((t) => [t._id.toHexString(), t.title]));
  return rows.map((r) => ({
    id: r._id.toHexString(),
    trackerId: r.trackerId.toHexString(),
    trackerTitle: titles.get(r.trackerId.toHexString()) ?? 'Tracker',
    role: r.role as InviteRole,
    kind: r.inviteeUserId ? 'username' : 'link',
    invitee: r.inviteeUserId ? person(users.get(r.inviteeUserId.toHexString())) : null,
    invitedBy: person(users.get(r.invitedBy.toHexString())),
    status: effectiveStatus(r, now),
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

// ---------------------------------------------------------------- profiles and members

export async function profileByUsername(username: string) {
  const u = await User.findOne({ username }).select('name username').lean<UserLite>();
  if (!u) throw new AppError('NOT_FOUND', 404, 'No one has that username.');
  return person(u);
}

export async function listMembers(actor: Actor, trackerId: Types.ObjectId): Promise<Member[]> {
  await requireTrackerRole(actor, trackerId, 'viewer');
  const rows = await TrackerMember.find({ trackerId }).lean();
  const users = await people(rows.map((r) => r.userId));
  const order = { owner: 0, editor: 1, viewer: 2 } as const;
  return rows
    .map((r) => {
      const u = users.get(r.userId.toHexString());
      return {
        userId: r.userId.toHexString(),
        name: u?.name ?? 'Unknown',
        username: u?.username ?? '',
        role: r.role,
        joinedAt: (r.joinedAt ?? new Date(0)).toISOString(),
        isMe: r.userId.equals(actor.userId),
      };
    })
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
}

async function targetMember(trackerId: Types.ObjectId, userId: Types.ObjectId) {
  const m = await TrackerMember.findOne({ trackerId, userId }).lean();
  if (!m) throw new AppError('NOT_FOUND', 404, 'That person is not a member of this tracker.');
  return m;
}

export async function updateMemberRole(
  actor: Actor,
  trackerId: Types.ObjectId,
  userId: Types.ObjectId,
  role: InviteRole,
  now: Date,
): Promise<Member[]> {
  await requireTrackerRole(actor, trackerId, 'owner');
  const m = await targetMember(trackerId, userId);
  if (m.role === 'owner')
    throw new AppError(
      'CONFLICT',
      409,
      "The owner's role can't be changed; transfer ownership instead.",
    );
  if (m.role !== role) {
    const u = (await people([userId])).get(userId.toHexString());
    await withTransaction(async (session) => {
      await TrackerMember.updateOne({ _id: m._id }, { $set: { role } }, { session });
      await logActivity(
        {
          userId: actor.userId,
          trackerId,
          action: 'member.role_changed',
          description: `Changed ${u?.name ?? 'a member'} from ${m.role} to ${role}`,
          metadata: { memberId: userId, from: m.role, to: role },
          audit: true,
        },
        session,
      );
      await refreshProgress(trackerId, now, session); // editors count towards habit progress
    });
  }
  return listMembers(actor, trackerId);
}

export async function removeMember(
  actor: Actor,
  trackerId: Types.ObjectId,
  userId: Types.ObjectId,
  now: Date,
): Promise<void> {
  await requireTrackerRole(actor, trackerId, 'owner');
  if (userId.equals(actor.userId))
    throw new AppError(
      'CONFLICT',
      409,
      'Transfer ownership before leaving, or delete the tracker.',
    );
  const m = await targetMember(trackerId, userId);
  const u = (await people([userId])).get(userId.toHexString());
  await withTransaction(async (session) => {
    await TrackerMember.deleteOne({ _id: m._id }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'member.removed',
        description: `Removed ${u?.name ?? 'a member'} (${m.role})`,
        metadata: { memberId: userId, role: m.role },
        audit: true,
      },
      session,
    );
    await refreshProgress(trackerId, now, session);
  });
}

export async function leaveTracker(
  actor: Actor,
  trackerId: Types.ObjectId,
  now: Date,
): Promise<void> {
  const { role } = await requireTrackerRole(actor, trackerId, 'viewer');
  if (role === 'owner')
    throw new AppError(
      'CONFLICT',
      409,
      'Transfer ownership to another member before leaving, or delete the tracker.',
    );
  await withTransaction(async (session) => {
    await TrackerMember.deleteOne({ trackerId, userId: actor.userId }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'member.left',
        description: `Left the tracker (${role})`,
        audit: true,
      },
      session,
    );
    await refreshProgress(trackerId, now, session);
  });
}

export async function transferOwnership(
  actor: Actor,
  trackerId: Types.ObjectId,
  userId: Types.ObjectId,
  now: Date,
): Promise<Member[]> {
  await requireTrackerRole(actor, trackerId, 'owner');
  if (userId.equals(actor.userId))
    throw new AppError('VALIDATION_ERROR', 400, 'You already own this tracker.', {
      userId: ['Choose another member'],
    });
  await targetMember(trackerId, userId);
  const u = (await people([userId])).get(userId.toHexString());
  await withTransaction(async (session) => {
    await TrackerMember.updateOne({ trackerId, userId }, { $set: { role: 'owner' } }, { session });
    await TrackerMember.updateOne(
      { trackerId, userId: actor.userId },
      { $set: { role: 'editor' } },
      { session },
    );
    await Tracker.updateOne({ _id: trackerId }, { $set: { ownerId: userId } }, { session });
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'ownership.transferred',
        description: `Made ${u?.name ?? 'a member'} the owner`,
        metadata: { to: userId },
        audit: true,
      },
      session,
    );
    await refreshProgress(trackerId, now, session); // "today" follows the owner's timezone
  });
  return listMembers(actor, trackerId);
}

// ---------------------------------------------------------------- invitations

export async function createInvitation(
  actor: Actor,
  trackerId: Types.ObjectId,
  input: { role: InviteRole; username?: string | undefined },
  now: Date,
  appOrigin: string,
): Promise<{ invitation: InvitationDto; url: string | null }> {
  await requireTrackerRole(actor, trackerId, 'owner');
  const pending = await Invitation.countDocuments({
    trackerId,
    status: 'pending',
    expiresAt: { $gt: now },
  });
  if (pending >= MAX_PENDING)
    throw new AppError(
      'CONFLICT',
      409,
      `A tracker can have at most ${MAX_PENDING} open invitations. Revoke some first.`,
    );
  let inviteeUserId: Types.ObjectId | null = null;
  if (input.username) {
    const u = await User.findOne({ username: input.username }).select('_id').lean();
    if (!u)
      throw new AppError('VALIDATION_ERROR', 400, 'No one has that username.', {
        username: ['No one has that username'],
      });
    if (u._id.equals(actor.userId))
      throw new AppError('VALIDATION_ERROR', 400, "You can't invite yourself.", {
        username: ["That's you"],
      });
    if (await TrackerMember.exists({ trackerId, userId: u._id }))
      throw new AppError('CONFLICT', 409, 'That person is already a member.');
    if (
      await Invitation.exists({
        trackerId,
        inviteeUserId: u._id,
        status: 'pending',
        expiresAt: { $gt: now },
      })
    )
      throw new AppError('CONFLICT', 409, 'That person already has an open invitation.');
    inviteeUserId = u._id;
  }
  const token = randomBytes(32).toString('base64url');
  const doc = await withTransaction(async (session) => {
    const [inv] = await Invitation.create(
      [
        {
          trackerId,
          invitedBy: actor.userId,
          role: input.role,
          tokenHash: hashToken(token),
          inviteeUserId,
          expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000),
        },
      ],
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId,
        action: 'member.invited',
        description: input.username
          ? `Invited @${input.username} as ${input.role}`
          : `Created an invitation link (${input.role})`,
        entity: { type: 'invitation', id: inv!._id },
        audit: true,
      },
      session,
    );
    return inv!;
  });
  const [dto] = await toDtos([doc.toObject() as InvitationDoc], now);
  return { invitation: dto!, url: inviteeUserId ? null : `${appOrigin}/invite/${token}` };
}

export async function listInvitations(
  actor: Actor,
  trackerId: Types.ObjectId,
  now: Date,
): Promise<InvitationDto[]> {
  await requireTrackerRole(actor, trackerId, 'owner');
  const rows = await Invitation.find({ trackerId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean<InvitationDoc[]>();
  return toDtos(rows, now);
}

export async function revokeInvitation(actor: Actor, invitationId: Types.ObjectId): Promise<void> {
  const inv = await Invitation.findById(invitationId).lean<InvitationDoc>();
  if (!inv) throw invitationNotFound();
  await requireTrackerRole(actor, inv.trackerId, 'owner').catch((err: AppError) => {
    throw err.status === 404 ? invitationNotFound() : err;
  });
  if (inv.status !== 'pending')
    throw new AppError('CONFLICT', 409, 'Only open invitations can be revoked.');
  await Invitation.updateOne(
    { _id: inv._id },
    { $set: { status: 'revoked', respondedAt: new Date() } },
  );
  await logActivity({
    userId: actor.userId,
    trackerId: inv.trackerId,
    action: 'invitation.revoked',
    description: 'Revoked an invitation',
    entity: { type: 'invitation', id: inv._id },
    audit: true,
  });
}

/** Invitations sent to me by username. */
export async function myInvitations(actor: Actor, now: Date): Promise<InvitationDto[]> {
  const rows = await Invitation.find({
    inviteeUserId: actor.userId,
    status: 'pending',
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .lean<InvitationDoc[]>();
  return toDtos(rows, now);
}

async function byToken(token: string): Promise<InvitationDoc> {
  const inv = await Invitation.findOne({
    tokenHash: hashToken(token),
    inviteeUserId: null,
  }).lean<InvitationDoc>();
  if (!inv) throw invitationNotFound();
  return inv;
}

export async function previewInvitation(
  actor: Actor | undefined,
  token: string,
  now: Date,
): Promise<InvitationPreview> {
  const inv = await byToken(token);
  const [tracker, users] = await Promise.all([
    Tracker.findById(inv.trackerId).select('title').lean(),
    people([inv.invitedBy]),
  ]);
  if (!tracker) throw invitationNotFound();
  return {
    trackerTitle: tracker.title,
    invitedBy: users.get(inv.invitedBy.toHexString())?.name ?? 'Someone',
    role: inv.role as InviteRole,
    status: effectiveStatus(inv, now),
    expiresAt: inv.expiresAt.toISOString(),
    alreadyMember:
      !!actor && !!(await TrackerMember.exists({ trackerId: inv.trackerId, userId: actor.userId })),
  };
}

async function join(actor: Actor, inv: InvitationDoc, now: Date): Promise<{ trackerId: string }> {
  if (await TrackerMember.exists({ trackerId: inv.trackerId, userId: actor.userId }))
    throw new AppError('CONFLICT', 409, 'You are already a member of this tracker.');
  await withTransaction(async (session) => {
    // Atomic: a single-use invitation can be accepted once.
    const claimed = await Invitation.findOneAndUpdate(
      { _id: inv._id, status: 'pending', expiresAt: { $gt: now } },
      { $set: { status: 'accepted', acceptedBy: actor.userId, respondedAt: now } },
      { session, new: true },
    ).lean();
    if (!claimed)
      throw new AppError(
        'INVITATION_UNAVAILABLE',
        410,
        'This invitation has expired or was already used.',
      );
    await TrackerMember.create(
      [
        {
          trackerId: inv.trackerId,
          userId: actor.userId,
          role: inv.role,
          invitedBy: inv.invitedBy,
          joinedAt: now,
        },
      ],
      { session },
    );
    await logActivity(
      {
        userId: actor.userId,
        trackerId: inv.trackerId,
        action: 'member.joined',
        description: `Joined as ${inv.role}`,
        entity: { type: 'invitation', id: inv._id },
        audit: true,
      },
      session,
    );
    if (inv.role === 'editor') await refreshProgress(inv.trackerId, now, session);
  });
  return { trackerId: inv.trackerId.toHexString() };
}

export async function acceptByToken(actor: Actor, token: string, now: Date) {
  return join(actor, await byToken(token), now);
}

export async function respondToInvitation(
  actor: Actor,
  invitationId: Types.ObjectId,
  accept: boolean,
  now: Date,
) {
  const inv = await Invitation.findOne({
    _id: invitationId,
    inviteeUserId: actor.userId,
  }).lean<InvitationDoc>();
  if (!inv) throw invitationNotFound();
  if (accept) return join(actor, inv, now);
  const done = await Invitation.updateOne(
    { _id: inv._id, status: 'pending' },
    { $set: { status: 'declined', respondedAt: now } },
  );
  if (!done.modifiedCount)
    throw new AppError('INVITATION_UNAVAILABLE', 410, 'This invitation is no longer open.');
  await logActivity({
    userId: actor.userId,
    trackerId: inv.trackerId,
    action: 'invitation.declined',
    description: 'Declined an invitation',
    entity: { type: 'invitation', id: inv._id },
    audit: true,
  });
  return { trackerId: inv.trackerId.toHexString() };
}

// ---------------------------------------------------------------- per-member habit progress

export async function habitMembersProgress(
  actor: Actor,
  habitId: Types.ObjectId,
  now: Date,
): Promise<HabitMemberProgress[]> {
  const habit = await Habit.findOne({ _id: habitId, archivedAt: null }).lean<HabitDoc>();
  if (!habit) throw new AppError('NOT_FOUND', 404, 'Habit not found.');
  await requireTrackerRole(actor, habit.trackerId, 'viewer').catch((err: AppError) => {
    throw err.status === 404 ? new AppError('NOT_FOUND', 404, 'Habit not found.') : err;
  });
  const members = await TrackerMember.find({
    trackerId: habit.trackerId,
    role: { $in: ['owner', 'editor'] },
  }).lean();
  const users = await User.find({ _id: { $in: members.map((m) => m.userId) } })
    .select('name timezone preferences')
    .lean();
  const byId = new Map(users.map((u) => [u._id.toHexString(), u]));
  const maps = await checkInMaps(
    [habit._id],
    members.map((m) => m.userId),
  );
  const rows = await Promise.all(
    members.map((m) => {
      const u = byId.get(m.userId.toHexString());
      const today = todayIn(u?.timezone ?? 'UTC', now);
      const w = habitWindow(habit, (u?.preferences?.weekStartsOn === 7 ? 7 : 1) as 1 | 7);
      const map = maps(habit._id, m.userId);
      const p = habitPeriodProgress(w, map, today);
      const s = habitStats(w, map, today);
      return {
        userId: m.userId.toHexString(),
        name: u?.name ?? 'Unknown',
        role: m.role,
        isMe: m.userId.equals(actor.userId),
        done: p.done,
        total: p.total,
        percent: p.percent,
        unit: s.unit,
        currentStreak: s.currentStreak,
        completionRate: s.completionRate,
      };
    }),
  );
  return rows.sort(
    (a, b) =>
      Number(b.isMe) - Number(a.isMe) || b.percent - a.percent || a.name.localeCompare(b.name),
  );
}
