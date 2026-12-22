import { z } from 'zod';
import {
  MILESTONE_STATUSES,
  PRIORITIES,
  PROGRESS_MODELS,
  ROLES,
  SKIPPED_HANDLING,
  TASK_STATUSES,
  TRACKER_CATEGORIES,
  TRACKER_STATUSES,
} from '../constants/enums.js';
import { CalendarDateSchema, ObjectIdStringSchema } from './common.js';

const title = (max: number) => z.string().trim().min(1, 'Required').max(max);
const optionalText = (max: number) => z.string().trim().max(max);

// ---------------------------------------------------------------- tracker

export const ProgressConfigSchema = z.object({
  model: z.enum(PROGRESS_MODELS),
  skipped: z.enum(SKIPPED_HANDLING),
});

/** As returned by the API: also names the metric that drives `metric_target` progress. */
export const ProgressConfigOutSchema = ProgressConfigSchema.extend({
  metricKey: z.string().nullable(),
});

export const TrackerCreateSchema = z
  .object({
    title: title(120),
    category: z.enum(TRACKER_CATEGORIES),
    description: optionalText(2000).default(''),
    goal: optionalText(500).default(''),
    startDate: CalendarDateSchema,
    targetDate: CalendarDateSchema.nullable().default(null),
  })
  .strict()
  .refine((t) => !t.targetDate || t.targetDate >= t.startDate, {
    path: ['targetDate'],
    message: 'Target date must be on or after the start date',
  });
export type TrackerCreateInput = z.infer<typeof TrackerCreateSchema>;

export const TrackerUpdateSchema = z
  .object({
    title: title(120).optional(),
    description: optionalText(2000).optional(),
    goal: optionalText(500).optional(),
    startDate: CalendarDateSchema.optional(),
    targetDate: CalendarDateSchema.nullable().optional(),
    // Owner only:
    status: z.enum(TRACKER_STATUSES).optional(),
    progress: ProgressConfigSchema.partial()
      .extend({ metricKey: z.string().max(40).nullable().optional() })
      .strict()
      .optional(),
  })
  .strict();
export type TrackerUpdateInput = z.infer<typeof TrackerUpdateSchema>;

export const TrackerListQuerySchema = z
  .object({
    scope: z.enum(['mine', 'shared', 'all']).default('all'),
    status: z.enum(TRACKER_STATUSES).optional(),
    category: z.enum(TRACKER_CATEGORIES).optional(),
    q: z.string().trim().max(100).optional(),
    sort: z.enum(['updated', 'deadline', 'progress', 'title']).default('updated'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
  })
  .strict();

export const ProgressSummarySchema = z.object({
  percent: z.number(),
  completed: z.number().int(),
  eligible: z.number().int(),
  isEmpty: z.boolean(),
  expectedPercent: z.number().nullable(),
});

export const TrackerSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  goal: z.string(),
  category: z.enum(TRACKER_CATEGORIES),
  status: z.enum(TRACKER_STATUSES),
  startDate: z.string(),
  targetDate: z.string().nullable(),
  progressConfig: ProgressConfigOutSchema,
  progress: ProgressSummarySchema,
  role: z.enum(ROLES),
  ownerId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Tracker = z.infer<typeof TrackerSchema>;

// ---------------------------------------------------------------- sections & milestones

export const SectionCreateSchema = z
  .object({ title: title(120), description: optionalText(1000).default('') })
  .strict();
export const SectionUpdateSchema = z
  .object({
    title: title(120).optional(),
    description: optionalText(1000).optional(),
    order: z.number().int().min(0).optional(),
  })
  .strict();
export const SectionSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  title: z.string(),
  description: z.string(),
  order: z.number().int(),
});
export type Section = z.infer<typeof SectionSchema>;

export const MilestoneCreateSchema = z
  .object({
    title: title(160),
    description: optionalText(2000).default(''),
    sectionId: ObjectIdStringSchema.nullable().default(null),
    dueDate: CalendarDateSchema.nullable().default(null),
    weight: z.number().min(0.1).max(10).default(1),
    completionCriteria: optionalText(1000).default(''),
  })
  .strict();
export const MilestoneUpdateSchema = z
  .object({
    title: title(160).optional(),
    description: optionalText(2000).optional(),
    sectionId: ObjectIdStringSchema.nullable().optional(),
    dueDate: CalendarDateSchema.nullable().optional(),
    weight: z.number().min(0.1).max(10).optional(),
    completionCriteria: optionalText(1000).optional(),
    order: z.number().int().min(0).optional(),
  })
  .strict();
export const MilestoneSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  sectionId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  dueDate: z.string().nullable(),
  weight: z.number(),
  order: z.number().int(),
  completionCriteria: z.string(),
  manuallyCompletedAt: z.string().nullable(),
  progress: z.object({
    percent: z.number(),
    completed: z.number().int(),
    eligible: z.number().int(),
    capped: z.boolean(),
    fullyPlanned: z.boolean(),
    status: z.enum(MILESTONE_STATUSES),
  }),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

const HabitScheduleOutSchema = z.object({
  type: z.enum(['daily', 'weekdays', 'times_per_week', 'every_n_days']),
  weekdays: z.array(z.number()),
  timesPerWeek: z.number().nullable(),
  intervalDays: z.number().nullable(),
});

export const HabitSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  /** In force now. */
  schedule: HabitScheduleOutSchema,
  /** Earlier schedules and when each took effect (empty until the schedule is changed). */
  scheduleHistory: z
    .array(z.object({ effectiveFrom: z.string(), schedule: HabitScheduleOutSchema }))
    .default([]),
  metricKeys: z.array(z.string()),
  target: z
    .object({ metricKey: z.string(), value: z.number(), period: z.enum(['day', 'week']) })
    .nullable(),
  startDate: z.string(),
  endDate: z.string().nullable(),
});
export type Habit = z.infer<typeof HabitSchema>;

