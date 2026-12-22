/**
 * Semantic validation of model output (ARCHITECTURE §5.2 step 3). Runs after the Zod parse.
 * Errors make the output unusable (one repair attempt, then fail). Warnings are reported only.
 */
import type { AiBrief, IntakeOutput, OutlineOutput, TaskBatchOutput } from '../ai/schemas.js';
import { sessionsPerWeek, type PlanCalendar } from './dates.js';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export const hasErrors = (issues: ValidationIssue[]) => issues.some((i) => i.severity === 'error');

class Issues {
  readonly list: ValidationIssue[] = [];
  error(code: string, path: string, message: string) {
    this.list.push({ severity: 'error', code, path, message });
  }
  warn(code: string, path: string, message: string) {
    this.list.push({ severity: 'warning', code, path, message });
  }
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}

// ---------------------------------------------------------------- intake

export function validateIntake(out: IntakeOutput): ValidationIssue[] {
  const v = new Issues();
  if (out.status === 'needs_clarification' && out.questions.length === 0) {
    v.error('CLARIFY_WITHOUT_QUESTIONS', 'questions', 'needs_clarification requires 1-2 questions');
  }
  if (out.status === 'ready' && out.questions.length > 0) {
    v.warn('READY_WITH_QUESTIONS', 'questions', 'status is ready but questions were returned');
  }
  for (const id of duplicates(out.questions.map((q) => q.id))) {
    v.error('DUPLICATE_ID', 'questions', `duplicate question id "${id}"`);
  }
  if (out.status === 'ready' && out.brief.needsDailyTasks && out.brief.minutesPerDay === null) {
    v.warn(
      'READY_WITHOUT_TIME',
      'brief.minutesPerDay',
      'plan needs tasks but time per day is unknown',
    );
  }
  return v.list;
}

// ---------------------------------------------------------------- outline

