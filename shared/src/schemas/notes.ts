/** Notes, activity, manual habit/metric setup, and next-batch proposals (Phase 5b). All strict. */
import { z } from 'zod';
import {
  AGGREGATIONS,
  METRIC_KINDS,
  PRIORITIES,
  SCHEDULE_TYPES,
  TASK_STATUSES,
} from '../constants/enums.js';
import { CalendarDateSchema, ObjectIdStringSchema } from './common.js';

// ---------------------------------------------------------------- notes

export const NoteCreateSchema = z
  .object({
    title: z.string().trim().max(160).default(''),
    content: z.string().trim().min(1, 'Write something').max(20_000),
    taskId: ObjectIdStringSchema.nullable().default(null),
  })
  .strict();
export const NoteUpdateSchema = z
  .object({
    title: z.string().trim().max(160).optional(),
    content: z.string().trim().min(1, 'Write something').max(20_000).optional(),
  })
  .strict();
export const NoteListQuerySchema = z
  .object({
    trackerId: ObjectIdStringSchema.optional(),
    taskId: ObjectIdStringSchema.optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
  })
  .strict();
export const NoteSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  taskId: z.string().nullable(),
  title: z.string(),
  content: z.string(),
  author: z.object({ id: z.string(), name: z.string() }),
  /** True when the viewer wrote it (only authors may edit or delete). */
  mine: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Note = z.infer<typeof NoteSchema>;

// ---------------------------------------------------------------- activity

export const ActivityQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    cursor: z.string().max(200).optional(),
  })
  .strict();
export const ActivitySchema = z.object({
  id: z.string(),
  action: z.string(),
  description: z.string(),
  trackerId: z.string().nullable(),
  actor: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.string(),
});
export type Activity = z.infer<typeof ActivitySchema>;

// ---------------------------------------------------------------- manual habits & metrics

export const MetricKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Use lowercase letters, numbers and _');

export const MetricCreateSchema = z
  .object({
    key: MetricKeySchema.optional(), // derived from the label when omitted
    label: z.string().trim().min(1, 'Required').max(60),
    kind: z.enum(METRIC_KINDS),
    unit: z.string().trim().max(20).nullable().default(null),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code')
      .nullable()
      .default(null),
    aggregation: z.enum(AGGREGATIONS).optional(),
    target: z
      .object({ value: z.number().finite(), direction: z.enum(['increase', 'decrease']) })
      .strict()
      .nullable()
      .default(null),
    baseline: z.number().finite().nullable().default(null),
  })
  .strict();
export type MetricCreate = z.infer<typeof MetricCreateSchema>;

export const MetricUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    unit: z.string().trim().max(20).nullable().optional(),
    target: z
      .object({ value: z.number().finite(), direction: z.enum(['increase', 'decrease']) })
      .strict()
      .nullable()
      .optional(),
    baseline: z.number().finite().nullable().optional(),
  })
  .strict();

const ScheduleSchema = z
  .object({
    type: z.enum(SCHEDULE_TYPES),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    timesPerWeek: z.number().int().min(1).max(7).nullable().default(null),
    intervalDays: z.number().int().min(2).max(30).nullable().default(null),
  })
  .strict()
  .refine((s) => s.type !== 'weekdays' || s.weekdays.length > 0, {
    path: ['weekdays'],
    message: 'Choose at least one day',
  })
  .refine((s) => s.type !== 'times_per_week' || s.timesPerWeek !== null, {
    path: ['timesPerWeek'],
    message: 'Required',
  })
  .refine((s) => s.type !== 'every_n_days' || s.intervalDays !== null, {
    path: ['intervalDays'],
    message: 'Required',
  });

const HabitTargetSchema = z
  .object({
    metricKey: MetricKeySchema,
    value: z.number().positive(),
    period: z.enum(['day', 'week']),
  })
  .strict();

export const HabitCreateSchema = z
  .object({
    title: z.string().trim().min(1, 'Required').max(120),
    description: z.string().trim().max(1000).default(''),
    schedule: ScheduleSchema,
    startDate: CalendarDateSchema.optional(), // default: today (actor's timezone)
    /** Omitted: ends with the tracker. null: open-ended (30-day rolling progress). */
    endDate: CalendarDateSchema.nullable().optional(),
    metricKeys: z.array(MetricKeySchema).max(6).default([]),
    target: HabitTargetSchema.nullable().default(null),
  })
  .strict();
export type HabitCreate = z.infer<typeof HabitCreateSchema>;

export const HabitUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).optional(),
    schedule: ScheduleSchema.optional(),
    endDate: CalendarDateSchema.nullable().optional(),
    metricKeys: z.array(MetricKeySchema).max(6).optional(),
    target: HabitTargetSchema.nullable().optional(),
  })
  .strict();

// ---------------------------------------------------------------- next task batch

export const TaskBatchRequestSchema = z
  .object({
    weeks: z.number().int().min(1).max(4).optional(),
    instruction: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const ProposedTaskSchema = z.object({
  ref: z.string(),
  milestoneId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  dueDate: z.string().nullable(),
  estimatedMinutes: z.number().nullable(),
  priority: z.enum(PRIORITIES),
});

export const TaskBatchProposalSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  status: z.enum(['ready', 'applying', 'applied', 'rejected', 'failed']),
  window: z.object({ from: z.string(), to: z.string() }),
  tasks: z.array(ProposedTaskSchema),
  warnings: z.array(z.string()),
  expiresAt: z.string().nullable(),
});
export type TaskBatchProposal = z.infer<typeof TaskBatchProposalSchema>;

export const ApplyBatchSchema = z
  .object({
    acceptedRefs: z.array(z.string().max(60)).max(70),
    edits: z
      .record(
        z.string().max(60),
        z
          .object({
            title: z.string().trim().min(1).max(200).optional(),
            dueDate: CalendarDateSchema.nullable().optional(),
          })
          .strict(),
      )
      .default({}),
  })
  .strict();

// ---------------------------------------------------------------- calendar (Phase 6)

export const CALENDAR_MAX_DAYS = 62;

export const CalendarQuerySchema = z
  .object({
    from: CalendarDateSchema,
    to: CalendarDateSchema,
    trackerId: ObjectIdStringSchema.optional(),
  })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'Must be on or after from' });

export const CalendarDaySchema = z.object({
  date: z.string(),
  /** `upcoming` = scheduled on a future day; other states as in the habit grid. */
  state: z.enum(['done', 'skipped', 'missed', 'pending', 'upcoming']),
});

export const CalendarSchema = z.object({
  from: z.string(),
  to: z.string(),
  today: z.string(),
  tasks: z.array(
    z.object({
      id: z.string(),
      trackerId: z.string(),
      trackerTitle: z.string(),
      milestoneId: z.string().nullable(),
      title: z.string(),
      dueDate: z.string(),
      status: z.enum(TASK_STATUSES),
      priority: z.enum(PRIORITIES),
    }),
  ),
  habits: z.array(
    z.object({
      habitId: z.string(),
      trackerId: z.string(),
      trackerTitle: z.string(),
      title: z.string(),
      days: z.array(CalendarDaySchema),
    }),
  ),
});
export type CalendarData = z.infer<typeof CalendarSchema>;
