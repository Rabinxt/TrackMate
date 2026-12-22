import { describe, expect, it } from 'vitest';
import {
  hasErrors,
  OutlineOutputSchema,
  TaskBatchOutputSchema,
  validateIntake,
  validateOutline,
  validateTaskBatch,
  milestoneCountRange,
  type AiBrief,
  type IntakeOutput,
  type OutlineOutput,
  type TaskBatchOutput,
} from '../src/index.js';

const codes = (issues: { code: string; severity: string }[], severity = 'error') =>
  issues.filter((i) => i.severity === severity).map((i) => i.code);

function outline(overrides: Partial<OutlineOutput> = {}): OutlineOutput {
  return OutlineOutputSchema.parse({
    title: 'Learn Linux',
    description: 'A 4-week plan.',
    category: 'learning',
    goal: 'Be comfortable on the Linux command line',
    durationWeeks: 4,
    modules: { plan: true, habits: false, metrics: true },
    progressModel: 'milestones',
    progressMetricKey: null,
    metrics: [
      {
        key: 'study_minutes',
        label: 'Study minutes',
        kind: 'duration_minutes',
        unit: 'min',
        aggregation: 'sum',
        targetValue: null,
        targetDirection: null,
        baseline: null,
      },
    ],
    habits: [],
    sections: [{ tempId: 's1', title: 'Basics', description: '' }],
    milestones: [
      {
        tempId: 'm1',
        sectionTempId: 's1',
        title: 'Shell',
        description: '',
        endWeek: 2,
        completionCriteria: 'Navigate the file system',
        plannedTopics: ['cd', 'ls'],
        weight: 1,
      },
      {
        tempId: 'm2',
        sectionTempId: 's1',
        title: 'Files',
        description: '',
        endWeek: 4,
        completionCriteria: 'Edit files',
        plannedTopics: ['vim'],
        weight: 1,
      },
    ],
    recommendations: [],
    potentialDifficulties: [],
    ...overrides,
  });
}

const task = (
  id: string,
  week: number,
  session: number,
  extra: Partial<TaskBatchOutput['tasks'][number]> = {},
) => ({
  tempId: id,
  milestoneTempId: week <= 2 ? 'm1' : 'm2',
  title: `Task ${id}`,
  description: '',
  week,
  session,
  estimatedMinutes: 60,
  priority: 'medium' as const,
  kind: 'learn' as const,
  completionCriteria: 'done',
  dependsOn: [],
  resources: [],
  ...extra,
});

const calendar = { startDate: '2027-01-04', studyDays: [1, 3, 5] };
const ctx = (o = outline()) => ({
  outline: o,
  calendar,
  window: { fromWeek: 1, toWeek: 2 },
  minutesPerDay: 60,
});
const fullBatch = (): TaskBatchOutput =>
  TaskBatchOutputSchema.parse({
    tasks: [1, 2].flatMap((w) => [1, 2, 3].map((s) => task(`t${(w - 1) * 3 + s}`, w, s))),
  });

describe('validateIntake', () => {
  const brief = {
    goal: 'g',
    category: 'learning',
    currentLevel: 'none',
    targetOutcome: 't',
    minutesPerDay: 60,
    studyDays: [1],
    durationWeeks: 4,
    focusTopics: [],
    constraints: [],
    numericTarget: null,
    trackingNeeds: [],
    needsDailyTasks: true,
  } as const;
  it('requires questions when clarifying', () => {
    const out = { status: 'needs_clarification', questions: [], brief } as unknown as IntakeOutput;
    expect(codes(validateIntake(out))).toContain('CLARIFY_WITHOUT_QUESTIONS');
  });
  it('accepts a ready brief', () => {
    expect(
      hasErrors(
        validateIntake({ status: 'ready', questions: [], brief } as unknown as IntakeOutput),
      ),
    ).toBe(false);
  });
});

