/**
 * Draft form of a generated tracker (ARCHITECTURE §5.3): calendar dates, stable refs, editable in
 * the preview, re-validated on every autosave and again on save. Refs are temporary; the server
 * assigns ObjectIds when the tracker is created.
 */
import { z } from 'zod';
import {
  AGGREGATIONS,
  METRIC_KINDS,
  PRIORITIES,
  PROGRESS_MODELS,
  SCHEDULE_TYPES,
  TRACKER_CATEGORIES,
} from '../constants/enums.js';
import { CalendarDateSchema } from '../schemas/common.js';
import type { OutlineOutput, TaskBatchOutput } from './schemas.js';
import { sessionDate, weekEndDate, type PlanCalendar } from '../planning/dates.js';
import { addDays, diffDays, type CalendarDate } from '../dates/calendarDate.js';
import type { ValidationIssue } from '../planning/validate.js';

const ref = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Invalid ref');
const text = (max: number) => z.string().trim().min(1, 'Required').max(max);
const optional = (max: number) => z.string().trim().max(max);

export const DraftMetricSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    label: text(60),
    kind: z.enum(METRIC_KINDS),
    unit: z.string().trim().max(20).nullable(),
    aggregation: z.enum(AGGREGATIONS),
    targetValue: z.number().nullable(),
    targetDirection: z.enum(['increase', 'decrease']).nullable(),
    baseline: z.number().nullable(),
  })
  .strict();

export const DraftHabitSchema = z
  .object({
    ref,
    title: text(120),
    description: optional(500),
    scheduleType: z.enum(SCHEDULE_TYPES),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7),
    timesPerWeek: z.number().int().min(1).max(7).nullable(),
    intervalDays: z.number().int().min(2).max(30).nullable(),
    metricKeys: z.array(z.string()).max(6),
    target: z
      .object({
        metricKey: z.string(),
        value: z.number().positive(),
        period: z.enum(['day', 'week']),
      })
      .strict()
      .nullable(),
  })
  .strict();

export const DraftSectionSchema = z
  .object({ ref, title: text(120), description: optional(600) })
  .strict();

export const DraftMilestoneSchema = z
  .object({
    ref,
    sectionRef: ref.nullable(),
    title: text(160),
    description: optional(800),
    dueDate: CalendarDateSchema.nullable(),
    weight: z.number().min(0.1).max(10),
    completionCriteria: optional(400),
    plannedTopics: z.array(text(80)).max(15),
  })
  .strict();

export const DraftTaskSchema = z
  .object({
    ref,
    milestoneRef: ref.nullable(),
    title: text(200),
    description: optional(1200),
    dueDate: CalendarDateSchema.nullable(),
    estimatedMinutes: z.number().int().min(0).max(1440).nullable(),
    priority: z.enum(PRIORITIES),
    completionCriteria: optional(400),
    dependsOn: z.array(ref).max(10),
    resources: z.array(text(120)).max(5),
  })
  .strict();

export const NewTrackerDraftSchema = z
  .object({
    title: text(120),
    description: optional(2000),
    category: z.enum(TRACKER_CATEGORIES),
    goal: optional(500),
    startDate: CalendarDateSchema,
    targetDate: CalendarDateSchema.nullable(),
    progressModel: z.enum(PROGRESS_MODELS),
    progressMetricKey: z.string().nullable(),
    modules: z.object({ plan: z.boolean(), habits: z.boolean(), metrics: z.boolean() }).strict(),
    sections: z.array(DraftSectionSchema).max(12),
    milestones: z.array(DraftMilestoneSchema).max(60),
    tasks: z.array(DraftTaskSchema).max(200),
    habits: z.array(DraftHabitSchema).max(6),
    metrics: z.array(DraftMetricSchema).max(12),
    /** Last date covered by generated tasks (D1); null when the tracker has no task plan. */
    generatedThrough: CalendarDateSchema.nullable(),
    batchWeeks: z.number().int().min(1).max(4),
    recommendations: z.array(text(240)).max(6),
    potentialDifficulties: z.array(text(240)).max(5),
  })
  .strict();