export function validateOutline(o: OutlineOutput, brief?: AiBrief): ValidationIssue[] {
  const v = new Issues();

  const ids = [
    ...o.sections.map((s) => s.tempId),
    ...o.milestones.map((m) => m.tempId),
    ...o.habits.map((h) => h.tempId),
  ];
  for (const id of duplicates(ids)) v.error('DUPLICATE_ID', 'tempId', `duplicate temp id "${id}"`);

  const sectionIds = new Set(o.sections.map((s) => s.tempId));
  const metricKeys = new Set(o.metrics.map((m) => m.key));
  for (const key of duplicates(o.metrics.map((m) => m.key))) {
    v.error('DUPLICATE_METRIC', 'metrics', `duplicate metric key "${key}"`);
  }

  // Modules must match content.
  if (o.modules.plan && o.milestones.length === 0) {
    v.error(
      'PLAN_WITHOUT_MILESTONES',
      'milestones',
      'plan module is on but there are no milestones',
    );
  }
  if (!o.modules.plan && o.milestones.length > 0) {
    v.error('MILESTONES_WITHOUT_PLAN', 'modules.plan', 'milestones given but plan module is off');
  }
  if (o.modules.habits !== o.habits.length > 0) {
    v.error(
      'HABITS_MODULE_MISMATCH',
      'modules.habits',
      'habits module flag does not match habits list',
    );
  }
  if (o.modules.metrics !== o.metrics.length > 0) {
    v.error(
      'METRICS_MODULE_MISMATCH',
      'modules.metrics',
      'metrics module flag does not match metrics list',
    );
  }

  // Milestones: references, ordering, range.
  let lastWeek = 0;
  o.milestones.forEach((m, i) => {
    const path = `milestones[${i}]`;
    if (!sectionIds.has(m.sectionTempId)) {
      v.error('UNKNOWN_SECTION', `${path}.sectionTempId`, `unknown section "${m.sectionTempId}"`);
    }
    if (m.endWeek < lastWeek) {
      v.error(
        'MILESTONE_ORDER',
        `${path}.endWeek`,
        `endWeek ${m.endWeek} is before the previous milestone (${lastWeek})`,
      );
    }
    lastWeek = Math.max(lastWeek, m.endWeek);
    if (o.durationWeeks !== null && m.endWeek > o.durationWeeks) {
      v.error(
        'MILESTONE_OUT_OF_RANGE',
        `${path}.endWeek`,
        `endWeek ${m.endWeek} is after the plan end (week ${o.durationWeeks})`,
      );
    }
    if (m.plannedTopics.length === 0) {
      v.warn(
        'MILESTONE_NO_TOPICS',
        `${path}.plannedTopics`,
        'no planned topics to guide later task batches',
      );
    }
  });
  for (const s of o.sections) {
    if (o.modules.plan && !o.milestones.some((m) => m.sectionTempId === s.tempId)) {
      v.warn('EMPTY_SECTION', `sections.${s.tempId}`, `section "${s.title}" has no milestones`);
    }
  }
  if (o.modules.plan && o.durationWeeks !== null && lastWeek < o.durationWeeks) {
    v.warn(
      'PLAN_ENDS_EARLY',
      'milestones',
      `last milestone is week ${lastWeek} of ${o.durationWeeks}`,
    );
  }

  // Habits: schedule consistency and metric references.
  o.habits.forEach((h, i) => {
    const path = `habits[${i}]`;
    if (h.scheduleType === 'weekdays' && h.weekdays.length === 0) {
      v.error('HABIT_SCHEDULE', `${path}.weekdays`, 'weekdays schedule needs at least one weekday');
    }
    if (h.scheduleType === 'times_per_week' && h.timesPerWeek === null) {
      v.error(
        'HABIT_SCHEDULE',
        `${path}.timesPerWeek`,
        'times_per_week schedule needs timesPerWeek',
      );
    }
    if (h.scheduleType === 'every_n_days' && h.intervalDays === null) {
      v.error('HABIT_SCHEDULE', `${path}.intervalDays`, 'every_n_days schedule needs intervalDays');
    }
    for (const key of h.metricKeys) {
      if (!metricKeys.has(key))
        v.error('UNKNOWN_METRIC', `${path}.metricKeys`, `unknown metric "${key}"`);
    }
  });

  // Metrics: target sanity.
  o.metrics.forEach((m, i) => {
    const path = `metrics[${i}]`;
    if (m.targetValue !== null && m.targetDirection === null) {
      v.error(
        'METRIC_TARGET_DIRECTION',
        `${path}.targetDirection`,
        'targetValue needs a targetDirection',
      );
    }
    if ((m.kind === 'text' || m.kind === 'boolean') && m.targetValue !== null) {
      v.error(
        'METRIC_TARGET_KIND',
        `${path}.targetValue`,
        `${m.kind} metrics cannot have a numeric target`,
      );
    }
    if (m.kind === 'text' && m.aggregation !== 'none') {
      v.warn(
        'METRIC_TEXT_AGGREGATION',
        `${path}.aggregation`,
        'text metrics should use aggregation "none"',
      );
    }
  });

  // Progress model consistency.
  switch (o.progressModel) {
    case 'metric_target': {
      const m = o.metrics.find((x) => x.key === o.progressMetricKey);
      if (!m)
        v.error(
          'PROGRESS_METRIC',
          'progressMetricKey',
          'metric_target needs progressMetricKey naming a metric',
        );
      else if (m.targetValue === null)
        v.error('PROGRESS_METRIC', 'progressMetricKey', `metric "${m.key}" has no targetValue`);
      break;
    }
    case 'habit':
      if (o.habits.length === 0)
        v.error('PROGRESS_HABIT', 'progressModel', 'habit progress needs a habit');
      break;
    case 'milestones':
    case 'tasks':
      if (!o.modules.plan)
        v.error(
          'PROGRESS_PLAN',
          'progressModel',
          `${o.progressModel} progress needs the plan module`,
        );
      break;
  }

  // Agreement with the brief (warnings: the user can still edit in preview).
  if (brief) {
    if (
      brief.durationWeeks !== null &&
      o.durationWeeks !== null &&
      Math.abs(brief.durationWeeks - o.durationWeeks) > 1
    ) {
      v.warn(
        'DURATION_MISMATCH',
        'durationWeeks',
        `outline ${o.durationWeeks}w vs brief ${brief.durationWeeks}w`,
      );
    }
    if (brief.category !== o.category) {
      v.warn(
        'CATEGORY_MISMATCH',
        'category',
        `outline "${o.category}" vs brief "${brief.category}"`,
      );
    }
  }
  return v.list;
}

// ---------------------------------------------------------------- task batch

export interface TaskBatchContext {
  outline: OutlineOutput;
  calendar: PlanCalendar;
  window: { fromWeek: number; toWeek: number };
  minutesPerDay: number | null;
}

