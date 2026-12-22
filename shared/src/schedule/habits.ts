/**
 * Habit schedules, streaks and completion (ARCHITECTURE §2.3). Pure calendar-date logic.
 *
 * Rules:
 * - A day the habit isn't scheduled never breaks a streak.
 * - Today is pending (not missed) until it is over in the user's timezone; `today` is passed in.
 * - `done` counts; `skipped` (an intentional rest) neither counts nor breaks the streak.
 * - A scheduled past day with no check-in is missed and breaks the streak.
 * - `times_per_week` habits are measured in weeks: a week is met when its done check-ins reach the
 *   target (reduced by skips, and by days the schedule didn't cover); the current week is pending.
 *
 * Schedule changes (Phase 5b review): a habit keeps schedule versions, each with an
 * `effectiveFrom` date. Every day is judged by the version in force on that day, so a change never
 * rewrites the past. An every-N-days version counts its interval from its own `effectiveFrom`; a
 * weekly version's first and last weeks need only the days it covers. Streaks carry across a change
 * between two day-based schedules (or two weekly ones) and restart when the unit changes between
 * days and weeks (the two can't be added up).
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

export interface ScheduleVersion {
  effectiveFrom: CalendarDate;
  schedule: HabitSchedule;
}

export interface HabitWindow {
  /** The schedule in force now (the latest version). */
  schedule: HabitSchedule;
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  /** 1 = Monday, 7 = Sunday (user preference); used by weekly habits. */
  weekStartsOn: 1 | 7;
  /**
   * Schedule versions in date order. Absent or empty: one version from `startDate`. A first version
   * dated after `startDate` is treated as starting at `startDate`.
   */
  history?: readonly ScheduleVersion[];
}

export type DayState =
  'done' | 'skipped' | 'missed' | 'pending' | 'not_scheduled' | 'future' | 'before_start';

export interface HabitStats {
  unit: 'days' | 'weeks';
  currentStreak: number;
  longestStreak: number;
  /** met / (met + missed) periods, skips and pending excluded; null before anything is due. */
  completionRate: number | null;
  done: number;
  skipped: number;
  missed: number;
  today: { scheduled: boolean; status: DayState };
  /** Week-based habits: progress in the current week. */
  thisWeek: { done: number; target: number } | null;
}

type Unit = 'days' | 'weeks';
const unitOf = (s: HabitSchedule): Unit => (s.type === 'times_per_week' ? 'weeks' : 'days');
const maxDate = (a: CalendarDate, b: CalendarDate) => (a > b ? a : b);
const minDate = (a: CalendarDate, b: CalendarDate) => (a < b ? a : b);

interface Segment {
  from: CalendarDate;
  /** Inclusive; null = open-ended. */
  to: CalendarDate | null;
  schedule: HabitSchedule;
}

/** The habit's life split into schedule versions, clipped to [startDate, endDate]. */
export function scheduleSegments(w: HabitWindow): Segment[] {
  const versions = w.history?.length
    ? [...w.history].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))
    : [{ effectiveFrom: w.startDate, schedule: w.schedule }];
  const out: Segment[] = [];
  versions.forEach((v, i) => {
    const from = i === 0 ? w.startDate : maxDate(v.effectiveFrom, w.startDate);
    const next = versions[i + 1];
    let to: CalendarDate | null = next ? addDays(next.effectiveFrom, -1) : null;
    if (w.endDate) to = to ? minDate(to, w.endDate) : w.endDate;
    if (to === null || to >= from) out.push({ from, to, schedule: v.schedule });
  });
  return out;
}

function segmentOn(segments: Segment[], date: CalendarDate): Segment | null {
  for (const s of segments) if (date >= s.from && (s.to === null || date <= s.to)) return s;
  return null;
}

function dueIn(seg: Segment, date: CalendarDate): boolean {
  const s = seg.schedule;
  switch (s.type) {
    case 'daily':
    case 'times_per_week':
      return true;
    case 'weekdays':
      return s.weekdays.includes(isoWeekday(date));
    case 'every_n_days':
      return diffDays(seg.from, date) % Math.max(1, s.intervalDays ?? 1) === 0;
  }
}

/** The schedule in force on `date` (null outside the habit's life). */
export function scheduleOn(w: HabitWindow, date: CalendarDate): HabitSchedule | null {
  return segmentOn(scheduleSegments(w), date)?.schedule ?? null;
}

/** Whether the habit is due on `date` under the schedule in force then (any day for weekly). */
export function isScheduled(w: HabitWindow, date: CalendarDate): boolean {
  const seg = segmentOn(scheduleSegments(w), date);
  return seg !== null && dueIn(seg, date);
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
  const seg = segmentOn(scheduleSegments(w), date);
  if (!seg || !dueIn(seg, date)) return 'not_scheduled';
  if (seg.schedule.type === 'times_per_week') return date === today ? 'pending' : 'not_scheduled';
  return date === today ? 'pending' : 'missed';
}

// ---------------------------------------------------------------- periods

type PeriodStatus = 'met' | 'missed' | 'excused' | 'pending' | 'future';

interface Period {
  unit: Unit;
  start: CalendarDate;
  /** Last day judged in this period (a week may be cut by a schedule change or the habit end). */
  end: CalendarDate;
  required: number;
  done: number;
  skipped: number;
  status: PeriodStatus;
}

/**
 * Every period (a due day, or a week for weekly versions) that starts within [from, to], in order.
 * A week's days are limited to its schedule version and to days on or after `from`.
 */