export type NewTrackerDraft = z.infer<typeof NewTrackerDraftSchema>;
export type DraftTask = z.infer<typeof DraftTaskSchema>;
export type DraftMilestone = z.infer<typeof DraftMilestoneSchema>;

// ---------------------------------------------------------------- model form → draft

/** Outline (+ optional first batch) → dated draft. Week/session positions become calendar dates. */
export function outlineToDraft(
  outline: OutlineOutput,
  calendar: PlanCalendar,
  batch?: { output: TaskBatchOutput; window: { fromWeek: number; toWeek: number } },
): NewTrackerDraft {
  const targetDate = outline.durationWeeks ? weekEndDate(calendar, outline.durationWeeks) : null;
  const draft: NewTrackerDraft = {
    title: outline.title,
    description: outline.description,
    category: outline.category,
    goal: outline.goal,
    startDate: calendar.startDate,
    targetDate,
    progressModel: outline.progressModel,
    progressMetricKey: outline.progressMetricKey,
    modules: outline.modules,
    sections: outline.sections.map((s) => ({
      ref: s.tempId,
      title: s.title,
      description: s.description,
    })),
    milestones: outline.milestones.map((m) => ({
      ref: m.tempId,
      sectionRef: m.sectionTempId,
      title: m.title,
      description: m.description,
      dueDate: weekEndDate(calendar, m.endWeek),
      weight: m.weight,
      completionCriteria: m.completionCriteria,
      plannedTopics: m.plannedTopics,
    })),
    tasks: [],
    habits: outline.habits.map((h) => ({
      ref: h.tempId,
      title: h.title,
      description: h.description,
      scheduleType: h.scheduleType,
      weekdays: h.weekdays,
      timesPerWeek: h.timesPerWeek,
      intervalDays: h.intervalDays,
      metricKeys: h.metricKeys,
      target: h.target,
    })),
    metrics: outline.metrics.map((m) => ({ ...m })),
    generatedThrough: null,
    batchWeeks: 2,
    recommendations: outline.recommendations,
    potentialDifficulties: outline.potentialDifficulties,
  };
  if (batch) applyBatch(draft, batch.output, calendar, batch.window);
  return draft;
}

/** Adds generated tasks (dated) to a draft and extends generatedThrough to the end of the window. */
export function applyBatch(
  draft: NewTrackerDraft,
  batch: TaskBatchOutput,
  calendar: PlanCalendar,
  window: { fromWeek: number; toWeek: number },
  refPrefix = '',
): void {
  const refOf = (tempId: string) => `${refPrefix}${tempId}`;
  for (const t of batch.tasks) {
    draft.tasks.push({
      ref: refOf(t.tempId),
      milestoneRef: t.milestoneTempId,
      title: t.title,
      description: t.description,
      dueDate: sessionDate(calendar, t.week, t.session),
      estimatedMinutes: t.estimatedMinutes,
      priority: t.priority,
      completionCriteria: t.completionCriteria,
      dependsOn: t.dependsOn.map(refOf),
      resources: t.resources,
    });
  }
  const windowEnd = weekEndDate(calendar, window.toWeek);
  draft.generatedThrough =
    draft.generatedThrough && draft.generatedThrough > windowEnd
      ? draft.generatedThrough
      : windowEnd;
  draft.batchWeeks = Math.max(1, Math.min(4, window.toWeek - window.fromWeek + 1));
}

/** Moves every date in the draft by the same number of days (changing the start date). */
export function shiftDraftDates(draft: NewTrackerDraft, newStart: CalendarDate): NewTrackerDraft {
  const delta = diffDays(draft.startDate, newStart);
  const shift = (d: CalendarDate | null) => (d ? addDays(d, delta) : null);
  return {
    ...draft,
    startDate: newStart,
    targetDate: shift(draft.targetDate),
    generatedThrough: shift(draft.generatedThrough),
    milestones: draft.milestones.map((m) => ({ ...m, dueDate: shift(m.dueDate) })),
    tasks: draft.tasks.map((t) => ({ ...t, dueDate: shift(t.dueDate) })),
  };
}

// ---------------------------------------------------------------- semantic validation of a draft