export function validateTaskBatch(
  batch: TaskBatchOutput,
  ctx: TaskBatchContext,
): ValidationIssue[] {
  const v = new Issues();
  const { outline, window } = ctx;
  const perWeek = sessionsPerWeek(ctx.calendar);
  const milestones = new Map(outline.milestones.map((m, i) => [m.tempId, { ...m, index: i }]));
  const tasks = new Map(batch.tasks.map((t) => [t.tempId, t]));

  for (const id of duplicates(batch.tasks.map((t) => t.tempId))) {
    v.error('DUPLICATE_ID', 'tasks', `duplicate task id "${id}"`);
  }
  if (batch.tasks.length === 0) v.error('EMPTY_BATCH', 'tasks', 'no tasks returned');

  const slotOf = (t: { week: number; session: number }) => (t.week - 1) * 7 + t.session;
  const minutesBySlot = new Map<string, number>();

  batch.tasks.forEach((t, i) => {
    const path = `tasks[${i}]`;
    const m = milestones.get(t.milestoneTempId);
    if (!m)
      v.error(
        'UNKNOWN_MILESTONE',
        `${path}.milestoneTempId`,
        `unknown milestone "${t.milestoneTempId}"`,
      );
    if (t.week < window.fromWeek || t.week > window.toWeek) {
      v.error(
        'OUT_OF_WINDOW',
        `${path}.week`,
        `week ${t.week} is outside weeks ${window.fromWeek}-${window.toWeek}`,
      );
    }
    if (t.session > perWeek) {
      v.error(
        'BAD_SESSION',
        `${path}.session`,
        `session ${t.session} but only ${perWeek} study days per week`,
      );
    }
    if (m && t.week > m.endWeek) {
      v.error(
        'AFTER_MILESTONE',
        `${path}.week`,
        `task in week ${t.week} is after its milestone's end (week ${m.endWeek})`,
      );
    }
    if (m && m.index > 0) {
      const prev = outline.milestones[m.index - 1];
      if (prev && t.week <= prev.endWeek) {
        v.warn(
          'BEFORE_MILESTONE',
          `${path}.week`,
          `task in week ${t.week} belongs to a milestone that starts after week ${prev.endWeek}`,
        );
      }
    }
    for (const dep of t.dependsOn) {
      const d = tasks.get(dep);
      if (!d) v.error('UNKNOWN_DEPENDENCY', `${path}.dependsOn`, `unknown task "${dep}"`);
      else if (slotOf(d) > slotOf(t)) {
        v.error(
          'DEPENDENCY_ORDER',
          `${path}.dependsOn`,
          `depends on "${dep}", which is scheduled later`,
        );
      }
    }
    const slot = `${t.week}:${t.session}`;
    minutesBySlot.set(slot, (minutesBySlot.get(slot) ?? 0) + t.estimatedMinutes);
  });

  // Cycles (beyond the ordering check: same-day mutual dependencies).
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, trail: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      v.error('DEPENDENCY_CYCLE', 'tasks', `dependency cycle: ${[...trail, id].join(' → ')}`);
      return;
    }
    state.set(id, 1);
    for (const dep of tasks.get(id)?.dependsOn ?? [])
      if (tasks.has(dep)) visit(dep, [...trail, id]);
    state.set(id, 2);
  };
  for (const id of tasks.keys()) visit(id, []);

  // Daily load against stated capacity.
  if (ctx.minutesPerDay) {
    for (const [slot, minutes] of minutesBySlot) {
      if (minutes > ctx.minutesPerDay * 1.5) {
        v.error(
          'OVER_CAPACITY',
          `slot ${slot}`,
          `${minutes} min planned vs ${ctx.minutesPerDay} min/day available`,
        );
      } else if (minutes > ctx.minutesPerDay * 1.15) {
        v.warn(
          'OVER_CAPACITY_SLIGHT',
          `slot ${slot}`,
          `${minutes} min planned vs ${ctx.minutesPerDay} min/day`,
        );
      }
    }
  }

  // Coverage: every study day in the window should have something.
  for (let w = window.fromWeek; w <= window.toWeek; w++) {
    for (let s = 1; s <= perWeek; s++) {
      if (!minutesBySlot.has(`${w}:${s}`))
        v.warn('EMPTY_SESSION', `slot ${w}:${s}`, 'study day without tasks');
    }
  }
  return v.list;
}