function periods(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  from: CalendarDate,
  to: CalendarDate,
  today: CalendarDate,
): Period[] {
  const out: Period[] = [];
  for (const seg of scheduleSegments(w)) {
    const segFrom = maxDate(seg.from, from);
    const segTo = seg.to === null ? to : minDate(seg.to, to);
    if (segFrom > segTo) continue;
    if (seg.schedule.type === 'times_per_week') {
      const target = Math.max(1, seg.schedule.timesPerWeek ?? 1);
      for (let ws = weekStart(segFrom, w.weekStartsOn); ws <= segTo; ws = addDays(ws, 7)) {
        const first = maxDate(ws, segFrom);
        const last = seg.to === null ? addDays(ws, 6) : minDate(addDays(ws, 6), seg.to);
        let done = 0;
        let skipped = 0;
        for (let d = first; d <= last; d = addDays(d, 1)) {
          const s = checkIns.get(d);
          if (s === 'done') done += 1;
          else if (s === 'skipped') skipped += 1;
        }
        const available = diffDays(first, last) + 1;
        const required = Math.max(0, Math.min(target, available) - skipped);
        const status: PeriodStatus =
          first > today
            ? 'future'
            : required === 0
              ? 'excused'
              : done >= required
                ? 'met'
                : last >= today
                  ? 'pending'
                  : 'missed';
        out.push({ unit: 'weeks', start: first, end: last, required, done, skipped, status });
      }
    } else {
      for (let d = segFrom; d <= segTo; d = addDays(d, 1)) {
        if (!dueIn(seg, d)) continue;
        const s = checkIns.get(d);
        const status: PeriodStatus =
          d > today
            ? 'future'
            : s === 'done'
              ? 'met'
              : s === 'skipped'
                ? 'excused'
                : d === today
                  ? 'pending'
                  : 'missed';
        out.push({
          unit: 'days',
          start: d,
          end: d,
          required: s === 'skipped' ? 0 : 1,
          done: s === 'done' ? 1 : 0,
          skipped: s === 'skipped' ? 1 : 0,
          status,
        });
      }
    }
  }
  return out;
}

export function habitStats(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
): HabitStats {
  const last = w.endDate ? minDate(today, w.endDate) : today;
  const segments = scheduleSegments(w);
  const current = segmentOn(segments, last) ?? segments.at(-1) ?? null;
  const unit: Unit = current ? unitOf(current.schedule) : unitOf(w.schedule);
  const todayState: HabitStats['today'] = {
    scheduled: isScheduled(w, today),
    status: dayState(w, checkIns, today, today),
  };
  const empty: HabitStats = {
    unit,
    currentStreak: 0,
    longestStreak: 0,
    completionRate: null,
    done: 0,
    skipped: 0,
    missed: 0,
    today: todayState,
    thisWeek: null,
  };
  if (last < w.startDate) return empty;

  let streak = 0;
  let streakUnit: Unit | null = null;
  const longest: Record<Unit, number> = { days: 0, weeks: 0 };
  let met = 0;
  let missed = 0;
  let done = 0;
  let skipped = 0;
  let thisWeek: HabitStats['thisWeek'] = null;
  for (const p of periods(w, checkIns, w.startDate, last, today)) {
    done += p.done;
    skipped += p.skipped;
    if (p.unit === 'weeks' && p.start <= today && today <= p.end) {
      thisWeek = { done: p.done, target: p.required };
    }
    if (p.unit !== streakUnit) {
      streak = 0; // days and weeks don't add up: the streak restarts in the new unit
      streakUnit = p.unit;
    }
    if (p.status === 'met') {
      met += 1;
      streak += 1;
      longest[p.unit] = Math.max(longest[p.unit], streak);
    } else if (p.status === 'missed') {
      missed += 1;
      streak = 0;
    }
  }
  if (streakUnit !== unit) streak = 0;
  return {
    unit,
    currentStreak: streak,
    longestStreak: longest[unit],
    completionRate: met + missed ? met / (met + missed) : null,
    // Day-based: done = met days (check-ins on unscheduled days don't count); weekly: all done days.
    done,
    skipped,
    missed,
    today: todayState,
    thisWeek,
  };
}

/**
 * Progress of a habit over its whole period (e.g. a 90-day challenge): done / required, with skips
 * excused, each day judged by the schedule in force then. Without an end date: the 30-day rolling
 * completion rate.
 */
export function habitPeriodProgress(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
): { done: number; total: number; percent: number } {
  if (!w.endDate) return rollingCompletion(w, checkIns, today, ROLLING_WINDOW_DAYS);
  let total = 0;
  let done = 0;
  for (const p of periods(w, checkIns, w.startDate, w.endDate, today)) {
    total += p.required;
    done += Math.min(p.done, p.required);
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
 * Completion over the last `days` calendar days (today pending, never missed): met / (met + missed)
 * periods, skips excused. Schedules keep their real anchors, so every-N-days habits don't shift as
 * the window moves; weekly periods need only the days they have inside the window.
 */
export function rollingCompletion(
  w: HabitWindow,
  checkIns: ReadonlyMap<CalendarDate, CheckInStatus>,
  today: CalendarDate,
  days: number,
): { done: number; total: number; percent: number } {
  const from = maxDate(addDays(today, -(days - 1)), w.startDate);
  const to = w.endDate ? minDate(today, w.endDate) : today;
  if (from > to) return { done: 0, total: 0, percent: 0 };
  let done = 0;
  let total = 0;
  for (const p of periods(w, checkIns, from, to, today)) {
    if (p.status === 'met') {
      done += 1;
      total += 1;
    } else if (p.status === 'missed') total += 1;
  }
  return { done, total, percent: total ? Math.round((done / total) * 1000) / 10 : 0 };
}
