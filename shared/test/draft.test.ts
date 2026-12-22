import { describe, expect, it } from 'vitest';
import {
  applyBatch,
  draftToOutline,
  NewTrackerDraftSchema,
  OutlineOutputSchema,
  outlineToDraft,
  shiftDraftDates,
  validateDraft,
  validateOutline,
  weekOf,
  type AiBrief,
  type NewTrackerDraft,
  type OutlineOutput,
} from '../src/index.js';

const outline: OutlineOutput = OutlineOutputSchema.parse({
  title: 'Learn Linux',
  description: 'Four weeks.',
  category: 'learning',
  goal: 'CLI comfort',
  durationWeeks: 4,
  modules: { plan: true, habits: false, metrics: true },
  progressModel: 'milestones',
  progressMetricKey: null,
  metrics: [
    {
      key: 'study_minutes',
      label: 'Minutes',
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
      completionCriteria: 'cd/ls',
      plannedTopics: ['cd'],
      weight: 1,
    },
    {
      tempId: 'm2',
      sectionTempId: 's1',
      title: 'Files',
      description: '',
      endWeek: 4,
      completionCriteria: 'vim',
      plannedTopics: ['vim'],
      weight: 1,
    },
  ],
  recommendations: [],
  potentialDifficulties: [],
});
const calendar = { startDate: '2027-01-04', studyDays: [1, 3, 5] };
const batch = {
  tasks: [
    {
      tempId: 't1',
      milestoneTempId: 'm1',
      title: 'Install',
      description: '',
      week: 1,
      session: 1,
      estimatedMinutes: 60,
      priority: 'high' as const,
      kind: 'build' as const,
      completionCriteria: 'done',
      dependsOn: [],
      resources: ['Linux Journey'],
    },
    {
      tempId: 't2',
      milestoneTempId: 'm1',
      title: 'cd',
      description: '',
      week: 1,
      session: 3,
      estimatedMinutes: 60,
      priority: 'medium' as const,
      kind: 'learn' as const,
      completionCriteria: 'done',
      dependsOn: ['t1'],
      resources: [],
    },
  ],
};

