/**
 * Pure helpers that turn stored facts into chart series (Phase 8). The app computes every number;
 * clients only draw. Calendar dates are `YYYY-MM-DD` strings (D3).
 */
import { addDays, type CalendarDate } from '../dates/calendarDate.js';
import { weekStart } from '../schedule/habits.js';

/** Every date from `from` to `to`, inclusive. */
export function dateRange(from: CalendarDate, to: CalendarDate): CalendarDate[] {
  const out: CalendarDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Daily values from sparse snapshots: a day without a snapshot keeps the last known value
 * (progress only changes when something is written). Days before the first snapshot are null:
 * no history is invented.
 */
export function carryForward<T>(
  snapshots: readonly { date: CalendarDate; value: T }[],
  from: CalendarDate,
  to: CalendarDate,
): { date: CalendarDate; value: T | null }[] {
  const sorted = [...snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
  let i = 0;
  let last: T | null = null;
  while (i < sorted.length && sorted[i]!.date < from) last = sorted[i++]!.value;
  return dateRange(from, to).map((date) => {
    while (i < sorted.length && sorted[i]!.date <= date) last = sorted[i++]!.value;
    return { date, value: last };
  });
}

/** Sums numeric fields of daily rows into weeks (the user's week start). */
export function groupByWeek<K extends string>(
  days: readonly ({ date: CalendarDate } & Record<K, number>)[],
  keys: readonly K[],
  weekStartsOn: 1 | 7,
): ({ weekStart: CalendarDate } & Record<K, number>)[] {
  const weeks = new Map<CalendarDate, Record<K, number>>();
  for (const d of days) {
    const ws = weekStart(d.date, weekStartsOn);
    const acc = weeks.get(ws) ?? (Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>);
    for (const k of keys) acc[k] += d[k];
    weeks.set(ws, acc);
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([ws, v]) => ({ weekStart: ws, ...v }));
}

/** Running total by date (for metrics whose aggregation is `sum`), starting from `base`. */
export function cumulative(
  points: readonly { date: CalendarDate; value: number }[],
  base = 0,
): { date: CalendarDate; value: number }[] {
  let total = base;
  return [...points]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((p) => ({ date: p.date, value: (total += p.value) }));
}

/** Counts occurrences per date into a map. */
export function countByDate(
  dates: readonly (CalendarDate | null | undefined)[],
): Map<CalendarDate, number> {
  const m = new Map<CalendarDate, number>();
  for (const d of dates) if (d) m.set(d, (m.get(d) ?? 0) + 1);
  return m;
}
