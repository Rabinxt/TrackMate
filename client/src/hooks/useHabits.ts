import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EntryValue } from '@trackmate/shared';
import { habitsApi } from '@/services/api/habits';
import { keys } from './useTrackers';

export const habitKeys = {
  stats: (habitId: string) => ['habit-stats', habitId] as const,
  entries: (trackerId: string) => ['entries', trackerId] as const,
};

export const useHabitStats = (habitId: string) =>
  useQuery({ queryKey: habitKeys.stats(habitId), queryFn: () => habitsApi.stats(habitId) });

export const useEntries = (trackerId: string) =>
  useQuery({ queryKey: habitKeys.entries(trackerId), queryFn: () => habitsApi.entries(trackerId) });

/** After a check-in or entry: stats, tracker (progress + metric totals), lists and today. */
function useInvalidateTracking() {
  const qc = useQueryClient();
  return (trackerId: string, habitId?: string) =>
    Promise.all([
      habitId ? qc.invalidateQueries({ queryKey: habitKeys.stats(habitId) }) : null,
      qc.invalidateQueries({ queryKey: habitKeys.entries(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.tracker(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.trackers }),
      qc.invalidateQueries({ queryKey: keys.today }),
    ]);
}

export function useCheckIn(trackerId: string, habitId: string) {
  const invalidate = useInvalidateTracking();
  return useMutation({
    mutationFn: (v: {
      date: string;
      status: 'done' | 'skipped';
      values?: EntryValue[];
      note?: string;
    }) =>
      habitsApi.checkIn(habitId, v.date, {
        status: v.status,
        values: v.values ?? [],
        note: v.note ?? '',
      }),
    onSettled: () => invalidate(trackerId, habitId),
  });
}

export function useUndoCheckIn(trackerId: string, habitId: string) {
  const invalidate = useInvalidateTracking();
  return useMutation({
    mutationFn: (date: string) => habitsApi.undoCheckIn(habitId, date),
    onSettled: () => invalidate(trackerId, habitId),
  });
}

export function useCreateEntry(trackerId: string) {
  const invalidate = useInvalidateTracking();
  return useMutation({
    mutationFn: (v: { date: string; values: EntryValue[]; note?: string }) =>
      habitsApi.createEntry(trackerId, v),
    onSuccess: () => invalidate(trackerId),
  });
}

export function useDeleteEntry(trackerId: string) {
  const invalidate = useInvalidateTracking();
  return useMutation({
    mutationFn: (entryId: string) => habitsApi.deleteEntry(entryId),
    onSuccess: () => invalidate(trackerId),
  });
}
