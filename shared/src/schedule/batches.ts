/**
 * When the next AI task batch may be generated (Phase 5b review): only while the tasks planned so far
 * end less than 4 weeks after today (user's timezone), so plans stay close to real progress.
 */
import { addDays, type CalendarDate } from '../dates/calendarDate.js';

export const PLAN_AHEAD_LIMIT_DAYS = 28;

export type NextBatchState =
  | { status: 'available'; opensOn: null }
  /** Already planned 4+ weeks ahead; planning opens on `opensOn`. */
  | { status: 'too_early'; opensOn: CalendarDate }
  /** Every week up to the target date has tasks. */
  | { status: 'complete'; opensOn: null };

export function nextBatchState(
  plannedThrough: CalendarDate,
  targetDate: CalendarDate | null,
  today: CalendarDate,
): NextBatchState {
  if (targetDate && plannedThrough >= targetDate) return { status: 'complete', opensOn: null };
  // Allowed while plannedThrough < today + 28, i.e. from plannedThrough − 27.
  const opensOn = addDays(plannedThrough, -(PLAN_AHEAD_LIMIT_DAYS - 1));
  return today >= opensOn
    ? { status: 'available', opensOn: null }
    : { status: 'too_early', opensOn };
}
