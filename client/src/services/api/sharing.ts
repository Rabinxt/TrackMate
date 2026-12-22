import {
  HabitMemberProgressSchema,
  InvitationCreatedSchema,
  InvitationPreviewSchema,
  InvitationSchema,
  MemberSchema,
  PublicProfileSchema,
  type InviteRole,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

const Joined = z.object({ trackerId: z.string() });

/** Phase 9: members, roles and invitations. */
export const sharingApi = {
  members: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/members`, z.array(MemberSchema)),
  setRole: (trackerId: string, userId: string, role: InviteRole) =>
    apiRequest(`/trackers/${trackerId}/members/${userId}`, z.array(MemberSchema), {
      method: 'PATCH',
      body: { role },
    }),
  remove: (trackerId: string, userId: string) =>
    apiRequest(`/trackers/${trackerId}/members/${userId}`, z.undefined(), { method: 'DELETE' }),
  leave: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/leave`, z.undefined(), { method: 'POST', body: {} }),
  transfer: (trackerId: string, userId: string) =>
    apiRequest(`/trackers/${trackerId}/transfer`, z.array(MemberSchema), {
      method: 'POST',
      body: { userId },
    }),
  invitations: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/invitations`, z.array(InvitationSchema)),
  invite: (trackerId: string, body: { role: InviteRole; username?: string }) =>
    apiRequest(`/trackers/${trackerId}/invitations`, InvitationCreatedSchema, {
      method: 'POST',
      body,
    }),
  revoke: (id: string) => apiRequest(`/invitations/${id}`, z.undefined(), { method: 'DELETE' }),
  mine: () => apiRequest('/me/invitations', z.array(InvitationSchema)),
  respond: (id: string, accept: boolean) =>
    apiRequest(`/invitations/${id}/${accept ? 'accept' : 'decline'}`, Joined, {
      method: 'POST',
      body: {},
    }),
  preview: (token: string) => apiRequest(`/invitations/by-token/${token}`, InvitationPreviewSchema),
  acceptToken: (token: string) =>
    apiRequest(`/invitations/by-token/${token}/accept`, Joined, { method: 'POST', body: {} }),
  profile: (username: string) =>
    apiRequest(`/users/by-username/${encodeURIComponent(username)}`, PublicProfileSchema),
  habitMembers: (habitId: string) =>
    apiRequest(`/habits/${habitId}/members-progress`, z.array(HabitMemberProgressSchema)),
};
