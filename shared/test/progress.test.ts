import { describe, expect, it } from 'vitest';
import {
  expectedProgress,
  isMilestoneFullyPlanned,
  MILESTONE_UNPLANNED_CAP,
  milestoneProgress,
  taskProgress,
  trackerProgress,
  type ProgressMilestone,
  type ProgressTask,
  type TaskStatus,
  type TrackerProgressInput,
} from '../src/index.js';

const t = (status: TaskStatus, milestoneId: string | null = null, weight = 1): ProgressTask => ({
  status,
  milestoneId,
  weight,
});
const m = (
  id: string,
  dueDate: string | null,
  extra: Partial<ProgressMilestone> = {},
): ProgressMilestone => ({
  id,
  weight: 1,
  dueDate,
  manuallyCompleted: false,
  ...extra,
});
const input = (over: Partial<TrackerProgressInput>): TrackerProgressInput => ({
  model: 'tasks',
  skipped: 'incomplete',
  tasks: [],
  milestones: [],
  planning: null,
  startDate: '2027-01-04',
  targetDate: null,
  today: '2027-01-04',
  ...over,
});

describe('taskProgress (spec §7)', () => {
  it('is completed / eligible', () => {
    expect(
      taskProgress([t('completed'), t('not_started'), t('in_progress'), t('completed')]),
    ).toEqual({
      percent: 50,
      completed: 2,
      eligible: 4,
      isEmpty: false,
    });
  });

  it('never counts skipped as completed; keeps it in the denominator by default', () => {
    expect(taskProgress([t('completed'), t('skipped')]).percent).toBe(50);
  });

  it('can exclude skipped tasks from the denominator (per tracker)', () => {
    expect(taskProgress([t('completed'), t('skipped')], 'excluded')).toMatchObject({
      percent: 100,
      eligible: 1,
    });
  });

  it('returns 0 with isEmpty when there is nothing eligible (no division by zero)', () => {
    expect(taskProgress([])).toEqual({ percent: 0, completed: 0, eligible: 0, isEmpty: true });
    expect(taskProgress([t('skipped')], 'excluded').isEmpty).toBe(true);
  });

  it('supports weights', () => {
    expect(taskProgress([t('completed', null, 3), t('not_started', null, 1)]).percent).toBe(75);
  });

  it('reopening a task lowers progress immediately (pure recomputation)', () => {
    const before = taskProgress([t('completed'), t('completed')]).percent;
    const after = taskProgress([t('completed'), t('not_started')]).percent;
    expect([before, after]).toEqual([100, 50]);
  });

  it('never exceeds 100 or goes below 0, and rounds to one decimal', () => {
    expect(taskProgress([t('completed'), t('not_started'), t('not_started')]).percent).toBe(33.3);
    expect(taskProgress([t('completed', null, -5), t('not_started')]).percent).toBe(0);
  });
});

describe('milestone cap until fully planned (review R1)', () => {
  const planningThrough = (d: string) => ({
    planning: { generatedThrough: d },
    targetDate: '2027-07-04',
  });

  it('all tasks done but generatedThrough before the due date → 99, not 100', () => {
    const fullyPlanned = isMilestoneFullyPlanned(
      { dueDate: '2027-01-31' },
      planningThrough('2027-01-17'),
    );
    expect(fullyPlanned).toBe(false);
    const p = milestoneProgress(m('m1', '2027-01-31'), [t('completed'), t('completed')], {
      fullyPlanned,
    });
    expect(p).toMatchObject({
      percent: MILESTONE_UNPLANNED_CAP,
      capped: true,
      status: 'in_progress',
    });
  });

  it('after a batch extends generatedThrough to or past the due date → 100', () => {
    for (const through of ['2027-01-31', '2027-02-14']) {
      const fullyPlanned = isMilestoneFullyPlanned(
        { dueDate: '2027-01-31' },
        planningThrough(through),
      );
      const p = milestoneProgress(m('m1', '2027-01-31'), [t('completed')], { fullyPlanned });
      expect(p).toMatchObject({ percent: 100, capped: false, status: 'completed' });
    }
  });

  it('uncovered but manually completed → 100', () => {
    const p = milestoneProgress(
      m('m1', '2027-01-31', { manuallyCompleted: true }),
      [t('not_started')],
      {
        fullyPlanned: false,
      },
    );
    expect(p).toMatchObject({ percent: 100, capped: false, status: 'completed' });
  });

  it('uncovered and partly complete (3/4) → 75: the cap only bites at the top', () => {
    const tasks = [t('completed'), t('completed'), t('completed'), t('not_started')];
    expect(milestoneProgress(m('m1', '2027-01-31'), tasks, { fullyPlanned: false })).toMatchObject({
      percent: 75,
      capped: false,
    });
  });

  it('manual tracker (planning null) with all tasks done → 100', () => {
    const fullyPlanned = isMilestoneFullyPlanned(
      { dueDate: '2027-01-31' },
      { planning: null, targetDate: null },
    );
    expect(fullyPlanned).toBe(true);
    expect(
      milestoneProgress(m('m1', '2027-01-31'), [t('completed')], { fullyPlanned }).percent,
    ).toBe(100);
  });

  it('no due date falls back to the target date; with neither date it counts as fully planned', () => {
    expect(isMilestoneFullyPlanned({ dueDate: null }, planningThrough('2027-03-01'))).toBe(false); // target 2027-07-04
    expect(isMilestoneFullyPlanned({ dueDate: null }, planningThrough('2027-07-04'))).toBe(true);
    expect(
      isMilestoneFullyPlanned(
        { dueDate: null },
        { planning: { generatedThrough: '2027-01-01' }, targetDate: null },
      ),
    ).toBe(true);
  });

  it('tracker-level milestones progress cannot reach 100 while any milestone is capped', () => {
    const res = trackerProgress(
      input({
        model: 'milestones',
        planning: { generatedThrough: '2027-01-17' },
        targetDate: '2027-01-31',
        milestones: [m('m1', '2027-01-10'), m('m2', '2027-01-31')],
        tasks: [t('completed', 'm1'), t('completed', 'm2')],
      }),
    );
    expect(res.milestones.map((x) => [x.percent, x.capped])).toEqual([
      [100, false],
      [99, true],
    ]);
    expect(res.percent).toBe(99.5);
    expect(res.percent).toBeLessThan(100);
  });
});

