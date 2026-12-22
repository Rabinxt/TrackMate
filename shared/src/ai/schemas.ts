/**
 * Model-form schemas: what Gemini must return (ARCHITECTURE §5.1–5.4).
 *
 * Kept flat and Gemini-friendly: objects, arrays, enums, primitives, nullable via anyOf.
 * Gemini does not enforce string lengths, so Zod limits below are the real check.
 * The model never outputs calendar dates: milestones use `endWeek`, tasks use `week` + `session`,
 * and the server maps those to dates (shared/planning/dates.ts).
 */
import { z } from 'zod';
import {
  AGGREGATIONS,
  METRIC_KINDS,
  PRIORITIES,
  PROGRESS_MODELS,
  SCHEDULE_TYPES,
  SKILL_LEVELS,
  TASK_KINDS,
  TRACKER_CATEGORIES,
  MILESTONE_CADENCES,
} from '../constants/enums.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const tempId = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,23}$/i, 'temp ids are short slugs like "m1"')
  .describe('Short temporary id, unique within this response, e.g. "s1", "m3", "t12", "h1".');
const metricKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'metric keys are snake_case slugs')
  .describe('snake_case key, unique in this tracker, e.g. "study_minutes", "amount_saved".');
const weekday = z.number().int().min(1).max(7);

// ---------------------------------------------------------------- intake

export const AiBriefSchema = z.object({
  goal: text(300).describe('One-sentence restatement of what the user wants to achieve.'),
  category: z.enum(TRACKER_CATEGORIES),
  currentLevel: z.enum(SKILL_LEVELS),
  targetOutcome: text(300),
  minutesPerDay: z
    .number()
    .int()
    .min(5)
    .max(720)
    .nullable()
    .describe('Time the user can spend per study/work day, if stated or clearly implied.'),
  studyDays: z
    .array(weekday)
    .max(7)
    .describe('ISO weekdays (1=Mon..7=Sun) the user works on this. "every day"/"daily" = all 7.'),
  durationWeeks: z
    .number()
    .int()
    .min(1)
    .max(104)
    .nullable()
    .describe('Plan length in weeks if stated (1 month = 4.35 weeks, round). Null if open-ended.'),
  focusTopics: z.array(text(80)).max(12),
  constraints: z.array(text(160)).max(6),
  numericTarget: z
    .object({
      value: z.number().positive(),
      unit: text(30).describe('e.g. "AUD", "kg", "books", "hours".'),
    })
    .nullable()
    .describe('A numeric goal such as a savings amount, if any.'),
  trackingNeeds: z
    .array(text(120))
    .max(8)
    .describe('What the user wants recorded, e.g. "daily development hours", "streak".'),
  needsDailyTasks: z
    .boolean()
    .describe('True if the user needs a schedule of concrete tasks (learning, project, exam).'),
  milestoneCadence: z
    .enum(MILESTONE_CADENCES)
    .describe(
      'Milestone/checkpoint frequency the user EXPLICITLY asked for ("weekly milestones" = weekly). Otherwise "unspecified".',
    ),
});
export type AiBrief = z.infer<typeof AiBriefSchema>;

export const IntakeOutputSchema = z.object({
  status: z.enum(['ready', 'needs_clarification']),
  questions: z
    .array(
      z.object({
        id: tempId,
        text: text(200),
        suggestions: z.array(text(60)).max(4).describe('Short tap-to-answer options.'),
      }),
    )
    .max(2)
    .describe('Empty when status is "ready". At most two questions.'),
  brief: AiBriefSchema.describe('Best current understanding, even when clarification is needed.'),
});
export type IntakeOutput = z.infer<typeof IntakeOutputSchema>;

// ---------------------------------------------------------------- outline

