import { describe, expect, it } from 'vitest';
import { carryForward, countByDate, cumulative, dateRange, groupByWeek } from '../src/index.js';

describe('analytics series', () => {
  it('carries the last snapshot forward but never invents history before the first', () => {
    const snaps = [
      { date: '2027-01-02', value: 10 },
      { date: '2027-01-05', value: 25 },
    ];
    expect(carryForward(snaps, '2027-01-01', '2027-01-06').map((p) => p.value)).toEqual([
      null,
      10,
      10,
      10,
      25,
      25,
    ]);
    // A window that starts after a snapshot begins from its value.
    expect(carryForward(snaps, '2027-01-03', '2027-01-04').map((p) => p.value)).toEqual([10, 10]);
    expect(carryForward([], '2027-01-01', '2027-01-02').map((p) => p.value)).toEqual([null, null]);
  });

  it('groups days into the user’s weeks and sums each field', () => {
    const days = dateRange('2027-01-02', '2027-01-11').map((date, i) => ({
      date,
      tasks: i,
      checkIns: 1,
    }));
    // Sat 2 Jan … Mon 11 Jan. Monday weeks: 28 Dec (2 days), 4 Jan (7), 11 Jan (1).
    expect(groupByWeek(days, ['tasks', 'checkIns'], 1)).toEqual([
      { weekStart: '2026-12-28', tasks: 0 + 1, checkIns: 2 },
      { weekStart: '2027-01-04', tasks: 2 + 3 + 4 + 5 + 6 + 7 + 8, checkIns: 7 },
      { weekStart: '2027-01-11', tasks: 9, checkIns: 1 },
    ]);
    // Sunday weeks: 27 Dec (1 day: Sat), 3 Jan (7), 10 Jan (2).
    expect(groupByWeek(days, ['checkIns'], 7).map((w) => [w.weekStart, w.checkIns])).toEqual([
      ['2026-12-27', 1],
      ['2027-01-03', 7],
      ['2027-01-10', 2],
    ]);
  });

  it('running totals and date counts', () => {
    expect(
      cumulative(
        [
          { date: '2027-01-03', value: 5 },
          { date: '2027-01-01', value: 2 },
        ],
        10,
      ),
    ).toEqual([
      { date: '2027-01-01', value: 12 },
      { date: '2027-01-03', value: 17 },
    ]);
    expect([...countByDate(['2027-01-01', null, '2027-01-01', '2027-01-02'])]).toEqual([
      ['2027-01-01', 2],
      ['2027-01-02', 1],
    ]);
  });
});
