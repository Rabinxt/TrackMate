import { describe, expect, it } from 'vitest';
import {
  firstBatchWeeks,
  sessionDate,
  sessionsPerWeek,
  studyDatesInWeek,
  weekEndDate,
} from '../src/index.js';

// 2027-01-04 is a Monday.
const daily = { startDate: '2027-01-04', studyDays: [1, 2, 3, 4, 5, 6, 7] };
const mwf = { startDate: '2027-01-04', studyDays: [5, 1, 3] }; // unsorted on purpose
const midweekStart = { startDate: '2027-01-06', studyDays: [1, 3, 5] }; // starts on a Wednesday

describe('plan calendar mapping', () => {
  it('maps daily sessions to consecutive days', () => {
    expect(studyDatesInWeek(daily, 1)).toHaveLength(7);
    expect(sessionDate(daily, 1, 1)).toBe('2027-01-04');
    expect(sessionDate(daily, 1, 7)).toBe('2027-01-10');
    expect(sessionDate(daily, 2, 1)).toBe('2027-01-11');
  });

  it('maps sessions to the n-th study day of the week', () => {
    expect(sessionsPerWeek(mwf)).toBe(3);
    expect(studyDatesInWeek(mwf, 1)).toEqual(['2027-01-04', '2027-01-06', '2027-01-08']);
    expect(sessionDate(mwf, 2, 3)).toBe('2027-01-15');
    expect(sessionDate(mwf, 1, 4)).toBeNull();
  });

  it('treats a week as 7 days from the plan start, even mid-week', () => {
    // Week 1 = Wed 6th .. Tue 12th → Wed, Fri, Mon
    expect(studyDatesInWeek(midweekStart, 1)).toEqual(['2027-01-06', '2027-01-08', '2027-01-11']);
  });

  it('defaults empty or invalid study days to every day', () => {
    expect(sessionsPerWeek({ startDate: '2027-01-04', studyDays: [] })).toBe(7);
    expect(sessionsPerWeek({ startDate: '2027-01-04', studyDays: [0, 8, 2.5] })).toBe(7);
  });

  it('puts milestones on the last day of their end week', () => {
    expect(weekEndDate(daily, 1)).toBe('2027-01-10');
    expect(weekEndDate(daily, 26)).toBe('2027-07-04');
    expect(() => weekEndDate(daily, 0)).toThrow(RangeError);
  });

  it('chooses the first-batch window (D1)', () => {
    expect(firstBatchWeeks(daily, 26)).toBe(2);
    expect(firstBatchWeeks(mwf, 26)).toBe(4);
    expect(firstBatchWeeks(mwf, 3)).toBe(3); // never beyond the plan
    expect(firstBatchWeeks(daily, null)).toBe(2);
  });
});
