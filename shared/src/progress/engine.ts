/**
 * Progress engine (ARCHITECTURE §2.2). Pure: no I/O, no React, no Gemini.
 * The server loads records, calls these functions, and stores or returns the result.
 *
 * Rules (spec §7 + review decisions):
 * - Eligible = not soft-deleted (callers pass only live tasks). Skipped never counts as completed;
 *   by default it stays in the denominator (`skipped: 'incomplete'`), or drops out with 'excluded'.
 * - Weighted by task weight (tasks model) or milestone weight (milestones model).
 * - Empty → 0 with isEmpty, never NaN. Clamped to [0, 100].
 * - A milestone not yet fully planned (generated tasks don't reach its due date) is capped at 99%
 *   unless manually completed (R1).
 */
import { diffDays, type CalendarDate } from '../dates/calendarDate.js';
import type {
  MilestoneStatus,
  ProgressModel,
  SkippedHandling,
  TaskStatus,
} from '../constants/enums.js';

export const MILESTONE_UNPLANNED_CAP = 99;

export interface ProgressTask {
  status: TaskStatus;
  weight: number;
  milestoneId: string | null;
}

export interface ProgressMilestone {
  id: string;
  weight: number;
  dueDate: CalendarDate | null;
  manuallyCompleted: boolean;
}

export interface PlanningCoverage {
  generatedThrough: CalendarDate;
}

export interface ProgressSummary {
  percent: number;
  completed: number;
  eligible: number;
  isEmpty: boolean;
}

export interface MilestoneProgress extends ProgressSummary {
  id: string;
  fullyPlanned: boolean;
  capped: boolean;
  status: MilestoneStatus;
}

