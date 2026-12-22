import { describe, expect, it } from 'vitest';
import {
  aggregateMetric,
  dayState,
  habitPeriodProgress,
  habitStats,
  isScheduled,
  metricTargetProgress,
  todayIn,
  trackerProgress,
  weekStart,
  type CheckInStatus,
  type HabitWindow,
} from '../src/index.js';

// 2027-01-04 is a Monday.
const win = (
  schedule: Partial<HabitWindow['schedule']>,
  extra: Partial<HabitWindow> = {},
): HabitWindow => ({
  schedule: { type: 'daily', weekdays: [], timesPerWeek: null, intervalDays: null, ...schedule },
  startDate: '2027-01-04',
  endDate: null,
  weekStartsOn: 1,
  ...extra,
});
const ci = (entries: Record<string, CheckInStatus>) => new Map(Object.entries(entries));

describe('isScheduled', () => {
  it('handles each schedule type and the habit window', () => {
    expect(isScheduled(win({}), '2027-01-03')).toBe(false); // before start
    expect(isScheduled(win({}), '2027-01-09')).toBe(true);
    const mwf = win({ type: 'weekdays', weekdays: [1, 3, 5] });
    expect(['2027-01-04', '2027-01-05', '2027-01-06'].map((d) => isScheduled(mwf, d))).toEqual([
      true,
      false,
      true,
    ]);
    const every3 = win({ type: 'every_n_days', intervalDays: 3 });
    expect(
      ['2027-01-04', '2027-01-05', '2027-01-07', '2027-01-10'].map((d) => isScheduled(every3, d)),
    ).toEqual([true, false, true, true]);
    expect(isScheduled(win({}, { endDate: '2027-01-10' }), '2027-01-11')).toBe(false);
  });

  it('weekStart honours the user preference', () => {
    expect(weekStart('2027-01-07', 1)).toBe('2027-01-04'); // Thu → Monday
    expect(weekStart('2027-01-07', 7)).toBe('2027-01-03'); // Thu → Sunday
    expect(weekStart('2027-01-03', 1)).toBe('2026-12-28'); // Sunday belongs to previous Mon-week
  });
});

