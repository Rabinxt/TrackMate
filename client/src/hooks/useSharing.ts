import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InviteRole } from '@trackmate/shared';
import { sharingApi } from '@/services/api/sharing';
import { keys, useInvalidateTracker } from './useTrackers';

export const sharingKeys = {
  members: (trackerId: string) => ['members', trackerId] as const,
  invitations: (trackerId: string) => ['invitations', trackerId] as const,
  mine: ['invitations', 'mine'] as const,
  habitMembers: (habitId: string) => ['habit-members', habitId] as const,
};

export const useMembers = (trackerId: string) =>
  useQuery({
    queryKey: sharingKeys.members(trackerId),
    queryFn: () => sharingApi.members(trackerId),
  });
export const useTrackerInvitations = (trackerId: string, enabled: boolean) =>
  useQuery({
    queryKey: sharingKeys.invitations(trackerId),
    queryFn: () => sharingApi.invitations(trackerId),
    enabled,
  });
export const useMyInvitations = () =>
  useQuery({ queryKey: sharingKeys.mine, queryFn: sharingApi.mine });
export const useHabitMembers = (habitId: string) =>
  useQuery({
    queryKey: sharingKeys.habitMembers(habitId),
    queryFn: () => sharingApi.habitMembers(habitId),
  });

export function useSharingMutations(trackerId: string) {
  const qc = useQueryClient();
  const invalidateTracker = useInvalidateTracker();
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: sharingKeys.members(trackerId) }),
      qc.invalidateQueries({ queryKey: sharingKeys.invitations(trackerId) }),
      qc.invalidateQueries({ queryKey: ['activity'] }),
      qc.invalidateQueries({ queryKey: ['habit-members'] }),
      invalidateTracker(trackerId), // roles change habit progress and what this user may do
    ]);
  return {
    invite: useMutation({
      mutationFn: (v: { role: InviteRole; username?: string }) => sharingApi.invite(trackerId, v),
      onSuccess: refresh,
    }),
    revoke: useMutation({ mutationFn: sharingApi.revoke, onSuccess: refresh }),
    setRole: useMutation({
      mutationFn: (v: { userId: string; role: InviteRole }) =>
        sharingApi.setRole(trackerId, v.userId, v.role),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (userId: string) => sharingApi.remove(trackerId, userId),
      onSuccess: refresh,
    }),
    transfer: useMutation({
      mutationFn: (userId: string) => sharingApi.transfer(trackerId, userId),
      onSuccess: refresh,
    }),
    leave: useMutation({
      mutationFn: () => sharingApi.leave(trackerId),
      onSuccess: () => {
        qc.removeQueries({ queryKey: keys.tracker(trackerId) });
        return qc.invalidateQueries({ queryKey: keys.trackers });
      },
    }),
  };
}

/** Accept or decline an invitation from the inbox (or accept a link). */
export function useInvitationResponse() {
  const qc = useQueryClient();
  const done = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: sharingKeys.mine }),
      qc.invalidateQueries({ queryKey: keys.trackers }),
      qc.invalidateQueries({ queryKey: keys.today }),
    ]);
  return {
    respond: useMutation({
      mutationFn: (v: { id: string; accept: boolean }) => sharingApi.respond(v.id, v.accept),
      onSuccess: done,
    }),
    acceptToken: useMutation({ mutationFn: sharingApi.acceptToken, onSuccess: done }),
  };
}
