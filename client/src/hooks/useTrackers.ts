import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Task,
  TaskCreateInput,
  TaskUpdateInput,
  TrackerCreateInput,
  TrackerDetail,
  TrackerUpdateInput,
} from '@trackmate/shared';
import { trackersApi, type MilestoneInput, type TrackerListParams } from '@/services/api/trackers';

export const keys = {
  trackers: ['trackers'] as const,
  tracker: (id: string) => ['tracker', id] as const,
  tasks: (id: string) => ['tasks', id] as const,
  today: ['today'] as const,
};

export const useTrackers = (params: TrackerListParams = {}) =>
  useQuery({
    queryKey: Object.keys(params).length ? [...keys.trackers, params] : keys.trackers,
    queryFn: () => trackersApi.list(params),
    placeholderData: (prev) => prev, // keep the list while a new filter loads
  });
export const useToday = () => useQuery({ queryKey: keys.today, queryFn: trackersApi.today });
export const useTracker = (id: string) =>
  useQuery({ queryKey: keys.tracker(id), queryFn: () => trackersApi.get(id) });
export const useTasks = (trackerId: string) =>
  useQuery({ queryKey: keys.tasks(trackerId), queryFn: () => trackersApi.tasks(trackerId) });

/** After any plan change: the tracker (progress, milestones), its tasks, lists and today. */
export function useInvalidateTracker() {
  const qc = useQueryClient();
  return (trackerId: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.tracker(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.tasks(trackerId) }),
      qc.invalidateQueries({ queryKey: keys.trackers }),
      qc.invalidateQueries({ queryKey: keys.today }),
    ]);
}

export function useCreateTracker() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TrackerCreateInput) => trackersApi.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.trackers }),
  });
}

export function useDeleteTracker() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => trackersApi.remove(id),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: keys.tracker(id) });
      return Promise.all([
        qc.invalidateQueries({ queryKey: keys.trackers }),
        qc.invalidateQueries({ queryKey: keys.today }),
      ]);
    },
  });
}

export function useUpdateTracker(trackerId: string) {
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (input: TrackerUpdateInput) => trackersApi.update(trackerId, input),
    onSuccess: () => invalidate(trackerId),
  });
}

export function useMilestoneMutations(trackerId: string) {
  const invalidate = useInvalidateTracker();
  const done = () => invalidate(trackerId);
  return {
    update: useMutation({
      mutationFn: (v: { id: string; body: Partial<MilestoneInput> }) =>
        trackersApi.updateMilestone(v.id, v.body),
      onSuccess: done,
    }),
    remove: useMutation({ mutationFn: trackersApi.deleteMilestone, onSuccess: done }),
    setCompleted: useMutation({
      mutationFn: (v: { id: string; completed: boolean }) =>
        trackersApi.setMilestoneCompleted(v.id, v.completed),
      onSuccess: done,
    }),
  };
}

export function useCreateMilestone(trackerId: string) {
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (input: MilestoneInput) => trackersApi.createMilestone(trackerId, input),
    onSuccess: () => invalidate(trackerId),
  });
}

export function useCreateTask(trackerId: string) {
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (input: Partial<TaskCreateInput> & { title: string }) =>
      trackersApi.createTask(trackerId, input),
    onSuccess: () => invalidate(trackerId),
  });
}

export function useUpdateTask(trackerId: string) {
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (v: { id: string; body: TaskUpdateInput }) => trackersApi.updateTask(v.id, v.body),
    onSuccess: () => invalidate(trackerId),
  });
}

export function useDeleteTask(trackerId: string) {
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (taskId: string) => trackersApi.deleteTask(taskId),
    onSuccess: () => invalidate(trackerId),
  });
}

/**
 * Complete / reopen with an optimistic checkbox. Progress comes from the server response
 * (the engine is authoritative); on error the optimistic change is rolled back.
 */
export function useToggleTask(trackerId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateTracker();
  return useMutation({
    mutationFn: (task: Task) =>
      task.status === 'completed'
        ? trackersApi.reopenTask(task.id)
        : trackersApi.completeTask(task.id),
    onMutate: async (task) => {
      await qc.cancelQueries({ queryKey: keys.tasks(trackerId) });
      const previous = qc.getQueryData<Task[]>(keys.tasks(trackerId));
      qc.setQueryData<Task[]>(keys.tasks(trackerId), (list) =>
        list?.map((t) =>
          t.id === task.id
            ? { ...t, status: task.status === 'completed' ? 'not_started' : 'completed' }
            : t,
        ),
      );
      return { previous };
    },
    onError: (_err, _task, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.tasks(trackerId), ctx.previous);
    },
    onSuccess: ({ progress, milestones }) => {
      const byId = new Map(milestones.map((m) => [m.id, m.progress]));
      qc.setQueryData<TrackerDetail>(keys.tracker(trackerId), (d) =>
        d
          ? {
              ...d,
              tracker: { ...d.tracker, progress },
              milestones: d.milestones.map((m) => ({
                ...m,
                progress: byId.get(m.id) ?? m.progress,
              })),
            }
          : d,
      );
    },
    onSettled: () => invalidate(trackerId),
  });
}
