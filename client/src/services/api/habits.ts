import {
  EntrySchema,
  HabitStatsSchema,
  type CheckInUpsert,
  type EntryCreate,
  type EntryValue,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export const habitsApi = {
  stats: (habitId: string) => apiRequest(`/habits/${habitId}/stats`, HabitStatsSchema),
  checkIn: (
    habitId: string,
    date: string,
    body: Partial<CheckInUpsert> & { status: 'done' | 'skipped' },
  ) => apiRequest(`/habits/${habitId}/checkins/${date}`, EntrySchema, { method: 'PUT', body }),
  undoCheckIn: (habitId: string, date: string) =>
    apiRequest(`/habits/${habitId}/checkins/${date}`, z.undefined(), { method: 'DELETE' }),
  entries: (trackerId: string) =>
    apiRequest(`/trackers/${trackerId}/entries?kind=log&limit=50`, z.array(EntrySchema)),
  createEntry: (
    trackerId: string,
    body: Pick<EntryCreate, 'date'> & { values: EntryValue[]; note?: string },
  ) => apiRequest(`/trackers/${trackerId}/entries`, EntrySchema, { method: 'POST', body }),
  deleteEntry: (entryId: string) =>
    apiRequest(`/entries/${entryId}`, z.undefined(), { method: 'DELETE' }),
};
