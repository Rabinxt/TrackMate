/** Analytics responses (Phase 8). Every number is computed by the server from stored facts. */
import { z } from 'zod';
import { MILESTONE_STATUSES } from '../constants/enums.js';

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const AnalyticsQuerySchema = z
  .object({ range: z.enum(ANALYTICS_RANGES).default('30d') })
  .strict();

const day = z.string();
const ActivityDaySchema = z.object({
  date: day,
  tasks: z.number(),
  checkIns: z.number(),
  logs: z.number(),
});
const ActivityWeekSchema = z.object({
  weekStart: day,
  tasks: z.number(),
  checkIns: z.number(),
  logs: z.number(),
});
const MinutesDaySchema = z.object({
  date: day,
  taskMinutes: z.number(),
  loggedMinutes: z.number(),
});
const MinutesWeekSchema = z.object({
  weekStart: day,
  taskMinutes: z.number(),
  loggedMinutes: z.number(),
});

export const TrackerAnalyticsSchema = z.object({
  range: z.object({ key: z.enum(ANALYTICS_RANGES), from: day, to: day, today: day }),
  summary: z.object({
    tasksCompleted: z.number(),
    tasksCompletedTotal: z.number(),
    /** Completed tasks with a due date that were done on or before it; null without any. */
    onTimeRate: z.number().nullable(),
    taskMinutes: z.number(),
    loggedMinutes: z.number(),
    checkInsDone: z.number(),
    activeDays: z.number(),
  }),
  progress: z.object({
    /** Daily actual progress (null before the first recorded snapshot) and expected progress. */
    points: z.array(
      z.object({ date: day, percent: z.number().nullable(), expected: z.number().nullable() }),
    ),
    firstRecorded: day.nullable(),
  }),
  activity: z.object({ days: z.array(ActivityDaySchema), weeks: z.array(ActivityWeekSchema) }),
  time: z.object({
    days: z.array(MinutesDaySchema),
    weeks: z.array(MinutesWeekSchema),
    /** Completed tasks with both an estimate and actual minutes. */
    estimates: z.object({ tasks: z.number(), estimated: z.number(), actual: z.number() }),
  }),
  milestones: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      percent: z.number(),
      status: z.enum(MILESTONE_STATUSES),
      dueDate: day.nullable(),
      completedOn: day.nullable(),
      /** Completed by its due date (null when not completed or without a due date). */
      onTime: z.boolean().nullable(),
    }),
  ),
  metrics: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      kind: z.string(),
      unit: z.string().nullable(),
      currency: z.string().nullable(),
      aggregation: z.string(),
      /** `total` = running total (sum metrics); `value` = the day's value. Display units. */
      series: z.enum(['total', 'value']),
      target: z.number().nullable(),
      points: z.array(z.object({ date: day, value: z.number() })),
    }),
  ),
  habits: z.array(
    z.object({
      habitId: z.string(),
      title: z.string(),
      unit: z.enum(['days', 'weeks']),
      currentStreak: z.number(),
      longestStreak: z.number(),
      completionRate: z.number().nullable(),
      /** Last 26 weeks, oldest first, with the state of each day. */
      days: z.array(
        z.object({
          date: day,
          state: z.enum([
            'done',
            'skipped',
            'missed',
            'pending',
            'not_scheduled',
            'future',
            'before_start',
          ]),
        }),
      ),
    }),
  ),
});
export type TrackerAnalytics = z.infer<typeof TrackerAnalyticsSchema>;

export const WorkspaceAnalyticsSchema = z.object({
  range: z.object({ key: z.enum(ANALYTICS_RANGES), from: day, to: day, today: day }),
  summary: z.object({
    tasksCompleted: z.number(),
    checkInsDone: z.number(),
    taskMinutes: z.number(),
    /** Minutes logged through duration metrics; shown beside task time, never added to it. */
    loggedMinutes: z.number(),
    activeDays: z.number(),
  }),
  activity: z.object({ days: z.array(ActivityDaySchema), weeks: z.array(ActivityWeekSchema) }),
  trackers: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string(),
      percent: z.number(),
      expectedPercent: z.number().nullable(),
      isEmpty: z.boolean(),
      tasksCompleted: z.number(),
      taskMinutes: z.number(),
      loggedMinutes: z.number(),
    }),
  ),
});
export type WorkspaceAnalytics = z.infer<typeof WorkspaceAnalyticsSchema>;
