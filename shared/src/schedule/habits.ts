/**
 * Habit schedules, streaks and completion (ARCHITECTURE §2.3). Pure calendar-date logic.
 *
 * Rules:
 * - A day the habit isn't scheduled never breaks a streak.
 * - Today is pending (not missed) until it is over in the user's timezone; `today` is passed in.
 * - `done` counts; `skipped` (an intentional rest) neither counts nor breaks the streak.
 * - A scheduled past day with no check-in is missed and breaks the streak.
 * - `times_per_week` habits are measured in weeks: a week is met when its done check-ins reach the
 *   target (reduced by skips, and by days the habit didn't exist yet); the current week is pending.
 */
import { addDays, diffDays, isoWeekday, type CalendarDate } from '../dates/calendarDate.js';
import type { ScheduleType } from '../constants/enums.js';

export type CheckInStatus = 'done' | 'skipped';

export interface HabitSchedule {
  type: ScheduleType;
  weekdays: number[];
  timesPerWeek: number | null;
  intervalDays: number | null;
}

export interface HabitWindow {
  schedule: HabitSchedule;
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  /** 1 = Monday, 7 = Sunday (user preference); used by weekly habits. */
  weekStartsOn: 1 | 7;
}

export type DayState =
  'done' | 'skipped' | 'missed' | 'pending' | 'not_scheduled' | 'future' | 'before_start';

export interface HabitStats {
  unit: 'days' | 'weeks';
  currentStreak: number;
  longestStreak: number;
  /** done / (done + missed), skips and pending excluded; null before anything is due. */
  completionRate: number | null;
  done: number;
  skipped: number;
  missed: number;
  today: { scheduled: boolean; status: DayState };
  /** Week-based habits: progress in the current week. */
  thisWeek: { done: number; target: number } | null;
}

const min = (a: CalendarDate, b: CalendarDate) => (a < b ? a : b);

/** Whether the habit is due on `date` (any day counts for times_per_week). */
export function isScheduled(
  w: Pick<HabitWindow, 'schedule' | 'startDate' | 'endDate'>,
  date: CalendarDate,
): boolean {
  if (date < w.startDate || (w.endDate && date > w.endDate)) return false;
  const s = w.schedule;
  switch (s.type) {
    case 'daily':
    case 'times_per_week':
      return true;
    case 'weekdays':
      return s.weekdays.includes(isoWeekday(date));
    case 'every_n_days':
      return diffDays(w.startDate, date) % Math.max(1, s.intervalDays ?? 1) === 0;
  }
}

/** First day of the week containing `date`. */
export function weekStart(date: CalendarDate, weekStartsOn: 1 | 7): CalendarDate {
  return addDays(date, -((isoWeekday(date) - weekStartsOn + 7) % 7));
}

/** State of one calendar day for the UI grid. */
export function dayState(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  date: CalendarDate,
  today: CalendarDate,
): DayState {
  if (date > today) return 'future';
  if (date < w.startDate) return 'before_start';
  const status = checkIns.get(date);
  if (status) return status;
  if (!isScheduled(w, date)) return 'not_scheduled';
  if (w.schedule.type === 'times_per_week') return date === today ? 'pending' : 'not_scheduled';
  return date === today ? 'pending' : 'missed';
}

export function habitStats(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
): HabitStats {
  const last = w.endDate ? min(today, w.endDate) : today;
  const todayScheduled = isScheduled(w, today);
  const todayState: HabitStats['today'] = {
    scheduled: todayScheduled,
    status: dayState(w, checkIns, today, today),
  };
  if (last < w.startDate) {
    return {
      unit: w.schedule.type === 'times_per_week' ? 'weeks' : 'days',
      currentStreak: 0,
      longestStreak: 0,
      completionRate: null,
      done: 0,
      skipped: 0,
      missed: 0,
      today: todayState,
      thisWeek: null,
    };
  }
  return w.schedule.type === 'times_per_week'
    ? weeklyStats(w, checkIns, today, last, todayState)
    : dailyStats(w, checkIns, today, last, todayState);
}

function dailyStats(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
  last: CalendarDate,
  todayState: HabitStats['today'],
): HabitStats {
  let streak = 0;
  let longest = 0;
  let done = 0;
  let skipped = 0;
  let missed = 0;
  for (let d = w.startDate; d <= last; d = addDays(d, 1)) {
    if (!isScheduled(w, d)) continue;
    const status = checkIns.get(d);
    if (status === 'done') {
      done += 1;
      streak += 1;
      longest = Math.max(longest, streak);
    } else if (status === 'skipped') {
      skipped += 1;
    } else if (d !== today) {
      missed += 1;
      streak = 0;
    }
  }
  return {
    unit: 'days',
    currentStreak: streak,
    longestStreak: longest,
    completionRate: done + missed ? done / (done + missed) : null,
    done,
    skipped,
    missed,
    today: todayState,
    thisWeek: null,
  };
}

