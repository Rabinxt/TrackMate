/** Sharing (Phase 9): invitations, members and roles, per-member habit progress. All strict. */
import { z } from 'zod';
import { ROLES } from '../constants/enums.js';
import { UsernameSchema } from './auth.js';
import { ObjectIdStringSchema } from './common.js';

export const INVITE_ROLES = ['editor', 'viewer'] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
export const INVITATION_TTL_DAYS = 7;

export const InvitationCreateSchema = z
  .object({
    role: z.enum(INVITE_ROLES),
    /** Invite a specific user; without it the invitation is a single-use link. */
    username: UsernameSchema.optional(),
  })
  .strict();

/** Link tokens are 32 random bytes, base64url. */
export const InviteTokenParams = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();

const Person = z.object({ id: z.string(), name: z.string(), username: z.string() });

export const InvitationSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  trackerTitle: z.string(),
  role: z.enum(INVITE_ROLES),
  kind: z.enum(['link', 'username']),
  invitee: Person.nullable(),
  invitedBy: Person,
  status: z.enum(['pending', 'accepted', 'declined', 'revoked', 'expired']),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof InvitationSchema>;

export const InvitationCreatedSchema = z.object({
  invitation: InvitationSchema,
  /** Link invitations only: the URL to share. Shown once; only its hash is stored. */
  url: z.string().nullable(),
});

/** What someone holding a link sees before accepting. */
export const InvitationPreviewSchema = z.object({
  trackerTitle: z.string(),
  invitedBy: z.string(),
  role: z.enum(INVITE_ROLES),
  status: z.enum(['pending', 'accepted', 'declined', 'revoked', 'expired']),
  expiresAt: z.string(),
  /** True when the viewer is already a member (accepting would do nothing). */
  alreadyMember: z.boolean(),
});
export type InvitationPreview = z.infer<typeof InvitationPreviewSchema>;

export const MemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  username: z.string(),
  role: z.enum(ROLES),
  joinedAt: z.string(),
  isMe: z.boolean(),
});
export type Member = z.infer<typeof MemberSchema>;

export const MemberParams = z
  .object({ id: ObjectIdStringSchema, userId: ObjectIdStringSchema })
  .strict();
export const MemberRoleUpdateSchema = z.object({ role: z.enum(INVITE_ROLES) }).strict();
export const TransferOwnershipSchema = z.object({ userId: ObjectIdStringSchema }).strict();

export const PublicProfileSchema = Person;
export const UsernameParams = z.object({ username: UsernameSchema }).strict();

export const HabitMemberProgressSchema = z.object({
  userId: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  isMe: z.boolean(),
  /** Period progress (whole period, or the last 30 days for open-ended habits). */
  done: z.number(),
  total: z.number(),
  percent: z.number(),
  unit: z.enum(['days', 'weeks']),
  currentStreak: z.number(),
  completionRate: z.number().nullable(),
});
export type HabitMemberProgress = z.infer<typeof HabitMemberProgressSchema>;