describe('validateOutline', () => {
  it('accepts a consistent outline', () => {
    expect(hasErrors(validateOutline(outline()))).toBe(false);
  });

  it('rejects duplicate ids and unknown sections', () => {
    const o = outline();
    o.milestones[1]!.tempId = 'm1';
    o.milestones[0]!.sectionTempId = 'nope';
    expect(codes(validateOutline(o))).toEqual(
      expect.arrayContaining(['DUPLICATE_ID', 'UNKNOWN_SECTION']),
    );
  });

  it('rejects milestones out of order or beyond the plan', () => {
    const o = outline();
    o.milestones[0]!.endWeek = 3;
    o.milestones[1]!.endWeek = 5;
    expect(codes(validateOutline(o))).toEqual(expect.arrayContaining(['MILESTONE_OUT_OF_RANGE']));
    o.milestones[1]!.endWeek = 2;
    expect(codes(validateOutline(o))).toContain('MILESTONE_ORDER');
  });

  it('rejects module flags that do not match content', () => {
    expect(
      codes(validateOutline(outline({ modules: { plan: true, habits: true, metrics: true } }))),
    ).toContain('HABITS_MODULE_MISMATCH');
    expect(codes(validateOutline(outline({ milestones: [] })))).toContain(
      'PLAN_WITHOUT_MILESTONES',
    );
  });

  it('requires a target metric for metric_target progress', () => {
    expect(
      codes(
        validateOutline(
          outline({ progressModel: 'metric_target', progressMetricKey: 'study_minutes' }),
        ),
      ),
    ).toContain('PROGRESS_METRIC');
    const metrics = [
      { ...outline().metrics[0]!, targetValue: 600, targetDirection: 'increase' as const },
    ];
    expect(
      hasErrors(
        validateOutline(
          outline({ progressModel: 'metric_target', progressMetricKey: 'study_minutes', metrics }),
        ),
      ),
    ).toBe(false);
  });

  it('checks habit schedules and metric references', () => {
    const habits = [
      {
        tempId: 'h1',
        title: 'Read',
        description: '',
        scheduleType: 'weekdays' as const,
        weekdays: [],
        timesPerWeek: null,
        intervalDays: null,
        metricKeys: ['pages'],
        target: null,
      },
    ];
    const issues = validateOutline(
      outline({ habits, modules: { plan: true, habits: true, metrics: true } }),
    );
    expect(codes(issues)).toEqual(expect.arrayContaining(['HABIT_SCHEDULE', 'UNKNOWN_METRIC']));
  });

  it('warns (not errors) when the outline disagrees with the brief', () => {
    const brief = { durationWeeks: 8, category: 'project' } as Parameters<
      typeof validateOutline
    >[1];
    const issues = validateOutline(outline(), brief);
    expect(codes(issues, 'warning')).toEqual(
      expect.arrayContaining(['DURATION_MISMATCH', 'CATEGORY_MISMATCH']),
    );
    expect(hasErrors(issues)).toBe(false);
  });
});

describe('validateTaskBatch', () => {
  it('accepts a batch that fills the window within capacity', () => {
    const issues = validateTaskBatch(fullBatch(), ctx());
    expect(issues).toEqual([]);
  });

  it('rejects tasks outside the window, bad sessions and unknown milestones', () => {
    const b = fullBatch();
    b.tasks[0]!.week = 3;
    b.tasks[1]!.session = 4;
    b.tasks[2]!.milestoneTempId = 'm9';
    expect(codes(validateTaskBatch(b, ctx()))).toEqual(
      expect.arrayContaining(['OUT_OF_WINDOW', 'BAD_SESSION', 'UNKNOWN_MILESTONE']),
    );
  });

  it('rejects tasks scheduled after their milestone ends', () => {
    const b = fullBatch();
    b.tasks[5]!.milestoneTempId = 'm1';
    b.tasks[5]!.week = 2;
    const o = outline();
    o.milestones[0]!.endWeek = 1;
    expect(codes(validateTaskBatch(b, ctx(o)))).toContain('AFTER_MILESTONE');
  });

  it('rejects unknown, later-scheduled and cyclic dependencies', () => {
    const b = fullBatch();
    b.tasks[0]!.dependsOn = ['t2']; // t2 is later
    b.tasks[1]!.dependsOn = ['zzz'];
    expect(codes(validateTaskBatch(b, ctx()))).toEqual(
      expect.arrayContaining(['DEPENDENCY_ORDER', 'UNKNOWN_DEPENDENCY']),
    );
    const c = fullBatch();
    c.tasks[0]!.dependsOn = ['t1'];
    expect(codes(validateTaskBatch(c, ctx()))).toContain('DEPENDENCY_CYCLE');
  });

  it('rejects days far over capacity and warns on slight overload or empty days', () => {
    const b = fullBatch();
    b.tasks[0]!.estimatedMinutes = 100; // > 1.5 × 60
    b.tasks[1]!.estimatedMinutes = 75; // > 1.15 × 60
    b.tasks.pop(); // leave a study day empty
    const issues = validateTaskBatch(b, ctx());
    expect(codes(issues)).toContain('OVER_CAPACITY');
    expect(codes(issues, 'warning')).toEqual(
      expect.arrayContaining(['OVER_CAPACITY_SLIGHT', 'EMPTY_SESSION']),
    );
  });

  it('rejects a batch that leaves most study days empty (LOW_COVERAGE)', () => {
    const sparse = TaskBatchOutputSchema.parse({ tasks: [task('t1', 1, 1), task('t2', 2, 1)] }); // 2 of 6
    expect(codes(validateTaskBatch(sparse, ctx()))).toContain('LOW_COVERAGE');
    const half = TaskBatchOutputSchema.parse({
      tasks: [task('t1', 1, 1), task('t2', 1, 2), task('t3', 2, 1)],
    }); // 3 of 6
    expect(codes(validateTaskBatch(half, ctx()))).not.toContain('LOW_COVERAGE');
  });

  it('rejects an empty batch and duplicate ids', () => {
    expect(codes(validateTaskBatch({ tasks: [] }, ctx()))).toContain('EMPTY_BATCH');
    const b = fullBatch();
    b.tasks[1]!.tempId = 't1';
    expect(codes(validateTaskBatch(b, ctx()))).toContain('DUPLICATE_ID');
  });
});

