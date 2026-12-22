import { describe, expect, it } from 'vitest';
import {
  aggregateMetric,
  dayState,
  habitPeriodProgress,
  habitStats,
  isScheduled,
  metricTargetProgress,
  nextBatchState,
  rollingCompletion,
  ROLLING_WINDOW_DAYS,
  scheduleOn,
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

describe('30-day rolling completion for habits without an end date', () => {
  const start = '2027-01-04';
  // Build check-ins: done on every day of a date range.
  const doneRange = (from: string, n: number, map = new Map<string, CheckInStatus>()) => {
    let d = from;
    for (let i = 0; i < n; i++) {
      map.set(d, 'done');
      d = addDaysLocal(d, 1);
    }
    return map;
  };
  const addDaysLocal = (d: string, n: number) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };

  it('only the last 30 days count: old misses drop out of the window', () => {
    // Started 4 Jan; days 4 Jan–2 Feb all missed; 3 Feb–4 Mar (30 days) all done; today 5 Mar pending.
    const w = win({}, { startDate: start });
    const map = doneRange('2027-02-03', 30);
    const p = rollingCompletion(w, map, '2027-03-05', ROLLING_WINDOW_DAYS);
    expect(p).toEqual({ done: 29, total: 29, percent: 100 }); // window 4 Feb–5 Mar; today pending
    expect(habitPeriodProgress(w, map, '2027-03-05').percent).toBe(100);
    // The all-time completion rate would be far lower.
    expect(habitStats(w, map, '2027-03-05').completionRate).toBeCloseTo(30 / 60);
  });

  it('half done in the window → 50%; skips are excused; today is pending', () => {
    const w = win({}, { startDate: start });
    const map = new Map<string, CheckInStatus>();
    // Window for today = 3 Feb is 5 Jan–3 Feb (30 days). Do every other day 5 Jan–1 Feb (14 done, 14 missed).
    for (let i = 0; i < 28; i++) if (i % 2 === 0) map.set(addDaysLocal('2027-01-05', i), 'done');
    map.set('2027-02-02', 'skipped');
    expect(rollingCompletion(w, map, '2027-02-03', 30)).toEqual({
      done: 14,
      total: 28,
      percent: 50,
    });
  });

  it('young habits use only the days since they started', () => {
    const w = win({}, { startDate: start });
    expect(rollingCompletion(w, ci({ '2027-01-04': 'done' }), '2027-01-05', 30)).toEqual({
      done: 1,
      total: 1,
      percent: 100,
    });
    expect(rollingCompletion(w, new Map(), '2027-01-01', 30)).toEqual({
      done: 0,
      total: 0,
      percent: 0,
    });
  });

  it('every-N-days habits keep their anchor as the window moves', () => {
    const every3 = win({ type: 'every_n_days', intervalDays: 3 }, { startDate: start });
    // Due every 3 days from 4 Jan. Today 4 Mar → window 3 Feb–4 Mar: due 3 Feb, 6 Feb, … 2 Mar.
    const due: string[] = [];
    for (let d = '2027-02-03'; d <= '2027-03-04'; d = addDaysLocal(d, 1))
      if (isScheduled(every3, d)) due.push(d);
    expect(due[0]).toBe('2027-02-03'); // 30 days after the anchor, not "window start + 3"
    expect(due.at(-1)).toBe('2027-03-02');
    expect(due).toHaveLength(10);
    const map = new Map<string, CheckInStatus>(due.slice(0, 5).map((d) => [d, 'done']));
    expect(rollingCompletion(every3, map, '2027-03-04', 30)).toEqual({
      done: 5,
      total: 10,
      percent: 50,
    });
  });

  it('weekly habits count met and missed weeks inside the window', () => {
    const w3 = win({ type: 'times_per_week', timesPerWeek: 2 }, { startDate: start });
    // Today Wed 3 Feb; window 5 Jan–3 Feb. Weeks (Mon start): 4 Jan (only Tue–Sun inside), 11, 18, 25 Jan, 1 Feb (current).
    const map = ci({
      '2027-01-05': 'done',
      '2027-01-06': 'done', // week of 4 Jan: met
      '2027-01-12': 'done', // week of 11 Jan: 1 of 2 → missed
      '2027-01-19': 'done',
      '2027-01-20': 'done', // met
      // week of 25 Jan: nothing → missed
      '2027-02-01': 'done', // current week: 1 of 2 → pending
    });
    expect(rollingCompletion(w3, map, '2027-02-03', 30)).toEqual({
      done: 2,
      total: 4,
      percent: 50,
    });
  });
});

