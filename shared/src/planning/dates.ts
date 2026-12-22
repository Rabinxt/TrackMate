/**
 * Maps the model's relative positions onto calendar dates (decision A3).
 * Week w covers [start + 7(w-1), start + 7w - 1]. Session n of week w is the n-th study day in it.
 */
import { addDays, isoWeekday, type CalendarDate } from '../dates/calendarDate.js';

export interface PlanCalendar {
  startDate: CalendarDate;
  /** ISO weekdays 1..7; empty means every day. */
  studyDays: readonly number[];
}

function normaliseStudyDays(studyDays: readonly number[]): number[] {
  const days = [...new Set(studyDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))];
  return days.length ? days.sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6, 7];
}

export function sessionsPerWeek(cal: PlanCalendar): number {
  return normaliseStudyDays(cal.studyDays).length;
}

/** The study dates in plan week `week` (1-based), in order. */
export function studyDatesInWeek(cal: PlanCalendar, week: number): CalendarDate[] {
  if (!Number.isInteger(week) || week < 1) throw new RangeError('week must be a positive integer');
  const days = new Set(normaliseStudyDays(cal.studyDays));
  const first = addDays(cal.startDate, 7 * (week - 1));
  const out: CalendarDate[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(first, i);
    if (days.has(isoWeekday(d))) out.push(d);
  }
  return out;
}

/** Date of session `session` (1-based) in `week`, or null if that session does not exist. */
export function sessionDate(cal: PlanCalendar, week: number, session: number): CalendarDate | null {
  return studyDatesInWeek(cal, week)[session - 1] ?? null;
}

/** Milestones are due on the last day of their end week. */
export function weekEndDate(cal: PlanCalendar, week: number): CalendarDate {
  if (!Number.isInteger(week) || week < 1) throw new RangeError('week must be a positive integer');
  return addDays(cal.startDate, 7 * week - 1);
}

/** First-batch window (D1): 2 weeks for 4+ study days a week, otherwise 4 (bounded by plan length). */
export function firstBatchWeeks(
  cal: PlanCalendar,
  durationWeeks: number | null,
  bounds: { min: number; max: number } = { min: 2, max: 4 },
): number {
  const weeks = sessionsPerWeek(cal) >= 4 ? bounds.min : bounds.max;
  return durationWeeks ? Math.min(weeks, durationWeeks) : weeks;
}