export const MetricSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.string(),
  unit: z.string().nullable(),
  currency: z.string().nullable(),
  aggregation: z.string(),
  /** Target in display units (currency converted back from minor units). */
  target: z.object({ value: z.number(), direction: z.enum(['increase', 'decrease']) }).nullable(),
  /** Aggregated value of everything recorded so far (display units); null before any entry. */
  current: z.number().nullable(),
  /** Percent toward the target (null without a target or before any entry). */
  progress: z.number().nullable(),
});
export type Metric = z.infer<typeof MetricSchema>;

export const TrackerDetailSchema = z.object({
  tracker: TrackerSchema,
  sections: z.array(SectionSchema),
  milestones: z.array(MilestoneSchema),
  habits: z.array(HabitSchema),
  metrics: z.array(MetricSchema),
  /** AI-planned trackers: last date covered by generated tasks (later batches: Phase 5b). */
  plannedThrough: z.string().nullable(),
  /** AI-planned trackers: whether "Plan next weeks" is open today (viewer's timezone). */
  nextBatch: z
    .object({
      status: z.enum(['available', 'too_early', 'complete']),
      opensOn: z.string().nullable(),
    })
    .nullable()
    .default(null),
  source: z.enum(['manual', 'ai']),
});
export type TrackerDetail = z.infer<typeof TrackerDetailSchema>;

// ---------------------------------------------------------------- tasks

const minutes = z.number().int().min(0).max(1440);
const ResourceSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z
    .url()
    .max(2000)
    .refine((u) => /^https?:\/\//i.test(u), 'Only http(s) links'),
});

const taskFields = {
  title: title(200),
  description: optionalText(4000),
  completionCriteria: optionalText(1000),
  priority: z.enum(PRIORITIES),
  dueDate: CalendarDateSchema.nullable(),
  estimatedMinutes: minutes.nullable(),
  actualMinutes: minutes.nullable(),
  milestoneId: ObjectIdStringSchema.nullable(),
  sectionId: ObjectIdStringSchema.nullable(),
  weight: z.number().min(0.1).max(10),
  dependencies: z.array(ObjectIdStringSchema).max(10),
  resources: z.array(ResourceSchema).max(10),
  tags: z.array(z.string().trim().min(1).max(40)).max(10),
};

export const TaskCreateSchema = z
  .object({
    ...taskFields,
    description: taskFields.description.default(''),
    completionCriteria: taskFields.completionCriteria.default(''),
    priority: taskFields.priority.default('medium'),
    dueDate: taskFields.dueDate.default(null),
    estimatedMinutes: taskFields.estimatedMinutes.default(null),
    actualMinutes: taskFields.actualMinutes.default(null),
    milestoneId: taskFields.milestoneId.default(null),
    sectionId: taskFields.sectionId.default(null),
    weight: taskFields.weight.default(1),
    dependencies: taskFields.dependencies.default([]),
    resources: taskFields.resources.default([]),
    tags: taskFields.tags.default([]),
  })
  .strict();
export type TaskCreateInput = z.infer<typeof TaskCreateSchema>;

export const TaskUpdateSchema = z
  .object(taskFields)
  .partial()
  .extend({ status: z.enum(TASK_STATUSES).optional(), order: z.number().int().min(0).optional() })
  .strict();
export type TaskUpdateInput = z.infer<typeof TaskUpdateSchema>;

export const TaskCompleteSchema = z.object({ actualMinutes: minutes.optional() }).strict();

export const TaskListQuerySchema = z
  .object({
    status: z.enum(TASK_STATUSES).optional(),
    milestoneId: ObjectIdStringSchema.optional(),
    dueFrom: CalendarDateSchema.optional(),
    dueTo: CalendarDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(500),
    cursor: z.string().max(200).optional(),
  })
  .strict();

export const TaskSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  milestoneId: z.string().nullable(),
  sectionId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  completionCriteria: z.string(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES),
  dueDate: z.string().nullable(),
  estimatedMinutes: z.number().nullable(),
  actualMinutes: z.number().nullable(),
  weight: z.number(),
  order: z.number().int(),
  dependencies: z.array(z.string()),
  resources: z.array(z.object({ title: z.string(), url: z.string() })),
  tags: z.array(z.string()),
  completedAt: z.string().nullable(),
  completedOn: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Task = z.infer<typeof TaskSchema>;

/** Response of task status changes: the task plus updated tracker progress. */
export const TaskWithProgressSchema = z.object({
  task: TaskSchema,
  progress: ProgressSummarySchema,
  /** Every milestone's progress after the change. */
  milestones: z
    .array(z.object({ id: z.string(), progress: MilestoneSchema.shape.progress }))
    .default([]),
});

export const TodayItemSchema = z.object({
  task: TaskSchema,
  tracker: z.object({ id: z.string(), title: z.string() }),
  overdue: z.boolean(),
});
export const TodayHabitSchema = z.object({
  habitId: z.string(),
  title: z.string(),
  tracker: z.object({ id: z.string(), title: z.string() }),
  status: z.enum(['pending', 'done', 'skipped']),
  target: z
    .object({ metricKey: z.string(), value: z.number(), period: z.enum(['day', 'week']) })
    .nullable(),
  currentStreak: z.number().int(),
  unit: z.enum(['days', 'weeks']),
});
export const TodaySchema = z.object({
  date: z.string(),
  tasks: z.array(TodayItemSchema),
  habits: z.array(TodayHabitSchema),
});
export type Today = z.infer<typeof TodaySchema>;