describe('trackerProgress', () => {
  it('milestones model: weighted average of milestones; tasks without a milestone form a bucket', () => {
    const res = trackerProgress(
      input({
        model: 'milestones',
        milestones: [m('m1', null, { weight: 3 }), m('m2', null)],
        tasks: [
          t('completed', 'm1'),
          t('not_started', 'm2'),
          t('completed', null),
          t('not_started', null),
        ],
      }),
    );
    // m1 100 × 3, m2 0 × 1, bucket 50 × 1 → 350 / 5 = 70
    expect(res.percent).toBe(70);
    expect(res).toMatchObject({ completed: 2, eligible: 4, isEmpty: false });
  });

  it('milestones model: a milestone with no tasks yet counts as 0', () => {
    const res = trackerProgress(
      input({
        model: 'milestones',
        milestones: [m('m1', null), m('m2', null)],
        tasks: [t('completed', 'm1')],
      }),
    );
    expect(res.percent).toBe(50);
    expect(res.milestones[1]).toMatchObject({ percent: 0, isEmpty: true, status: 'not_started' });
  });

  it('empty tracker → 0 and isEmpty for both models', () => {
    expect(trackerProgress(input({})).isEmpty).toBe(true);
    expect(trackerProgress(input({ model: 'milestones' })).isEmpty).toBe(true);
  });

  it('tasks model ignores milestone weights but still reports per-milestone progress', () => {
    const res = trackerProgress(
      input({
        milestones: [m('m1', null, { weight: 9 })],
        tasks: [t('completed', 'm1'), t('not_started', null)],
      }),
    );
    expect(res.percent).toBe(50);
    expect(res.milestones[0]!.percent).toBe(100);
  });

  it('milestone status is in_progress as soon as a task is started', () => {
    const p = milestoneProgress(m('m1', null), [t('in_progress'), t('not_started')], {
      fullyPlanned: true,
    });
    expect(p.status).toBe('in_progress');
  });
});

describe('expectedProgress (shown beside real progress, never mixed in)', () => {
  it('is the share of the timeline elapsed', () => {
    expect(expectedProgress('2027-01-01', '2027-01-11', '2027-01-06')).toBe(50);
    expect(expectedProgress('2027-01-01', '2027-01-11', '2026-12-25')).toBe(0);
    expect(expectedProgress('2027-01-01', '2027-01-11', '2027-02-01')).toBe(100);
    expect(expectedProgress('2027-01-01', null, '2027-01-06')).toBeNull();
    expect(expectedProgress('2027-01-01', '2027-01-01', '2027-01-01')).toBe(100);
  });

  it('is reported by trackerProgress without changing percent', () => {
    const res = trackerProgress(
      input({ targetDate: '2027-01-14', today: '2027-01-09', tasks: [t('not_started')] }),
    );
    expect(res.percent).toBe(0);
    expect(res.expectedPercent).toBe(50);
  });
});