function weeklyStats(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
  last: CalendarDate,
  todayState: HabitStats['today'],
): HabitStats {
  const target = Math.max(1, w.schedule.timesPerWeek ?? 1);
  let streak = 0;
  let longest = 0;
  let met = 0;
  let missedWeeks = 0;
  let doneTotal = 0;
  let skippedTotal = 0;
  let thisWeek: HabitStats['thisWeek'] = null;
  for (let ws = weekStart(w.startDate, w.weekStartsOn); ws <= last; ws = addDays(ws, 7)) {
    let done = 0;
    let skipped = 0;
    let available = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      if (d < w.startDate || (w.endDate && d > w.endDate)) continue;
      available += 1;
      const s = checkIns.get(d);
      if (s === 'done') done += 1;
      else if (s === 'skipped') skipped += 1;
    }
    doneTotal += done;
    skippedTotal += skipped;
    const required = Math.max(0, Math.min(target, available) - skipped);
    const isCurrent = today >= ws && today <= addDays(ws, 6);
    if (isCurrent) thisWeek = { done, target: required };
    if (required === 0) continue; // fully excused week: neutral
    if (done >= required) {
      met += 1;
      streak += 1;
      longest = Math.max(longest, streak);
    } else if (!isCurrent) {
      missedWeeks += 1;
      streak = 0;
    }
  }
  return {
    unit: 'weeks',
    currentStreak: streak,
    longestStreak: longest,
    completionRate: met + missedWeeks ? met / (met + missedWeeks) : null,
    done: doneTotal,
    skipped: skippedTotal,
    missed: missedWeeks,
    today: todayState,
    thisWeek,
  };
}

/**
 * Progress of a habit over its whole period (e.g. a 90-day challenge): done / scheduled, with skips
 * excused. Without an end date this is the completion rate to date.
 */
export function habitPeriodProgress(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
): { done: number; total: number; percent: number } {
  if (!w.endDate) return rollingCompletion(w, checkIns, today, ROLLING_WINDOW_DAYS);
  let total = 0;
  let done = 0;
  if (w.schedule.type === 'times_per_week') {
    const target = Math.max(1, w.schedule.timesPerWeek ?? 1);
    for (let ws = weekStart(w.startDate, w.weekStartsOn); ws <= w.endDate; ws = addDays(ws, 7)) {
      let available = 0;
      let d = 0;
      let skipped = 0;
      for (let i = 0; i < 7; i++) {
        const date = addDays(ws, i);
        if (date < w.startDate || date > w.endDate) continue;
        available += 1;
        const s = checkIns.get(date);
        if (s === 'done') d += 1;
        else if (s === 'skipped') skipped += 1;
      }
      const required = Math.max(0, Math.min(target, available) - skipped);
      total += required;
      done += Math.min(d, required);
    }
  } else {
    for (let date = w.startDate; date <= w.endDate; date = addDays(date, 1)) {
      if (!isScheduled(w, date)) continue;
      const s = checkIns.get(date);
      if (s === 'skipped') continue;
      total += 1;
      if (s === 'done') done += 1;
    }
  }
  return {
    done,
    total,
    percent: total ? Math.min(100, Math.round((done / total) * 1000) / 10) : 0,
  };
}

/** Open-ended habits are measured over a rolling window (review decision, Phase 5b). */
export const ROLLING_WINDOW_DAYS = 30;

/**
 * Completion over the last `days` calendar days (today included as pending, never missed):
 * done / (done + missed), skips excused. The schedule keeps its real anchor (the habit's start), so
 * every-N-days habits don't shift when the window moves. Weekly habits count the weeks that overlap
 * the window, each needing only the days it has inside the window.
 */
export function rollingCompletion(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
  days: number,
): { done: number; total: number; percent: number } {
  const from =
    addDays(today, -(days - 1)) > w.startDate ? addDays(today, -(days - 1)) : w.startDate;
  if (from > today) return { done: 0, total: 0, percent: 0 };
  let done = 0;
  let total = 0;
  if (w.schedule.type === 'times_per_week') {
    const weeks = weeksInWindow(w, checkIns, from, today);
    done = weeks.met;
    total = weeks.met + weeks.missed;
  } else {
    for (let d = from; d <= today; d = addDays(d, 1)) {
      if (!isScheduled(w, d)) continue;
      const status = checkIns.get(d);
      if (status === 'skipped') continue;
      if (status === 'done') {
        done += 1;
        total += 1;
      } else if (d !== today) {
        total += 1; // missed; today stays pending
      }
    }
  }
  return { done, total, percent: total ? Math.round((done / total) * 1000) / 10 : 0 };
}

/** Weeks overlapping [from, today]: met, or missed (the current week is pending unless already met). */
function weeksInWindow(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  from: CalendarDate,
  today: CalendarDate,
): { met: number; missed: number } {
  const target = Math.max(1, w.schedule.timesPerWeek ?? 1);
  let met = 0;
  let missed = 0;
  for (let ws = weekStart(from, w.weekStartsOn); ws <= today; ws = addDays(ws, 7)) {
    let available = 0;
    let done = 0;
    let skipped = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      if (d < from || d > today) continue;
      available += 1;
      const s = checkIns.get(d);
      if (s === 'done') done += 1;
      else if (s === 'skipped') skipped += 1;
    }
    const required = Math.max(0, Math.min(target, available) - skipped);
    if (required === 0) continue; // fully excused
    const isCurrent = today <= addDays(ws, 6);
    if (done >= required) met += 1;
    else if (!isCurrent) missed += 1;
  }
  return { met, missed };
}