describe('daily streaks', () => {
  it('counts consecutive done days; today is pending, not missed', () => {
    const s = habitStats(
      win({}),
      ci({ '2027-01-04': 'done', '2027-01-05': 'done', '2027-01-06': 'done' }),
      '2027-01-07',
    );
    expect(s).toMatchObject({
      unit: 'days',
      currentStreak: 3,
      longestStreak: 3,
      done: 3,
      missed: 0,
      completionRate: 1,
    });
    expect(s.today).toEqual({ scheduled: true, status: 'pending' });
  });

  it('a missed day breaks the streak; longest is kept', () => {
    const s = habitStats(
      win({}),
      ci({ '2027-01-04': 'done', '2027-01-05': 'done', '2027-01-07': 'done' }),
      '2027-01-07',
    );
    expect(s).toMatchObject({ currentStreak: 1, longestStreak: 2, missed: 1 });
    expect(s.completionRate).toBeCloseTo(3 / 4);
  });

  it('a skipped day neither counts nor breaks', () => {
    const s = habitStats(
      win({}),
      ci({ '2027-01-04': 'done', '2027-01-05': 'skipped', '2027-01-06': 'done' }),
      '2027-01-06',
    );
    expect(s).toMatchObject({
      currentStreak: 2,
      done: 2,
      skipped: 1,
      missed: 0,
      completionRate: 1,
    });
  });

  it('unscheduled days never break the streak (weekday habit)', () => {
    const mwf = win({ type: 'weekdays', weekdays: [1, 3, 5] });
    // Mon, Wed, Fri done; the following Monday checked; Tue/Thu/weekend are not scheduled.
    const s = habitStats(
      mwf,
      ci({
        '2027-01-04': 'done',
        '2027-01-06': 'done',
        '2027-01-08': 'done',
        '2027-01-11': 'done',
      }),
      '2027-01-12',
    );
    expect(s).toMatchObject({ currentStreak: 4, missed: 0 });
    expect(s.today.scheduled).toBe(false);
    expect(dayState(mwf, new Map(), '2027-01-12', '2027-01-12')).toBe('not_scheduled');
  });

  it('every-n-days habits only expect their own days', () => {
    const every2 = win({ type: 'every_n_days', intervalDays: 2 });
    const s = habitStats(every2, ci({ '2027-01-04': 'done', '2027-01-06': 'done' }), '2027-01-09');
    // Due 4, 6, 8 → 8 missed; today (9) not due.
    expect(s).toMatchObject({ currentStreak: 0, longestStreak: 2, missed: 1 });
  });

  it('stops counting after the end date and before the start date', () => {
    const w = win({}, { endDate: '2027-01-05' });
    const s = habitStats(w, ci({ '2027-01-04': 'done', '2027-01-05': 'done' }), '2027-01-20');
    expect(s).toMatchObject({ currentStreak: 2, missed: 0 });
    expect(habitStats(win({}), new Map(), '2027-01-01')).toMatchObject({
      currentStreak: 0,
      completionRate: null,
    });
  });

  it('"today" comes from the user timezone, so the streak is judged per user', () => {
    const checkIns = ci({ '2027-01-04': 'done', '2027-01-05': 'done' });
    const instant = new Date('2027-01-05T14:00:00Z'); // 6 Jan 01:00 in Sydney, 5 Jan in New York
    const sydney = habitStats(win({}), checkIns, todayIn('Australia/Sydney', instant));
    const ny = habitStats(win({}), checkIns, todayIn('America/New_York', instant));
    expect(sydney).toMatchObject({ currentStreak: 2, missed: 0 }); // 6 Jan still pending
    expect(sydney.today.status).toBe('pending');
    expect(ny.today.status).toBe('done');
  });
});

describe('times-per-week habits (weekly streaks)', () => {
  const w3 = win({ type: 'times_per_week', timesPerWeek: 3 });

  it('a week is met at the target; the current week is pending', () => {
    const s = habitStats(
      w3,
      ci({
        '2027-01-04': 'done',
        '2027-01-06': 'done',
        '2027-01-08': 'done',
        '2027-01-11': 'done',
      }),
      '2027-01-12',
    );
    expect(s).toMatchObject({ unit: 'weeks', currentStreak: 1, longestStreak: 1, missed: 0 });
    expect(s.thisWeek).toEqual({ done: 1, target: 3 });
  });

  it('an under-target past week breaks the streak; skips reduce the target', () => {
    const broken = habitStats(w3, ci({ '2027-01-04': 'done', '2027-01-05': 'done' }), '2027-01-12');
    expect(broken).toMatchObject({ currentStreak: 0, missed: 1 });
    const excused = habitStats(
      w3,
      ci({ '2027-01-04': 'done', '2027-01-05': 'done', '2027-01-06': 'skipped' }),
      '2027-01-12',
    );
    expect(excused).toMatchObject({ currentStreak: 1, missed: 0 });
  });

  it('a habit starting mid-week only needs the days that remain', () => {
    const late = win({ type: 'times_per_week', timesPerWeek: 3 }, { startDate: '2027-01-09' }); // Saturday
    const s = habitStats(late, ci({ '2027-01-09': 'done', '2027-01-10': 'done' }), '2027-01-11');
    expect(s).toMatchObject({ currentStreak: 1, missed: 0 }); // 2 days available → target 2
  });
});