const FIELD_NAMES: Record<string, string> = {
  title: 'title',
  goal: 'goal',
  description: 'description',
  estimatedMinutes: 'minutes',
  dueDate: 'due date',
};
/** "Title", "Task 3 title", "Milestone 2 due date". */
function fieldLabel(path: PropertyKey[]): string {
  const [top, index, field] = path;
  const name = (k: PropertyKey | undefined) => FIELD_NAMES[String(k)] ?? String(k ?? '');
  const kinds: Record<string, string> = {
    tasks: 'Task',
    milestones: 'Milestone',
    sections: 'Section',
    habits: 'Habit',
    metrics: 'Metric',
  };
  if (typeof index === 'number' && kinds[String(top)])
    return `${kinds[String(top)]} ${index + 1}${field !== undefined ? ` ${name(field)}` : ''}`;
  const label = name(top);
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function fieldProblem(i: {
  code: string;
  message: string;
  origin?: string;
  minimum?: unknown;
  maximum?: unknown;
}): string {
  if (i.code === 'too_small' && i.origin === 'string')
    return Number(i.minimum) <= 1
      ? 'is required'
      : `needs at least ${String(i.minimum)} characters`;
  if (i.code === 'too_big' && i.origin === 'string')
    return `is too long (at most ${String(i.maximum)} characters)`;
  return `is not valid (${i.message})`;
}

/** Checks a (possibly user-edited) draft before autosave and before save. */
export function validateDraft(d: NewTrackerDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (code: string, path: string, message: string) =>
    issues.push({ severity: 'error', code, path, message });
  const warn = (code: string, path: string, message: string) =>
    issues.push({ severity: 'warning', code, path, message });

  // Field rules first (lengths, required values): the same schema the server enforces, so the
  // editor blocks exactly what the API would reject (e.g. a cleared title).
  const shape = NewTrackerDraftSchema.safeParse(d);
  if (!shape.success)
    for (const i of shape.error.issues)
      err('INVALID_FIELD', i.path.join('.'), `${fieldLabel(i.path)} ${fieldProblem(i)}`);

  const dup = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
  for (const r of dup([
    ...d.sections.map((s) => s.ref),
    ...d.milestones.map((m) => m.ref),
    ...d.tasks.map((t) => t.ref),
    ...d.habits.map((h) => h.ref),
  ])) {
    err('DUPLICATE_REF', 'refs', `duplicate ref "${r}"`);
  }
  for (const k of dup(d.metrics.map((m) => m.key)))
    err('DUPLICATE_METRIC', 'metrics', `duplicate metric "${k}"`);

  if (d.targetDate && d.targetDate < d.startDate)
    err('DATE_ORDER', 'targetDate', 'target date is before the start date');
  const inRange = (date: string | null) =>
    !date || (date >= d.startDate && (!d.targetDate || date <= d.targetDate));

  const sections = new Set(d.sections.map((s) => s.ref));
  const milestones = new Set(d.milestones.map((m) => m.ref));
  const metrics = new Set(d.metrics.map((m) => m.key));
  d.milestones.forEach((m, i) => {
    if (m.sectionRef && !sections.has(m.sectionRef))
      err('UNKNOWN_SECTION', `milestones[${i}].sectionRef`, `unknown section "${m.sectionRef}"`);
    if (!inRange(m.dueDate))
      err(
        'DATE_OUT_OF_RANGE',
        `milestones[${i}].dueDate`,
        `"${m.title}" is due outside the tracker dates`,
      );
  });

  const tasks = new Map(d.tasks.map((t) => [t.ref, t]));
  d.tasks.forEach((t, i) => {
    if (t.milestoneRef && !milestones.has(t.milestoneRef))
      err('UNKNOWN_MILESTONE', `tasks[${i}].milestoneRef`, `unknown milestone "${t.milestoneRef}"`);
    if (!inRange(t.dueDate))
      err(
        'DATE_OUT_OF_RANGE',
        `tasks[${i}].dueDate`,
        `"${t.title}" is due outside the tracker dates`,
      );
    for (const dep of t.dependsOn) {
      if (dep === t.ref)
        err('SELF_DEPENDENCY', `tasks[${i}].dependsOn`, `"${t.title}" depends on itself`);
      else if (!tasks.has(dep))
        err('UNKNOWN_DEPENDENCY', `tasks[${i}].dependsOn`, `unknown task "${dep}"`);
    }
  });
  // Cycles
  const state = new Map<string, 1 | 2>();
  const visit = (r: string): boolean => {
    if (state.get(r) === 2) return false;
    if (state.get(r) === 1) return true;
    state.set(r, 1);
    const cyclic = (tasks.get(r)?.dependsOn ?? []).some((dep) => tasks.has(dep) && visit(dep));
    state.set(r, 2);
    return cyclic;
  };
  if ([...tasks.keys()].some((r) => visit(r)))
    err('DEPENDENCY_CYCLE', 'tasks', 'task dependencies form a cycle');

  d.habits.forEach((h, i) => {
    for (const k of h.metricKeys)
      if (!metrics.has(k))
        err('UNKNOWN_METRIC', `habits[${i}].metricKeys`, `unknown metric "${k}"`);
    if (h.target && !h.metricKeys.includes(h.target.metricKey))
      err(
        'HABIT_TARGET_METRIC',
        `habits[${i}].target`,
        'target metric must be one of the habit metrics',
      );
    if (h.scheduleType === 'weekdays' && h.weekdays.length === 0)
      err('HABIT_SCHEDULE', `habits[${i}].weekdays`, 'choose at least one weekday');
    if (h.scheduleType === 'times_per_week' && !h.timesPerWeek)
      err('HABIT_SCHEDULE', `habits[${i}].timesPerWeek`, 'times per week is required');
    if (h.scheduleType === 'every_n_days' && !h.intervalDays)
      err('HABIT_SCHEDULE', `habits[${i}].intervalDays`, 'interval is required');
  });

  switch (d.progressModel) {
    case 'milestones':
      if (d.milestones.length === 0)
        err('PROGRESS_MODEL', 'progressModel', 'milestone progress needs at least one milestone');
      break;
    case 'habit':
      if (d.habits.length === 0)
        err('PROGRESS_MODEL', 'progressModel', 'habit progress needs a habit');
      break;
    case 'metric_target': {
      const m = d.metrics.find((x) => x.key === d.progressMetricKey);
      if (!m || m.targetValue === null)
        err('PROGRESS_MODEL', 'progressMetricKey', 'target progress needs a metric with a target');
      break;
    }
    case 'tasks':
      break;
  }
  if (d.modules.plan && d.milestones.length === 0 && d.tasks.length === 0)
    warn('EMPTY_PLAN', 'milestones', 'the plan has no milestones or tasks');
  return issues;
}

/** Plan week (1-based) that contains `date`. */
export function weekOf(startDate: CalendarDate, date: CalendarDate): number {
  return Math.max(1, Math.floor(diffDays(startDate, date) / 7) + 1);
}

/**
 * The current (possibly edited) draft in model form, so later task generation follows the user's
 * milestones rather than the original outline.
 */
export function draftToOutline(d: NewTrackerDraft): OutlineOutput {
  const durationWeeks = d.targetDate ? weekOf(d.startDate, d.targetDate) : null;
  const noSection = '__none';
  return {
    title: d.title,
    description: d.description || d.title,
    category: d.category,
    goal: d.goal || d.title,
    durationWeeks,
    modules: d.modules,
    progressModel: d.progressModel,
    progressMetricKey: d.progressMetricKey,
    metrics: d.metrics,
    habits: d.habits.map((h) => ({ ...h, tempId: h.ref })),
    sections: [
      ...d.sections.map((s) => ({ tempId: s.ref, title: s.title, description: s.description })),
      { tempId: noSection, title: 'Other', description: '' },
    ],
    milestones: d.milestones.map((m) => ({
      tempId: m.ref,
      sectionTempId: m.sectionRef ?? noSection,
      title: m.title,
      description: m.description,
      endWeek: m.dueDate ? weekOf(d.startDate, m.dueDate) : (durationWeeks ?? 1),
      completionCriteria: m.completionCriteria || m.title,
      plannedTopics: m.plannedTopics,
      weight: m.weight,
    })),
    recommendations: d.recommendations,
    potentialDifficulties: d.potentialDifficulties,
  };
}
