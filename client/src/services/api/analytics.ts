import {
  TrackerAnalyticsSchema,
  WorkspaceAnalyticsSchema,
  type AnalyticsRange,
} from '@trackmate/shared';
import { apiRequest } from './client';

export const analyticsApi = {
  tracker: (trackerId: string, range: AnalyticsRange) =>
    apiRequest(`/trackers/${trackerId}/analytics?range=${range}`, TrackerAnalyticsSchema),
  workspace: (range: AnalyticsRange) =>
    apiRequest(`/me/analytics?range=${range}`, WorkspaceAnalyticsSchema),
};
