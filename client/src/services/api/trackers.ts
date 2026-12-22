import {
  MilestoneSchema,
  TaskSchema,
  TaskWithProgressSchema,
  TodaySchema,
  TrackerDetailSchema,
  TrackerSchema,
  type TaskCreateInput,
  type TaskUpdateInput,
  type TrackerCreateInput,
  type TrackerUpdateInput,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export interface MilestoneInput {
  title: string;
  dueDate?: string | null;
  description?: string;
  completionCriteria?: string;
}

export interface TrackerListParams {
  q?: string;
  status?: string;
  category?: string;
  sort?: 'updated' | 'deadline' | 'progress' | 'title';
  scope?: 'mine' | 'shared' | 'all';
}

export const trackersApi = {
  list: (params: TrackerListParams = {}) =>
    apiRequest(
      `/trackers?${new URLSearchParams({
        limit: '100',
        ...Object.fromEntries(Object.entries(params).filter(([, v]) => !!v)),
      })}`,
      z.array(TrackerSchema),
    ),
  update: (id: string, body: TrackerUpdateInput) =>
    apiRequest(`/trackers/${id}`, TrackerSchema, { method: 'PATCH', body }),
  get: (id: string) => apiRequest(`/trackers/${id}`, TrackerDetailSchema),
  create: (body: TrackerCreateInput) =>
    apiRequest('/trackers', TrackerSchema, { method: 'POST', body }),
  remove: (id: string) => apiRequest(`/trackers/${id}`, z.undefined(), { method: 'DELETE' }),
  today: () => apiRequest('/me/today', TodaySchema),

  createMilestone: (trackerId: string, body: MilestoneInput) =>
    apiRequest(`/trackers/${trackerId}/milestones`, MilestoneSchema, { method: 'POST', body }),
  updateMilestone: (id: string, body: Partial<MilestoneInput>) =>
    apiRequest(`/milestones/${id}`, MilestoneSchema, { method: 'PATCH', body }),
  deleteMilestone: (id: string) =>
    apiRequest(`/milestones/${id}`, z.undefined(), { method: 'DELETE' }),
  setMilestoneCompleted: (id: string, completed: boolean) =>
    apiRequest(`/milestones/${id}/${completed ? 'complete' : 'reopen'}`, MilestoneSchema, {
      method: 'POST',
      body: {},
    }),

  tasks: (trackerId: string) => apiRequest(`/trackers/${trackerId}/tasks`, z.array(TaskSchema)),
  createTask: (trackerId: string, body: Partial<TaskCreateInput> & { title: string }) =>
    apiRequest(`/trackers/${trackerId}/tasks`, TaskSchema, { method: 'POST', body }),
  updateTask: (taskId: string, body: TaskUpdateInput) =>
    apiRequest(`/tasks/${taskId}`, TaskSchema, { method: 'PATCH', body }),
  completeTask: (taskId: string) =>
    apiRequest(`/tasks/${taskId}/complete`, TaskWithProgressSchema, { method: 'POST', body: {} }),
  reopenTask: (taskId: string) =>
    apiRequest(`/tasks/${taskId}/reopen`, TaskWithProgressSchema, { method: 'POST', body: {} }),
  deleteTask: (taskId: string) =>
    apiRequest(`/tasks/${taskId}`, z.undefined(), { method: 'DELETE' }),
};
