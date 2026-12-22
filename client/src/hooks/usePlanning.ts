import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  planningApi,
  type HabitInput,
  type MetricInput,
  type ProgressModel,
} from '@/services/api/planning';
import { keys } from './useTrackers';

export const planningKeys = {
  notes: (trackerId: string) => ['notes', trackerId] as const,
  activity: (trackerId: string) => ['activity', trackerId] as const,
  batch: (trackerId: string) => ['task-batch', trackerId] as const,
};

export const useNotes = (trackerId: string) =>
  useQuery({
    queryKey: planningKeys.notes(trackerId),
    queryFn: () => planningApi.notes(trackerId),
  });

export const useActivity = (trackerId: string) =>
  useQuery({
    queryKey: planningKeys.activity(trackerId),
    queryFn: () => planningApi.activity(trackerId),
  });

/** Paged activity for a tracker, or your feed across trackers. */
export const useActivityFeed = (trackerId?: string) =>
  useInfiniteQuery({
    queryKey: trackerId ? [...planningKeys.activity(trackerId), 'paged'] : ['activity', 'me'],
    queryFn: ({ pageParam }) => planningApi.activityPage({ trackerId }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useAllNotes = (q: { q?: string; trackerId?: string; taskId?: string }) =>
  useInfiniteQuery({
    queryKey: ['notes', 'all', q],
    queryFn: ({ pageParam }) => planningApi.allNotes({ ...q, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useCalendar = (q: { from: string; to: string; trackerId?: string }) =>
  useQuery({ queryKey: ['calendar', q], queryFn: () => planningApi.calendar(q) });

export const useOpenBatch = (trackerId: string, enabled: boolean) =>
  useQuery({
    queryKey: planningKeys.batch(trackerId),
    queryFn: () => planningApi.openBatch(trackerId),
    enabled,
  });

/** Anything that changes the tracker: detail (habits, metrics, progress), tasks, lists, feed. */
function useInvalidateTracker() {
  const qc = useQueryClient();
  return (trackerId: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.tracker(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.tasks(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.trackers }),
      qc.invalidateQueries({ queryKey: keys.today }),
      qc.invalidateQueries({ queryKey: planningKeys.activity(trackerId) }),
    ]);
}

export function useNoteMutations(trackerId: string) {
  const qc = useQueryClient();
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['notes'] }), // this tracker's and the Notes page
      qc.invalidateQueries({ queryKey: planningKeys.activity(trackerId) }),
    ]);
  return {
    create: useMutation({
      mutationFn: (v: { title: string; content: string; taskId?: string }) =>
        planningApi.createNote(trackerId, v),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: (v: { id: string; title: string; content: string }) =>
        planningApi.updateNote(v.id, { title: v.title, content: v.content }),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: planningApi.deleteNote, onSuccess: refresh }),
  };
}

export function useHabitMutations(trackerId: string) {
  const invalidate = useInvalidateTracker();
  const done = () => invalidate(trackerId);
  return {
    create: useMutation({
      mutationFn: (v: HabitInput) => planningApi.createHabit(trackerId, v),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: (v: { id: string; body: Partial<HabitInput> }) =>
        planningApi.updateHabit(v.id, v.body),
      onSuccess: done,
    }),
    archive: useMutation({ mutationFn: planningApi.archiveHabit, onSuccess: done }),
    createMetric: useMutation({
      mutationFn: (v: MetricInput) => planningApi.createMetric(trackerId, v),
      onSuccess: done,
    }),
    setTarget: useMutation({
      mutationFn: (v: {
        key: string;
        target: { value: number; direction: 'increase' | 'decrease' } | null;
      }) => planningApi.updateMetric(trackerId, v.key, { target: v.target }),
      onSuccess: done,
    }),
    setProgress: useMutation({
      mutationFn: (v: { model: ProgressModel; metricKey?: string }) =>
        planningApi.setProgress(trackerId, v),
      onSuccess: done,
    }),
  };
}

export function useBatchMutations(trackerId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateTracker();
  const setBatch = (data: unknown) => qc.setQueryData(planningKeys.batch(trackerId), data);
  return {
    generate: useMutation({
      mutationFn: (v: { weeks: number; signal?: AbortSignal }) =>
        planningApi.generateBatch(trackerId, v.weeks, v.signal),
      onSuccess: setBatch,
    }),
    apply: useMutation({
      mutationFn: (v: {
        id: string;
        acceptedRefs: string[];
        edits: Record<string, { title?: string }>;
      }) => planningApi.applyBatch(v.id, { acceptedRefs: v.acceptedRefs, edits: v.edits }),
      onSuccess: () => {
        setBatch(null);
        return invalidate(trackerId);
      },
    }),
    reject: useMutation({
      mutationFn: planningApi.rejectBatch,
      onSuccess: () => setBatch(null),
    }),
  };
}