export interface TrackerProgress extends ProgressSummary {
  model: ProgressModel;
  milestones: MilestoneProgress[];
  /** Share of the timeline elapsed by `today` (null without a target date). Shown beside, never mixed in. */
  expectedPercent: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

function counts(tasks: ProgressTask[], skipped: SkippedHandling) {
  const eligible = tasks.filter((t) => !(skipped === 'excluded' && t.status === 'skipped'));
  const done = eligible.filter((t) => t.status === 'completed');
  const w = (xs: ProgressTask[]) => xs.reduce((s, t) => s + Math.max(0, t.weight), 0);
  return {
    eligible: eligible.length,
    completed: done.length,
    weightEligible: w(eligible),
    weightDone: w(done),
  };
}

/** Weighted share of completed tasks. */
export function taskProgress(
  tasks: ProgressTask[],
  skipped: SkippedHandling = 'incomplete',
): ProgressSummary {
  const c = counts(tasks, skipped);
  if (c.weightEligible <= 0)
    return { percent: 0, completed: c.completed, eligible: c.eligible, isEmpty: true };
  return {
    percent: round1(clamp((c.weightDone / c.weightEligible) * 100)),
    completed: c.completed,
    eligible: c.eligible,
    isEmpty: false,
  };
}

/**
 * A milestone is fully planned when no task batching applies (manual tracker), or generated tasks
 * reach its range end (its due date, else the tracker's target date). No dates at all → planned.
 */
export function isMilestoneFullyPlanned(
  milestone: Pick<ProgressMilestone, 'dueDate'>,
  tracker: { planning: PlanningCoverage | null; targetDate: CalendarDate | null },
): boolean {
  if (!tracker.planning) return true;
  const end = milestone.dueDate ?? tracker.targetDate;
  if (!end) return true;
  return tracker.planning.generatedThrough >= end;
}

export function milestoneProgress(
  milestone: ProgressMilestone,
  tasks: ProgressTask[],
  opts: { fullyPlanned: boolean; skipped?: SkippedHandling },
): MilestoneProgress {
  const base = taskProgress(tasks, opts.skipped);
  let percent = base.percent;
  let capped = false;
  if (milestone.manuallyCompleted) {
    percent = 100;
  } else if (!opts.fullyPlanned && percent > MILESTONE_UNPLANNED_CAP) {
    percent = MILESTONE_UNPLANNED_CAP;
    capped = true;
  }
  const anyActivity = tasks.some((t) => t.status === 'completed' || t.status === 'in_progress');
  const status: MilestoneStatus =
    percent >= 100 ? 'completed' : percent > 0 || anyActivity ? 'in_progress' : 'not_started';
  return {
    ...base,
    id: milestone.id,
    percent,
    isEmpty: base.isEmpty && !milestone.manuallyCompleted,
    fullyPlanned: opts.fullyPlanned,
    capped,
    status,
  };
}

export interface TrackerProgressInput {
  model: ProgressModel;
  skipped: SkippedHandling;
  tasks: ProgressTask[];
  milestones: ProgressMilestone[];
  planning: PlanningCoverage | null;
  startDate: CalendarDate;
  targetDate: CalendarDate | null;
  today: CalendarDate;
  /** `habit` model: each habit's period progress (habitPeriodProgress) and check-in count. */
  habits?: { done: number; total: number; percent: number; checkIns: number }[];
  /** `metric_target` model: progress toward the tracker's target metric. */
  metric?: { percent: number | null; current: number | null };
}

export function expectedProgress(
  startDate: CalendarDate,
  targetDate: CalendarDate | null,
  today: CalendarDate,
): number | null {
  if (!targetDate) return null;
  const total = diffDays(startDate, targetDate);
  if (total <= 0) return today >= targetDate ? 100 : 0;
  return round1(clamp((diffDays(startDate, today) / total) * 100));
}

/** Tracker-level progress for the `tasks` and `milestones` models (habit/metric models: Phase 5). */
export function trackerProgress(input: TrackerProgressInput): TrackerProgress {
  const byMilestone = new Map<string, ProgressTask[]>();
  for (const t of input.tasks) {
    const key = t.milestoneId ?? '';
    byMilestone.set(key, [...(byMilestone.get(key) ?? []), t]);
  }
  const milestones = input.milestones.map((m) =>
    milestoneProgress(m, byMilestone.get(m.id) ?? [], {
      fullyPlanned: isMilestoneFullyPlanned(m, input),
      skipped: input.skipped,
    }),
  );
  const expectedPercent = expectedProgress(input.startDate, input.targetDate, input.today);

  if (input.model === 'milestones') {
    // Tasks outside any (known) milestone form one implicit, fully planned bucket of weight 1.
    const known = new Set(input.milestones.map((m) => m.id));
    const loose = input.tasks.filter((t) => !t.milestoneId || !known.has(t.milestoneId));
    const parts: { weight: number; percent: number }[] = input.milestones.map((m, i) => ({
      weight: Math.max(0, m.weight),
      percent: milestones[i]!.percent,
    }));
    if (loose.length)
      parts.push({ weight: 1, percent: taskProgress(loose, input.skipped).percent });
    const totalWeight = parts.reduce((s, p) => s + p.weight, 0);
    const all = taskProgress(input.tasks, input.skipped);
    if (totalWeight <= 0)
      return {
        ...all,
        percent: 0,
        isEmpty: true,
        model: 'milestones',
        milestones,
        expectedPercent,
      };
    const percent = round1(
      clamp(parts.reduce((s, p) => s + p.weight * p.percent, 0) / totalWeight),
    );
    return {
      percent,
      completed: all.completed,
      eligible: all.eligible,
      isEmpty: false,
      model: 'milestones',
      milestones,
      expectedPercent,
    };
  }

  if (input.model === 'habit') {
    const habits = input.habits ?? [];
    const checkIns = habits.reduce((s, h) => s + h.checkIns, 0);
    const percent = habits.length
      ? round1(clamp(habits.reduce((s, h) => s + h.percent, 0) / habits.length))
      : 0;
    return {
      percent,
      completed: habits.reduce((s, h) => s + h.done, 0),
      eligible: habits.reduce((s, h) => s + h.total, 0),
      isEmpty: habits.length === 0 || checkIns === 0,
      model: 'habit',
      milestones,
      expectedPercent,
    };
  }

  if (input.model === 'metric_target') {
    const m = input.metric;
    return {
      percent: round1(Math.max(0, m?.percent ?? 0)),
      completed: 0,
      eligible: 0,
      isEmpty: !m || m.current === null,
      model: 'metric_target',
      milestones,
      expectedPercent,
    };
  }

  return {
    ...taskProgress(input.tasks, input.skipped),
    model: input.model,
    milestones,
    expectedPercent,
  };
}