describe('habitPeriodProgress', () => {
  it('is done / scheduled over the whole period, skips excused', () => {
    const w = win({}, { endDate: '2027-01-13' }); // 10 days
    const p = habitPeriodProgress(
      w,
      ci({ '2027-01-04': 'done', '2027-01-05': 'done', '2027-01-06': 'skipped' }),
      '2027-01-06',
    );
    expect(p).toEqual({ done: 2, total: 9, percent: 22.2 });
  });

  it('weekly habits count up to the target per week', () => {
    const w = win({ type: 'times_per_week', timesPerWeek: 2 }, { endDate: '2027-01-17' }); // 2 weeks
    const p = habitPeriodProgress(
      w,
      ci({ '2027-01-04': 'done', '2027-01-05': 'done', '2027-01-06': 'done' }),
      '2027-01-06',
    );
    expect(p).toEqual({ done: 2, total: 4, percent: 50 });
  });

  it('without an end date it is the completion rate to date', () => {
    const p = habitPeriodProgress(win({}), ci({ '2027-01-04': 'done' }), '2027-01-06');
    expect(p).toEqual({ done: 1, total: 2, percent: 50 }); // 5 Jan missed, 6 Jan pending
  });
});

describe('metrics', () => {
  const pts = [
    { date: '2027-01-04', value: 100 },
    { date: '2027-01-06', value: 50 },
    { date: '2027-01-05', value: 25 },
  ];
  it('aggregates by kind of metric', () => {
    expect(aggregateMetric('sum', pts)).toBe(175);
    expect(aggregateMetric('latest', pts)).toBe(50);
    expect(aggregateMetric('max', pts)).toBe(100);
    expect(aggregateMetric('min', pts)).toBe(25);
    expect(aggregateMetric('avg', pts)).toBeCloseTo(175 / 3);
    expect(aggregateMetric('none', pts)).toBeNull();
    expect(aggregateMetric('sum', [])).toBeNull();
  });

  it('target progress for increase and decrease goals', () => {
    expect(
      metricTargetProgress({
        current: 25_000,
        target: 500_000,
        direction: 'increase',
        baseline: null,
      }),
    ).toBe(5);
    expect(
      metricTargetProgress({
        current: 600_000,
        target: 500_000,
        direction: 'increase',
        baseline: null,
      }),
    ).toBe(100);
    expect(
      metricTargetProgress({
        current: 600_000,
        target: 500_000,
        direction: 'increase',
        baseline: null,
        allowOverTarget: true,
      }),
    ).toBe(120);
    // Weight 90 → 80: at 85 halfway; baseline from the first value when not set.
    expect(
      metricTargetProgress({
        current: 85,
        target: 80,
        direction: 'decrease',
        baseline: null,
        firstValue: 90,
      }),
    ).toBe(50);
    expect(
      metricTargetProgress({ current: 95, target: 80, direction: 'decrease', baseline: 90 }),
    ).toBe(0);
    expect(
      metricTargetProgress({ current: null, target: 10, direction: 'increase', baseline: null }),
    ).toBeNull();
  });
});

describe('trackerProgress for habit and metric models', () => {
  const base = {
    skipped: 'incomplete' as const,
    tasks: [],
    milestones: [],
    planning: null,
    startDate: '2027-01-04',
    targetDate: '2027-04-04',
    today: '2027-01-06',
  };
  it('habit model averages habit progress; empty until the first check-in', () => {
    expect(
      trackerProgress({
        ...base,
        model: 'habit',
        habits: [{ done: 0, total: 90, percent: 0, checkIns: 0 }],
      }).isEmpty,
    ).toBe(true);
    const p = trackerProgress({
      ...base,
      model: 'habit',
      habits: [
        { done: 9, total: 90, percent: 10, checkIns: 9 },
        { done: 3, total: 10, percent: 30, checkIns: 3 },
      ],
    });
    expect(p).toMatchObject({ percent: 20, completed: 12, eligible: 100, isEmpty: false });
  });
  it('metric model reports the target percentage', () => {
    expect(
      trackerProgress({ ...base, model: 'metric_target', metric: { percent: 5, current: 25_000 } }),
    ).toMatchObject({ percent: 5, isEmpty: false });
    expect(
      trackerProgress({ ...base, model: 'metric_target', metric: { percent: null, current: null } })
        .isEmpty,
    ).toBe(true);
  });
});