describe('outlineToDraft', () => {
  it('turns weeks and sessions into calendar dates and keeps refs', () => {
    const d = outlineToDraft(outline, calendar, {
      output: batch,
      window: { fromWeek: 1, toWeek: 2 },
    });
    expect(NewTrackerDraftSchema.parse(d)).toBeTruthy();
    expect(d).toMatchObject({
      startDate: '2027-01-04',
      targetDate: '2027-01-31',
      generatedThrough: '2027-01-17',
      batchWeeks: 2,
    });
    expect(d.milestones.map((m) => m.dueDate)).toEqual(['2027-01-17', '2027-01-31']);
    expect(d.tasks.map((t) => [t.ref, t.dueDate, t.dependsOn])).toEqual([
      ['t1', '2027-01-04', []], // Monday
      ['t2', '2027-01-08', ['t1']], // third study day = Friday
    ]);
    expect(validateDraft(d).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('applyBatch prefixes refs (regeneration) without colliding', () => {
    const d = outlineToDraft(outline, calendar, {
      output: batch,
      window: { fromWeek: 1, toWeek: 2 },
    });
    applyBatch(d, batch, calendar, { fromWeek: 1, toWeek: 1 }, 'r2_');
    expect(d.tasks.map((t) => t.ref)).toEqual(['t1', 't2', 'r2_t1', 'r2_t2']);
    expect(d.tasks[3]!.dependsOn).toEqual(['r2_t1']);
    expect(d.generatedThrough).toBe('2027-01-17'); // never moves backwards
  });
});

describe('shiftDraftDates', () => {
  it('moves every date by the same number of days', () => {
    const d = outlineToDraft(outline, calendar, {
      output: batch,
      window: { fromWeek: 1, toWeek: 2 },
    });
    const s = shiftDraftDates(d, '2027-01-11');
    expect(s).toMatchObject({
      startDate: '2027-01-11',
      targetDate: '2027-02-07',
      generatedThrough: '2027-01-24',
    });
    expect(s.tasks.map((t) => t.dueDate)).toEqual(['2027-01-11', '2027-01-15']);
    expect(s.milestones.map((m) => m.dueDate)).toEqual(['2027-01-24', '2027-02-07']);
  });
});

describe('draftToOutline / weekOf', () => {
  it('round-trips milestone weeks so later batches follow the edited plan', () => {
    expect(weekOf('2027-01-04', '2027-01-04')).toBe(1);
    expect(weekOf('2027-01-04', '2027-01-10')).toBe(1);
    expect(weekOf('2027-01-04', '2027-01-11')).toBe(2);
    const d = outlineToDraft(outline, calendar);
    const o = draftToOutline(d);
    expect(o.durationWeeks).toBe(4);
    expect(o.milestones.map((m) => [m.tempId, m.endWeek])).toEqual([
      ['m1', 2],
      ['m2', 4],
    ]);
  });
});

describe('validateDraft', () => {
  const draft = (): NewTrackerDraft =>
    outlineToDraft(outline, calendar, { output: batch, window: { fromWeek: 1, toWeek: 2 } });
  const codes = (d: NewTrackerDraft) =>
    validateDraft(d)
      .filter((i) => i.severity === 'error')
      .map((i) => i.code);

  it('applies the field rules the server enforces, with readable messages (Phase 10)', () => {
    expect(validateDraft(draft()).filter((i) => i.severity === 'error')).toEqual([]);
    const d = draft();
    d.title = '';
    d.tasks[1]!.title = 'x'.repeat(201);
    const errors = validateDraft(d).filter((i) => i.code === 'INVALID_FIELD');
    expect(errors.map((e) => [e.path, e.message])).toEqual(
      expect.arrayContaining([
        ['title', 'Title is required'],
        ['tasks.1.title', 'Task 2 title is too long (at most 200 characters)'],
      ]),
    );
    expect(errors.every((e) => !/expected|>=|<=/.test(e.message))).toBe(true);
  });

  it('rejects dates outside the tracker, unknown refs, self and cyclic dependencies', () => {
    const d = draft();
    d.tasks[0]!.dueDate = '2026-12-31';
    d.tasks[1]!.milestoneRef = 'zz';
    expect(codes(d)).toEqual(expect.arrayContaining(['DATE_OUT_OF_RANGE', 'UNKNOWN_MILESTONE']));
    const cyc = draft();
    cyc.tasks[0]!.dependsOn = ['t2'];
    expect(codes(cyc)).toContain('DEPENDENCY_CYCLE');
    const self = draft();
    self.tasks[0]!.dependsOn = ['t1'];
    expect(codes(self)).toContain('SELF_DEPENDENCY');
  });

  it('rejects duplicate refs and inconsistent progress models', () => {
    const d = draft();
    d.tasks[1]!.ref = 't1';
    expect(codes(d)).toContain('DUPLICATE_REF');
    const m = draft();
    m.progressModel = 'metric_target';
    m.progressMetricKey = 'study_minutes'; // no target
    expect(codes(m)).toContain('PROGRESS_MODEL');
    const h = draft();
    h.progressModel = 'habit';
    expect(codes(h)).toContain('PROGRESS_MODEL');
  });
});

describe('habit trackers get no milestones unless asked (Phase 4 fix)', () => {
  const habitOutline = OutlineOutputSchema.parse({
    ...outline,
    category: 'habit',
    progressModel: 'habit',
    habits: [
      {
        tempId: 'h1',
        title: 'Read',
        description: '',
        scheduleType: 'daily',
        weekdays: [],
        timesPerWeek: null,
        intervalDays: null,
        metricKeys: ['study_minutes'],
        target: { metricKey: 'study_minutes', value: 30, period: 'day' },
      },
    ],
    modules: { plan: true, habits: true, metrics: true },
  });
  const brief = (cadence: AiBrief['milestoneCadence']) =>
    ({
      milestoneCadence: cadence,
      needsDailyTasks: false,
      minutesPerDay: 30,
      studyDays: [1, 2, 3, 4, 5, 6, 7],
      durationWeeks: 4,
      category: 'habit',
    }) as AiBrief;
  const errors = (b: AiBrief, o = habitOutline) =>
    validateOutline(o, b)
      .filter((i) => i.severity === 'error')
      .map((i) => i.code);

  it('rejects milestones on a habit tracker', () => {
    expect(errors(brief('unspecified'))).toContain('MILESTONES_ON_HABIT_TRACKER');
  });
  it('allows them when the user asked for checkpoints', () => {
    expect(errors(brief('monthly'))).not.toContain('MILESTONES_ON_HABIT_TRACKER');
  });
  it('accepts a plan-free habit tracker', () => {
    const plain = {
      ...habitOutline,
      modules: { plan: false, habits: true, metrics: true },
      sections: [],
      milestones: [],
    };
    expect(errors(brief('unspecified'), plain)).toEqual([]);
  });
});
