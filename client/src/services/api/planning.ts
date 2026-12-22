import {
  ActivitySchema,
  CalendarSchema,
  HabitSchema,
  MetricSchema,
  NoteSchema,
  TaskBatchProposalSchema,
  TrackerSchema,
  type HabitCreate,
  type MetricCreate,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiPage, apiRequest } from './client';

/** Drops empty values so they aren't sent as query parameters. */
const clean = (o: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));

export type HabitInput = Omit<HabitCreate, 'description' | 'metricKeys' | 'target'> &
  Partial<Pick<HabitCreate, 'description' | 'metricKeys' | 'target'>>;
export type MetricInput = Pick<MetricCreate, 'label' | 'kind'> &
  Partial<Omit<MetricCreate, 'label' | 'kind'>>;
export type ProgressModel = 'tasks' | 'milestones' | 'habit' | 'metric_target';

/** Phase 5b: notes, activity, manual habit/metric setup, progress settings, next task batch. */
export const planningApi = {
  notes: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/notes?limit=100`, z.array(NoteSchema)),
  /** All notes you can see, paged (Notes page). */
  allNotes: (q: { q?: string; trackerId?: string; taskId?: string; cursor?: string }) =>
    apiPage(`/notes?${new URLSearchParams({ limit: '30', ...clean(q) })}`, NoteSchema),
  activityPage: (scope: { trackerId?: string }, cursor?: string) =>
    apiPage(
      `${scope.trackerId ? `/trackers/${scope.trackerId}/activity` : '/me/activity'}?${new URLSearchParams({ limit: '30', ...clean({ cursor }) })}`,
      ActivitySchema,
    ),
  calendar: (q: { from: string; to: string; trackerId?: string }) =>
    apiRequest(`/me/calendar?${new URLSearchParams(clean(q))}`, CalendarSchema),
  createNote: (trackerId: string, body: { title: string; content: string; taskId?: string }) =>
    apiRequest(`/trackers/${trackerId}/notes`, NoteSchema, { method: 'POST', body }),
  updateNote: (noteId: string, body: { title?: string; content?: string }) =>
    apiRequest(`/notes/${noteId}`, NoteSchema, { method: 'PATCH', body }),
  deleteNote: (noteId: string) =>
    apiRequest(`/notes/${noteId}`, z.undefined(), { method: 'DELETE' }),

  activity: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/activity?limit=30`, z.array(ActivitySchema)),

  createHabit: (trackerId: string, body: HabitInput) =>
    apiRequest(`/trackers/${trackerId}/habits`, HabitSchema, { method: 'POST', body }),
  updateHabit: (habitId: string, body: Partial<HabitInput>) =>
    apiRequest(`/habits/${habitId}`, HabitSchema, { method: 'PATCH', body }),
  archiveHabit: (habitId: string) =>
    apiRequest(`/habits/${habitId}/archive`, z.undefined(), { method: 'POST', body: {} }),
  createMetric: (trackerId: string, body: MetricInput) =>
    apiRequest(`/trackers/${trackerId}/metrics`, MetricSchema, { method: 'POST', body }),
  updateMetric: (
    trackerId: string,
    key: string,
    body: { target?: { value: number; direction: 'increase' | 'decrease' } | null },
  ) => apiRequest(`/trackers/${trackerId}/metrics/${key}`, MetricSchema, { method: 'PATCH', body }),
  setProgress: (trackerId: string, progress: { model: ProgressModel; metricKey?: string }) =>
    apiRequest(`/trackers/${trackerId}`, TrackerSchema, { method: 'PATCH', body: { progress } }),

  openBatch: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/ai/task-batch`, TaskBatchProposalSchema.nullable()),
  generateBatch: (trackerId: string, weeks: number, signal?: AbortSignal) =>
    apiRequest(`/trackers/${trackerId}/ai/task-batch`, TaskBatchProposalSchema, {
      method: 'POST',
      body: { weeks },
      signal,
    }),
  applyBatch: (
    batchId: string,
    body: { acceptedRefs: string[]; edits: Record<string, { title?: string }> },
  ) =>
    apiRequest(
      `/ai/batches/${batchId}/apply`,
      z.object({ applied: z.number(), plannedThrough: z.string() }),
      { method: 'POST', body },
    ),
  rejectBatch: (batchId: string) =>
    apiRequest(`/ai/batches/${batchId}/reject`, z.undefined(), { method: 'POST', body: {} }),
};