export const OutlineMetricSchema = z.object({
  key: metricKey,
  label: text(60),
  kind: z.enum(METRIC_KINDS),
  unit: text(20).nullable(),
  aggregation: z.enum(AGGREGATIONS),
  targetValue: z
    .number()
    .nullable()
    .describe(
      'CUMULATIVE goal for the whole tracker only (e.g. 5000 for "save AUD 5,000", 12 for "read 12 books"). Never a per-day or per-week amount: those go in a habit target. Null if the user gave no total.',
    ),
  targetDirection: z.enum(['increase', 'decrease']).nullable(),
  baseline: z.number().nullable(),
});

export const OutlineHabitSchema = z.object({
  tempId,
  title: text(120),
  description: z.string().trim().max(500),
  scheduleType: z.enum(SCHEDULE_TYPES),
  weekdays: z.array(weekday).max(7).describe('Only for scheduleType "weekdays"; else empty.'),
  timesPerWeek: z.number().int().min(1).max(7).nullable(),
  intervalDays: z.number().int().min(2).max(30).nullable(),
  metricKeys: z.array(metricKey).max(6).describe('Metrics recorded with each check-in.'),
  target: z
    .object({
      metricKey,
      value: z.number().positive(),
      period: z
        .enum(['day', 'week'])
        .describe(
          '"day" = per scheduled day/check-in (e.g. 30 minutes a day); "week" = per week total.',
        ),
    })
    .nullable()
    .describe(
      'Per-day or per-week amount the user wants to hit, e.g. 30 minutes a day. Null if none.',
    ),
});

export const OutlineSectionSchema = z.object({
  tempId,
  title: text(120),
  description: z.string().trim().max(600),
});

export const OutlineMilestoneSchema = z.object({
  tempId,
  sectionTempId: tempId,
  title: text(160),
  description: z.string().trim().max(800),
  endWeek: z.number().int().min(1).max(104).describe('Plan week (1-based) this milestone is due.'),
  completionCriteria: text(400),
  plannedTopics: z
    .array(text(80))
    .max(12)
    .describe('Topics/activities this milestone covers; used later to generate its tasks.'),
  weight: z.number().min(0.5).max(5).describe('Relative importance, 1 = normal.'),
});

export const OutlineOutputSchema = z.object({
  title: text(120),
  description: text(600),
  category: z.enum(TRACKER_CATEGORIES),
  goal: text(300),
  durationWeeks: z.number().int().min(1).max(104).nullable(),
  modules: z.object({ plan: z.boolean(), habits: z.boolean(), metrics: z.boolean() }),
  progressModel: z.enum(PROGRESS_MODELS),
  progressMetricKey: metricKey.nullable().describe('Required when progressModel is metric_target.'),
  metrics: z.array(OutlineMetricSchema).max(12),
  habits: z.array(OutlineHabitSchema).max(6),
  sections: z.array(OutlineSectionSchema).max(12),
  milestones: z.array(OutlineMilestoneSchema).max(60),
  recommendations: z.array(text(240)).max(6),
  potentialDifficulties: z.array(text(240)).max(5),
});
export type OutlineOutput = z.infer<typeof OutlineOutputSchema>;

// ---------------------------------------------------------------- task batch

export const BatchTaskSchema = z.object({
  tempId,
  milestoneTempId: tempId,
  title: text(200),
  description: z.string().trim().max(1200),
  week: z.number().int().min(1).max(104).describe('Plan week (1-based).'),
  session: z
    .number()
    .int()
    .min(1)
    .max(7)
    .describe('Which study day of that week (1 = first study day). Never above sessionsPerWeek.'),
  estimatedMinutes: z.number().int().min(5).max(480),
  priority: z.enum(PRIORITIES),
  kind: z.enum(TASK_KINDS),
  completionCriteria: text(400),
  dependsOn: z.array(tempId).max(5).describe('tempIds of earlier tasks in this batch.'),
  resources: z
    .array(text(120))
    .max(3)
    .describe('Names of well-known resources (no URLs), e.g. "Linux Journey: Command Line".'),
});

export const TaskBatchOutputSchema = z.object({
  tasks: z.array(BatchTaskSchema).max(70),
});
export type TaskBatchOutput = z.infer<typeof TaskBatchOutputSchema>;
export type BatchTask = z.infer<typeof BatchTaskSchema>;