describe('schedule changes take effect from their date (schedule versions)', () => {
  const daily = { type: 'daily' as const, weekdays: [], timesPerWeek: null, intervalDays: null };
  const mwf = {
    type: 'weekdays' as const,
    weekdays: [1, 3, 5],
    timesPerWeek: null,
    intervalDays: null,
  };
  const changed = (
    to: HabitWindow['schedule'],
    effectiveFrom: string,
    extra: Partial<HabitWindow> = {},
  ): HabitWindow => ({
    ...win({}),
    schedule: to,
    history: [
      { effectiveFrom: '2027-01-04', schedule: daily },
      { effectiveFrom, schedule: to },
    ],
    ...extra,
  });
  const range = (from: string, to: string) => {
    const out: string[] = [];
    for (
      let d = new Date(`${from}T00:00:00Z`);
      d.toISOString().slice(0, 10) <= to;
      d.setUTCDate(d.getUTCDate() + 1)
    )
      out.push(d.toISOString().slice(0, 10));
    return out;
  };

  it('past days are judged by the old schedule; the streak carries across a same-unit change', () => {
    // Daily 4–10 Jan (Sat 9 missed), then Mon/Wed/Fri from Mon 11 Jan.
    const w = changed(mwf, '2027-01-11');
    const map = ci({
      '2027-01-04': 'done',
      '2027-01-05': 'done',
      '2027-01-06': 'done',
      '2027-01-07': 'done',
      '2027-01-08': 'done',
      '2027-01-10': 'done',
      '2027-01-11': 'done',
      '2027-01-13': 'done',
      '2027-01-15': 'done',
    });
    expect(isScheduled(w, '2027-01-05')).toBe(true); // a Tuesday under the old daily schedule
    expect(isScheduled(w, '2027-01-12')).toBe(false); // a Tuesday under the new one
    expect(scheduleOn(w, '2027-01-09')).toEqual(daily);
    expect(dayState(w, map, '2027-01-09', '2027-01-16')).toBe('missed'); // not re-judged as unscheduled
    expect(dayState(w, map, '2027-01-12', '2027-01-16')).toBe('not_scheduled');
    expect(habitStats(w, map, '2027-01-16')).toMatchObject({
      unit: 'days',
      currentStreak: 4, // 10, 11, 13, 15 (Tue/Thu no longer due)
      longestStreak: 5, // 4–8 Jan
      missed: 1,
      completionRate: 9 / 10,
    });
    // Re-judging the past by the new schedule (the old behaviour) would have hidden the miss.
    expect(habitStats({ ...w, history: [] }, map, '2027-01-16').missed).toBe(0);
  });

  it('an every-N-days version counts from its own effective date', () => {
    const every3 = {
      type: 'every_n_days' as const,
      weekdays: [],
      timesPerWeek: null,
      intervalDays: 3,
    };
    const w = changed(every3, '2027-01-12');
    expect(
      ['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'].map((d) => isScheduled(w, d)),
    ).toEqual([true, false, false, true]);
    expect(isScheduled({ ...w, history: [] }, '2027-01-13')).toBe(true); // old anchor (4 Jan) would differ
  });

  it('daily → times per week mid-week: each part judged by its own rule; streak restarts in weeks', () => {
    const twice = {
      type: 'times_per_week' as const,
      weekdays: [],
      timesPerWeek: 2,
      intervalDays: null,
    };
    const w = changed(twice, '2027-01-07'); // Thursday
    const map = ci({
      '2027-01-04': 'done',
      '2027-01-05': 'done',
      '2027-01-06': 'done', // daily part: 3-day run
      '2027-01-08': 'done', // weekly part of week 1 (Thu–Sun, needs 2): missed
      '2027-01-12': 'done',
      '2027-01-14': 'done', // week 2: met
      '2027-01-19': 'done', // week 3 (current): 1 of 2, pending
    });
    expect(habitStats(w, map, '2027-01-20')).toMatchObject({
      unit: 'weeks',
      currentStreak: 1,
      longestStreak: 1,
      missed: 1,
      done: 7,
      thisWeek: { done: 1, target: 2 },
      completionRate: 4 / 5, // 3 days met + 1 week met, 1 week missed
    });
    // Days before the change still count as days for the grid.
    expect(dayState(w, map, '2027-01-05', '2027-01-20')).toBe('done');
    expect(dayState(w, new Map(), '2027-01-05', '2027-01-20')).toBe('missed');
    expect(dayState(w, new Map(), '2027-01-09', '2027-01-20')).toBe('not_scheduled');
  });

  it('period progress adds each version requirements', () => {
    // 4–17 Jan: daily for 7 days, then Mon/Wed/Fri (11, 13, 15) → 10 required.
    const w = changed(mwf, '2027-01-11', { endDate: '2027-01-17' });
    const map = new Map<string, CheckInStatus>(
      range('2027-01-04', '2027-01-12').map((d) => [d, 'done']),
    );
    // 12 Jan (Tue) is no longer due, so its check-in doesn't count.
    expect(habitPeriodProgress(w, map, '2027-01-12')).toEqual({ done: 8, total: 10, percent: 80 });
    expect(habitPeriodProgress({ ...w, history: [] }, map, '2027-01-12').total).toBe(6); // whole period MWF
  });

  it('rolling 30-day completion judges each day by the schedule in force then', () => {
    // Checked in only on Mon/Wed/Fri throughout; daily until 17 Jan, Mon/Wed/Fri from 18 Jan.
    const w = changed(mwf, '2027-01-18');
    const map = new Map<string, CheckInStatus>(
      range('2027-01-04', '2027-02-03')
        .filter((d) => [1, 3, 5].includes(((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1))
        .map((d) => [d, 'done']),
    );
    // Window 5 Jan–3 Feb: daily part 5–17 Jan has 13 due days (5 done, 8 missed); the MWF part has 8, all done.
    expect(rollingCompletion(w, map, '2027-02-03', 30)).toEqual({
      done: 13,
      total: 21,
      percent: 61.9,
    });
  });

  it('a first version dated after the start covers the start; a change before the start replaces it', () => {
    const w: HabitWindow = {
      ...win({}),
      schedule: mwf,
      history: [{ effectiveFrom: '2027-01-10', schedule: mwf }],
    };
    expect(isScheduled(w, '2027-01-05')).toBe(false); // MWF from the habit's start
    expect(isScheduled(w, '2027-01-06')).toBe(true);
  });
});

describe('next task batch is offered only while less than 4 weeks are planned ahead', () => {
  it('available, too early (with the opening date) and complete', () => {
    // Today 4 Jan: planned through 31 Jan (27 days ahead) is fine; 1 Feb (28 days) is too early.
    expect(nextBatchState('2027-01-31', '2027-06-30', '2027-01-04')).toEqual({
      status: 'available',
      opensOn: null,
    });
    expect(nextBatchState('2027-02-01', '2027-06-30', '2027-01-04')).toEqual({
      status: 'too_early',
      opensOn: '2027-01-05',
    });
    expect(nextBatchState('2027-02-01', '2027-06-30', '2027-01-05').status).toBe('available');
    expect(nextBatchState('2027-06-30', '2027-06-30', '2027-01-04')).toEqual({
      status: 'complete',
      opensOn: null,
    });
    expect(nextBatchState('2027-03-01', null, '2027-01-04').status).toBe('too_early');
  });
});
