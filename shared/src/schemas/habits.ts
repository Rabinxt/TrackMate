/** Check-ins, metric entries and habit stats (DATABASE §2.9–2.10, API.md Phase 5). All strict. */
import { z } from 'zod';
import { CalendarDateSchema, ObjectIdStringSchema } from './common.js';

/** A recorded value in display units (currency in major units, e.g. 250.50). */
export const EntryValueSchema = z
  .object({
    metric: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    value: z.union([z.number().finite(), z.string().max(2000), z.boolean()]),
  })
  .strict();
export type EntryValue = z.infer<typeof EntryValueSchema>;

export const CheckInUpsertSchema = z
  .object({
    status: z.enum(['done', 'skipped']),
    values: z.array(EntryValueSchema).max(20).default([]),
    note: z.string().trim().max(1000).default(''),
  })
  .strict();
export type CheckInUpsert = z.infer<typeof CheckInUpsertSchema>;

export const DateRangeQuerySchema = z
  .object({ from: CalendarDateSchema.optional(), to: CalendarDateSchema.optional() })
  .strict();

export const EntryCreateSchema = z
  .object({
    date: CalendarDateSchema,
    values: z.array(EntryValueSchema).min(1, 'Record at least one value').max(20),
    note: z.string().trim().max(1000).default(''),
    taskId: ObjectIdStringSchema.nullable().default(null),
  })
  .strict();
export type EntryCreate = z.infer<typeof EntryCreateSchema>;

export const EntryUpdateSchema = z
  .object({
    date: CalendarDateSchema.optional(),
    values: z.array(EntryValueSchema).min(1).max(20).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const EntryListQuerySchema = z
  .object({
    from: CalendarDateSchema.optional(),
    to: CalendarDateSchema.optional(),
    metric: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,39}$/)
      .optional(),
    kind: z.enum(['checkin', 'log']).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    cursor: z.string().max(200).optional(),
  })
  .strict();

export const EntrySchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  kind: z.enum(['checkin', 'log']),
  habitId: z.string().nullable(),
  taskId: z.string().nullable(),
  date: z.string(),
  status: z.enum(['done', 'skipped']).nullable(),
  values: z.array(EntryValueSchema),
  note: z.string(),
  userId: z.string(),
  recordedAt: z.string(),
});
export type Entry = z.infer<typeof EntrySchema>;

export const DayStateSchema = z.enum([
  'done',
  'skipped',
  'missed',
  'pending',
  'not_scheduled',
  'future',
  'before_start',
]);

export const HabitStatsSchema = z.object({
  habitId: z.string(),
  /** "Today" in the viewer's timezone. */
  today: z.string(),
  unit: z.enum(['days', 'weeks']),
  currentStreak: z.number().int(),
  longestStreak: z.number().int(),
  completionRate: z.number().nullable(),
  done: z.number().int(),
  skipped: z.number().int(),
  missed: z.number().int(),
  todayScheduled: z.boolean(),
  todayStatus: DayStateSchema,
  /** The viewer's own check-in for today, if any (values for the form). */
  todayCheckIn: EntrySchema.nullable(),
  thisWeek: z.object({ done: z.number().int(), target: z.number().int() }).nullable(),
  /** Last 12 weeks for the calendar grid, oldest first. */
  days: z.array(z.object({ date: z.string(), state: DayStateSchema })),
});
export type HabitStatsDto = z.infer<typeof HabitStatsSchema>;
