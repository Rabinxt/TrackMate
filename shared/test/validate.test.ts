import { describe, expect, it } from 'vitest';
import {
  hasErrors,
  OutlineOutputSchema,
  TaskBatchOutputSchema,
  validateIntake,
  validateOutline,
  validateTaskBatch,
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

  it('rejects an empty batch and duplicate ids', () => {
    expect(codes(validateTaskBatch({ tasks: [] }, ctx()))).toContain('EMPTY_BATCH');
    const b = fullBatch();
    b.tasks[1]!.tempId = 't1';
    expect(codes(validateTaskBatch(b, ctx()))).toContain('DUPLICATE_ID');
  });
});