describe('prompt v2 checks', () => {
  const brief = (over: Partial<AiBrief> = {}): AiBrief => ({
    goal: 'g',
    category: 'learning',
    currentLevel: 'none',
    targetOutcome: 't',
    minutesPerDay: 60,
    studyDays: [1, 2, 3, 4, 5, 6, 7],
    durationWeeks: 4,
    focusTopics: [],
    constraints: [],
    numericTarget: null,
    trackingNeeds: [],
    needsDailyTasks: true,
    milestoneCadence: 'unspecified',
    ...over,
  });
  const habit = (over: Partial<OutlineOutput['habits'][number]> = {}) => ({
    tempId: 'h1',
    title: 'Daily study session',
    description: '',
    scheduleType: 'daily' as const,
    weekdays: [],
    timesPerWeek: null,
    intervalDays: null,
    metricKeys: ['study_minutes'],
    target: null,
    ...over,
  });
  const withHabits = (habits: OutlineOutput['habits'], over: Partial<OutlineOutput> = {}) =>
    outline({ habits, modules: { plan: true, habits: habits.length > 0, metrics: true }, ...over });

  describe('1. redundant study habit', () => {
    it('rejects a daily study habit when tasks already schedule daily study', () => {
      expect(codes(validateOutline(withHabits([habit()]), brief()))).toContain(
        'REDUNDANT_STUDY_HABIT',
      );
    });
    it('also catches weekday and times-per-week habits covering the study days', () => {
      const b = brief({ studyDays: [1, 3, 5] });
      const weekdays = habit({ scheduleType: 'weekdays', weekdays: [1, 3, 5], title: 'Practice' });
      const tpw = habit({
        scheduleType: 'times_per_week',
        timesPerWeek: 3,
        title: 'Coding session',
      });
      expect(codes(validateOutline(withHabits([weekdays]), b))).toContain('REDUNDANT_STUDY_HABIT');
      expect(codes(validateOutline(withHabits([tpw]), b))).toContain('REDUNDANT_STUDY_HABIT');
    });
    it('allows a separate routine, and study habits on plans without daily tasks', () => {
      const flashcards = habit({ title: 'Vocabulary flashcards', metricKeys: [] });
      expect(codes(validateOutline(withHabits([flashcards]), brief()))).not.toContain(
        'REDUNDANT_STUDY_HABIT',
      );
      const workout = habit({ title: 'Workout', metricKeys: [] });
      expect(codes(validateOutline(withHabits([workout]), brief()))).not.toContain(
        'REDUNDANT_STUDY_HABIT',
      );
      expect(
        codes(validateOutline(withHabits([habit()]), brief({ needsDailyTasks: false }))),
      ).not.toContain('REDUNDANT_STUDY_HABIT');
    });
  });

  describe('2. milestone density', () => {
    it('computes about one every 1-2 weeks', () => {
      expect(milestoneCountRange(17)).toEqual({ min: 9, max: 17 });
      expect(milestoneCountRange(26)).toEqual({ min: 13, max: 26 });
      expect(milestoneCountRange(1)).toEqual({ min: 1, max: 1 });
    });
    const ms = (ends: number[]) =>
      ends.map((endWeek, i) => ({
        tempId: `m${i + 1}`,
        sectionTempId: 's1',
        title: `M${i + 1}`,
        description: '',
        endWeek,
        completionCriteria: 'c',
        plannedTopics: ['t'],
        weight: 1,
      }));
    it('rejects 3 milestones over 17 weeks', () => {
      const o = outline({ durationWeeks: 17, milestones: ms([6, 12, 17]) });
      const issues = validateOutline(o);
      expect(codes(issues)).toContain('MILESTONES_TOO_SPARSE');
      expect(codes(issues, 'warning')).toContain('MILESTONE_GAP');
    });
    it('accepts 9 milestones over 17 weeks, warns above one per week', () => {
      const nine = outline({ durationWeeks: 17, milestones: ms([2, 4, 6, 8, 10, 12, 14, 16, 17]) });
      expect(hasErrors(validateOutline(nine))).toBe(false);
      const many = outline({ durationWeeks: 2, milestones: ms([1, 1, 2]) });
      expect(codes(validateOutline(many), 'warning')).toContain('MILESTONES_TOO_DENSE');
    });
    it('honours an explicit weekly request: one per week', () => {
      expect(milestoneCountRange(26, 'weekly')).toEqual({ min: 25, max: 26 });
      const ends13 = Array.from({ length: 13 }, (_, i) => (i + 1) * 2);
      const weeklyBrief = brief({ durationWeeks: 26, milestoneCadence: 'weekly' });
      const thirteen = outline({ durationWeeks: 26, milestones: ms(ends13) });
      const issues = validateOutline(thirteen, weeklyBrief);
      expect(codes(issues)).toContain('MILESTONES_TOO_SPARSE');
      expect(issues.find((i) => i.code === 'MILESTONES_TOO_SPARSE')?.message).toContain('weekly');
      // The same 13 milestones are fine without the weekly request.
      expect(codes(validateOutline(thirteen, brief({ durationWeeks: 26 })))).not.toContain(
        'MILESTONES_TOO_SPARSE',
      );
      const weekly = outline({
        durationWeeks: 26,
        milestones: ms(Array.from({ length: 26 }, (_, i) => i + 1)),
      });
      expect(codes(validateOutline(weekly, weeklyBrief))).not.toContain('MILESTONES_TOO_SPARSE');
    });
    it('honours an explicit monthly request below the default density', () => {
      expect(milestoneCountRange(26, 'monthly')).toEqual({ min: 5, max: 7 });
      const monthly = outline({ durationWeeks: 26, milestones: ms([4, 9, 13, 17, 22, 26]) });
      const b = brief({ durationWeeks: 26, milestoneCadence: 'monthly' });
      expect(codes(validateOutline(monthly, b))).not.toContain('MILESTONES_TOO_SPARSE');
    });
    it('only applies to milestone-progress plans', () => {
      const o = outline({ durationWeeks: 17, milestones: ms([17]), progressModel: 'tasks' });
      expect(codes(validateOutline(o))).not.toContain('MILESTONES_TOO_SPARSE');
    });
  });

  describe('3. per-period targets vs totals', () => {
    const habitBrief = brief({ category: 'habit', minutesPerDay: 30, needsDailyTasks: false });
    const reading = (
      target: OutlineOutput['habits'][number]['target'],
      metricTarget: number | null,
    ) =>
      outline({
        category: 'habit',
        progressModel: 'habit',
        modules: { plan: false, habits: true, metrics: true },
        milestones: [],
        sections: [],
        habits: [habit({ title: 'Read', metricKeys: ['reading_minutes'], target })],
        metrics: [
          {
            key: 'reading_minutes',
            label: 'Minutes read',
            kind: 'duration_minutes',
            unit: 'min',
            aggregation: 'sum',
            targetValue: metricTarget,
            targetDirection: metricTarget === null ? null : 'increase',
            baseline: null,
          },
        ],
      });

    it('accepts "30 minutes a day" as a per-day habit target', () => {
      const o = reading({ metricKey: 'reading_minutes', value: 30, period: 'day' }, null);
      expect(hasErrors(validateOutline(o, habitBrief))).toBe(false);
    });
    it('rejects 30 minutes stored as the metric total', () => {
      const issues = validateOutline(reading(null, 30), habitBrief);
      expect(codes(issues)).toEqual(
        expect.arrayContaining(['PER_PERIOD_AS_TOTAL', 'HABIT_TARGET_MISSING']),
      );
    });
    it('rejects a total no larger than one week of the habit target', () => {
      const o = reading({ metricKey: 'reading_minutes', value: 30, period: 'day' }, 210);
      expect(codes(validateOutline(o, habitBrief))).toContain('PER_PERIOD_AS_TOTAL');
    });
    it('accepts a genuine cumulative total alongside a per-day target', () => {
      const o = reading({ metricKey: 'reading_minutes', value: 30, period: 'day' }, 2700);
      expect(hasErrors(validateOutline(o, habitBrief))).toBe(false);
    });
    it('requires the target metric to be one of the habit metrics', () => {
      const o = reading({ metricKey: 'pages', value: 20, period: 'day' }, null);
      expect(codes(validateOutline(o, habitBrief))).toContain('HABIT_TARGET_METRIC');
    });
  });
});
