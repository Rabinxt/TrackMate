/** Metric aggregation and target progress (ARCHITECTURE §2.2, `metric_target`). Pure. */
import type { Aggregation } from '../constants/enums.js';
import type { CalendarDate } from '../dates/calendarDate.js';

export interface MetricPoint {
  date: CalendarDate;
  value: number;
}

/** Current value of a metric from its recorded points (oldest first is not required). */
export function aggregateMetric(aggregation: Aggregation, points: MetricPoint[]): number | null {
  if (points.length === 0 || aggregation === 'none') return null;
  const values = points.map((p) => p.value);
  switch (aggregation) {
    case 'sum':
      return values.reduce((s, v) => s + v, 0);
    case 'max':
      return Math.max(...values);
    case 'min':
      return Math.min(...values);
    case 'avg':
      return values.reduce((s, v) => s + v, 0) / values.length;
    case 'latest': {
      // Latest date wins; for the same date, the last recorded point wins.
      let best = points[0]!;
      for (const p of points) if (p.date >= best.date) best = p;
      return best.value;
    }
  }
}

export interface TargetInput {
  current: number | null;
  target: number;
  direction: 'increase' | 'decrease';
  /** Starting value; for "decrease" goals without one, the first recorded value is used. */
  baseline: number | null;
  firstValue?: number | null;
  allowOverTarget?: boolean;
}

/** Percent of the way from baseline to target; null when it can't be computed yet. */
export function metricTargetProgress(t: TargetInput): number | null {
  if (t.current === null) return null;
  const base = t.baseline ?? (t.direction === 'increase' ? 0 : (t.firstValue ?? null));
  if (base === null) return null;
  const span = t.direction === 'increase' ? t.target - base : base - t.target;
  if (span <= 0)
    return t.direction === 'increase'
      ? t.current >= t.target
        ? 100
        : 0
      : t.current <= t.target
        ? 100
        : 0;
  const moved = t.direction === 'increase' ? t.current - base : base - t.current;
  const pct = Math.max(0, (moved / span) * 100);
  return Math.round((t.allowOverTarget ? pct : Math.min(100, pct)) * 10) / 10;
}
