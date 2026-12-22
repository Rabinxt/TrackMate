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
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export interface MilestoneInput {
  title: string;
  dueDate?: string | null;
}

export const trackersApi = {
  list: () => apiRequest('/trackers?limit=100', z.array(TrackerSchema)),
  get: (id: string) => apiRequest(`/trackers/${id}`, TrackerDetailSchema),
  create: (body: TrackerCreateInput) =>
    apiRequest('/trackers', TrackerSchema, { method: 'POST', body }),
  remove: (id: string) => apiRequest(`/trackers/${id}`, z.undefined(), { method: 'DELETE' }),
  today: () => apiRequest('/me/today', TodaySchema),

  createMilestone: (trackerId: string, body: MilestoneInput) =>
    apiRequest(`/trackers/${trackerId}/milestones`, MilestoneSchema, { method: 'POST', body }),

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
