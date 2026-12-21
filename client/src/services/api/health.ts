import { HealthSchema, ReadinessSchema } from '@trackmate/shared';
import { apiRequest } from './client';

export const healthApi = {
  live: (signal?: AbortSignal) => apiRequest('/health', HealthSchema, { signal }),
  ready: (signal?: AbortSignal) => apiRequest('/health/ready', ReadinessSchema, { signal }),
};
