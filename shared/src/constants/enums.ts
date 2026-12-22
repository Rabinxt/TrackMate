export const TRACKER_CATEGORIES = [
  'learning',
  'habit',
  'project',
  'fitness',
  'exam',
  'personal',
  'finance',
  'custom',
] as const;
export type TrackerCategory = (typeof TRACKER_CATEGORIES)[number];

export const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PROGRESS_MODELS = ['tasks', 'milestones', 'habit', 'metric_target'] as const;
export type ProgressModel = (typeof PROGRESS_MODELS)[number];

export const METRIC_KINDS = [
  'number',
  'count',
  'duration_minutes',
  'currency',
  'rating_1_5',
  'boolean',
  'text',
] as const;
export type MetricKind = (typeof METRIC_KINDS)[number];

export const AGGREGATIONS = ['sum', 'latest', 'max', 'min', 'avg', 'none'] as const;
export type Aggregation = (typeof AGGREGATIONS)[number];

export const SCHEDULE_TYPES = ['daily', 'weekdays', 'times_per_week', 'every_n_days'] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const MILESTONE_CADENCES = ['weekly', 'every_2_weeks', 'monthly', 'unspecified'] as const;
export type MilestoneCadence = (typeof MILESTONE_CADENCES)[number];

export const SKILL_LEVELS = ['none', 'beginner', 'intermediate', 'advanced', 'unknown'] as const;

export const TASK_KINDS = [
  'learn',
  'practice',
  'build',
  'review',
  'test',
  'admin',
  'other',
] as const;

export const TRACKER_STATUSES = ['active', 'paused', 'completed', 'archived'] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];

export const TASK_STATUSES = [
  'not_started',
  'in_progress',
  'completed',
  'skipped',
  'blocked',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const MILESTONE_STATUSES = ['not_started', 'in_progress', 'completed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const ROLES = ['viewer', 'editor', 'owner'] as const;
export type Role = (typeof ROLES)[number];

/** True if `role` is at least `min` (viewer < editor < owner). */
export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(min);
}

export const SKIPPED_HANDLING = ['incomplete', 'excluded'] as const;
export type SkippedHandling = (typeof SKIPPED_HANDLING)[number];
