/**
 * Small, dependency-free SVG charts for analytics (Phase 8), following the dataviz method: one
 * y-axis, thin marks (2px lines, <=24px columns with 4px rounded tops and 2px surface gaps),
 * recessive hairline grid, a legend for 2+ series, a hover/keyboard tooltip (crosshair on lines,
 * per-column on bars), a table view for every chart, and honest empty states. Series colours are
 * the validated `--chart-1..3` tokens in fixed order; text always uses text tokens.
 */
import { Table2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CountUp } from '@/components/ui/motion';
import { Card, EmptyState } from '@/components/ui/primitives';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';

export type SeriesColor = 1 | 2 | 3;
const STROKE: Record<SeriesColor, string> = {
  1: 'var(--chart-1)',
  2: 'var(--chart-2)',
  3: 'var(--chart-3)',
};

export const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
export const formatMinutes = (m: number) => {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
};

/** Rounds an axis maximum up to a clean number. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(
      ([e]) => e && setWidth(Math.max(240, Math.round(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

export interface LegendItem {
  label: string;
  color: SeriesColor | 'reference';
  shape: 'line' | 'rect';
}

/** Title, legend, table toggle and empty state around a chart. */
export function ChartCard({
  title,
  description,
  legend = [],
  empty,
  table,
  children,
}: {
  title: string;
  description?: ReactNode;
  legend?: LegendItem[];
  /** When set, the chart is replaced by this honest empty state. */
  empty?: { title: string; body: ReactNode } | null;
  table: ReactNode;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const headingId = useId();
  return (
    <Card className="min-w-0 space-y-3 p-4" role="region" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="font-medium">
            {title}
          </h3>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {!empty && (
          <button
            type="button"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Table2 className="size-3.5" aria-hidden /> {asTable ? 'Show chart' : 'Show table'}
          </button>
        )}
      </div>
      {empty ? (
        <EmptyState title={empty.title}>{empty.body}</EmptyState>
      ) : (
        <>
          {legend.length > 1 && (
            <ul
              className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
              aria-label="Legend"
            >
              {legend.map((l) => (
                <li key={l.label} className="flex items-center gap-1.5">
                  {l.shape === 'line' ? (
                    <span
                      aria-hidden
                      className="inline-block h-0.5 w-4 rounded-full"
                      style={{
                        background:
                          l.color === 'reference' ? 'var(--muted-foreground)' : STROKE[l.color],
                      }}
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="inline-block size-2.5 rounded-sm"
                      style={{
                        background:
                          l.color === 'reference' ? 'var(--muted-foreground)' : STROKE[l.color],
                      }}
                    />
                  )}
                  {l.label}
                </li>
              ))}
            </ul>
          )}
          {asTable ? <div className="max-h-72 overflow-auto">{table}</div> : children}
        </>
      )}
    </Card>
  );
}

export function DataTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className="py-1 pr-3 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((r, i) => (
          <tr key={i} className="border-t">
            {r.map((c, j) =>
              j === 0 ? (
                <th key={j} scope="row" className="py-1 pr-3 font-normal">
                  {c}
                </th>
              ) : (
                <td key={j} className="py-1 pr-3">
                  {c}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const PAD = { top: 12, right: 12, bottom: 24, left: 40 };
const HEIGHT = 200;

function Tooltip({
  x,
  width,
  title,
  rows,
}: {
  x: number;
  width: number;
  title: string;
  rows: { label: string; value: string; color: SeriesColor | 'reference' }[];
}) {
  const left = Math.min(Math.max(x + 12, 0), width - 180);
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 z-10 w-44 rounded-md border bg-card p-2 text-xs shadow-md"
      style={{ left }}
    >
      <p className="mb-1 text-muted-foreground">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block h-0.5 w-3 rounded-full"
            style={{
              background: r.color === 'reference' ? 'var(--muted-foreground)' : STROKE[r.color],
            }}
          />
          <strong className="tabular-nums">{r.value}</strong>
          <span className="truncate text-muted-foreground">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

/** Keyboard + pointer index tracking shared by both charts. */
function useCursor(count: number, xOf: (i: number) => number) {
  const [i, setI] = useState<number | null>(null);
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    for (let k = 1; k < count; k++) if (Math.abs(xOf(k) - px) < Math.abs(xOf(best) - px)) best = k;
    setI(best);
  };
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setI((v) => Math.min(count - 1, (v ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, (v ?? count) - 1));
    else if (e.key === 'Escape') setI(null);
    else return;
    e.preventDefault();
  };
  return { i, setI, onPointerMove, onKeyDown };
}

export interface LineSeries {
  key: string;
  label: string;
  color: SeriesColor;
  values: (number | null)[];
}

export function LineChart({
  dates,
  series,
  yMax,
  format,
  reference,
  label,
}: {
  dates: string[];
  series: LineSeries[];
  yMax?: number;
  format: (v: number) => string;
  reference?: { value: number; label: string };
  label: string;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const max =
    yMax ??
    niceMax(
      Math.max(
        reference?.value ?? 0,
        ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)),
      ),
    );
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (dates.length > 1 ? (i / (dates.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + plotH - (Math.min(v, max) / max) * plotH;
  const { i, setI, onPointerMove, onKeyDown } = useCursor(dates.length, x);
  const path = (vals: (number | null)[]) => {
    let d = '';
    let pen = false;
    vals.forEach((v, k) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(k).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const ticks = axisTicks(max, false);
  const xLabels =
    dates.length > 2
      ? [0, Math.floor((dates.length - 1) / 2), dates.length - 1]
      : dates.map((_, k) => k);
  return (
    <div ref={ref} className="relative w-full min-w-0">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={label}
        tabIndex={0}
        className="block touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerMove={onPointerMove}
        onPointerLeave={() => setI(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setI(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={11}
              fill="var(--muted-foreground)"
            >
              {format(t)}
            </text>
          </g>
        ))}
        {xLabels.map((k) => (
          <text
            key={k}
            x={x(k)}
            y={HEIGHT - 6}
            textAnchor={k === 0 ? 'start' : k === dates.length - 1 ? 'end' : 'middle'}
            fontSize={11}
            fill="var(--muted-foreground)"
          >
            {shortDate(dates[k]!)}
          </text>
        ))}
        {reference && (
          <g>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(reference.value)}
              y2={y(reference.value)}
              stroke="var(--muted-foreground)"
              strokeWidth={1}
            />
            <text
              x={width - PAD.right}
              y={y(reference.value) - 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--muted-foreground)"
            >
              {reference.label}
            </text>
          </g>
        )}
        {series.map((s) => (
          <g key={s.key}>
            <path
              d={path(s.values)}
              fill="none"
              stroke={STROKE[s.color]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {/* Lone points (no neighbours) still show as dots. */}
            {s.values.map((v, k) =>
              v !== null &&
              (s.values[k - 1] ?? null) === null &&
              (s.values[k + 1] ?? null) === null ? (
                <circle
                  key={k}
                  cx={x(k)}
                  cy={y(v)}
                  r={4}
                  fill={STROKE[s.color]}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              ) : null,
            )}
          </g>
        ))}
        <Reveal x={PAD.left - 6} y={0} width={plotW + 12} height={PAD.top + plotH + 2} />
        {i !== null && (
          <g>
            <line
              x1={x(i)}
              x2={x(i)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--muted-foreground)"
              strokeWidth={1}
            />
            {series.map((s) =>
              s.values[i] !== null && s.values[i] !== undefined ? (
                <circle
                  key={s.key}
                  cx={x(i)}
                  cy={y(s.values[i]!)}
                  r={4}
                  fill={STROKE[s.color]}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              ) : null,
            )}
          </g>
        )}
      </svg>
      {i !== null && (
        <Tooltip
          x={x(i)}
          width={width}
          title={shortDate(dates[i]!)}
          rows={series.map((s) => ({
            label: s.label,
            color: s.color,
            value: s.values[i] === null || s.values[i] === undefined ? '—' : format(s.values[i]!),
          }))}
        />
      )}
    </div>
  );
}

export interface ColumnSeries {
  key: string;
  label: string;
  color: SeriesColor;
  values: number[];
}

/** Stacked columns (a single series is just columns). */
export function ColumnChart({
  labels,
  labelFormat,
  series,
  format,
  label,
}: {
  labels: string[];
  labelFormat: (l: string) => string;
  series: ColumnSeries[];
  format: (v: number) => string;
  label: string;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const totals = labels.map((_, k) => series.reduce((s, x) => s + (x.values[k] ?? 0), 0));
  // Counts and minutes get whole-number ticks (no "0, 1, 1" from rounding 0.5).
  const max = Math.max(1, Math.ceil(niceMax(Math.max(...totals, 0))));
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, labels.length);
  const barW = Math.max(2, Math.min(24, band * 0.7));
  const cx = (k: number) => PAD.left + band * k + band / 2;
  const h = (v: number) => (v / max) * plotH;
  const { i, setI, onPointerMove, onKeyDown } = useCursor(labels.length, cx);
  const ticks = axisTicks(max, true);
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(plotW / 56))));
  return (
    <div ref={ref} className="relative w-full min-w-0">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={label}
        tabIndex={0}
        className="block touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerMove={onPointerMove}
        onPointerLeave={() => setI(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setI(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={PAD.top + plotH - h(t)}
              y2={PAD.top + plotH - h(t)}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={PAD.top + plotH - h(t)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={11}
              fill="var(--muted-foreground)"
            >
              {format(t)}
            </text>
          </g>
        ))}
        {labels.map((l, k) => {
          let base = PAD.top + plotH;
          const segs = series.filter((s) => (s.values[k] ?? 0) > 0);
          return (
            <Grow key={l} index={k} opacity={i === null || i === k ? 1 : 0.55}>
              {segs.map((s, n) => {
                const hh = h(s.values[k]!);
                const top = base - hh;
                const isTop = n === segs.length - 1;
                const yTop = top;
                // 2px surface gap under every segment stacked on another.
                const height = Math.max(0, hh - (n > 0 ? 2 : 0));
                const rect = isTop ? (
                  <path
                    key={s.key}
                    d={roundedTop(
                      cx(k) - barW / 2,
                      yTop,
                      barW,
                      height,
                      Math.min(4, height, barW / 2),
                    )}
                    fill={STROKE[s.color]}
                  />
                ) : (
                  <rect
                    key={s.key}
                    x={cx(k) - barW / 2}
                    y={yTop}
                    width={barW}
                    height={height}
                    fill={STROKE[s.color]}
                  />
                );
                base = top;
                return rect;
              })}
            </Grow>
          );
        })}
        {labels.map((l, k) =>
          k % every === 0 ? (
            <text
              key={l}
              x={cx(k)}
              y={HEIGHT - 6}
              textAnchor="middle"
              fontSize={11}
              fill="var(--muted-foreground)"
            >
              {labelFormat(l)}
            </text>
          ) : null,
        )}
      </svg>
      {i !== null && (
        <Tooltip
          x={cx(i)}
          width={width}
          title={labelFormat(labels[i]!)}
          rows={[
            ...series.map((s) => ({
              label: s.label,
              color: s.color,
              value: format(s.values[i] ?? 0),
            })),
            ...(series.length > 1
              ? [{ label: 'Total', color: 'reference' as const, value: format(totals[i]!) }]
              : []),
          ]}
        />
      )}
    </div>
  );
}

/** 0, middle, max; for whole-number axes the middle only when it is a whole number. */
export function axisTicks(max: number, integer: boolean): number[] {
  const mid = max / 2;
  return integer && !Number.isInteger(mid) ? [0, max] : [0, mid, max];
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Line charts draw in: a card-coloured cover slides off the plot from left to right (transform
 * only), revealing the series as if drawn. Nothing under reduced motion.
 */
function Reveal({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const { reduce, draw } = useMotionPresets();
  if (reduce) return null;
  return (
    <motion.rect
      aria-hidden
      x={x}
      y={y}
      width={width}
      height={height}
      fill="var(--card)"
      pointerEvents="none"
      style={{ originX: 1, transformBox: 'fill-box' }}
      initial={{ scaleX: 1 }}
      animate={{ scaleX: 0 }}
      transition={draw}
    />
  );
}

/** Columns grow up from the baseline, slightly staggered (transform only). */
function Grow({
  index,
  opacity,
  children,
}: {
  index: number;
  opacity: number;
  children: ReactNode;
}) {
  const { reduce, draw } = useMotionPresets();
  return (
    <motion.g
      opacity={opacity}
      style={{ originY: 1, transformBox: 'fill-box' }}
      initial={reduce ? false : { scaleY: 0 }}
      animate={{ scaleY: 1 }}
      transition={reduce ? draw : { ...draw, delay: Math.min(index, 20) * 0.015 }}
    >
      {children}
    </motion.g>
  );
}

/** A number tile. A leading number counts up ("25 min", "100%", "3 of 7" keep their suffix). */
export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const m = /^(-?\d+(?:\.\d+)?)(.*)$/s.exec(value);
  const decimals = m?.[1]?.split('.')[1]?.length ?? 0;
  return (
    <Card className="p-4">
      <p className="text-sm font-bold text-muted-foreground">{label}</p>
      {m ? (
        <CountUp
          value={Number(m[1])}
          format={(n) => `${n.toFixed(decimals)}${m[2]}`}
          className="block font-display text-3xl font-extrabold"
        />
      ) : (
        <p className="font-display text-3xl font-extrabold">{value}</p>
      )}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </Card>
  );
}

const HEAT: Record<string, { label: string; cls: string }> = {
  done: { label: 'Done', cls: 'fill-success' },
  skipped: { label: 'Skipped', cls: 'fill-muted-foreground/40' },
  missed: { label: 'Missed', cls: 'fill-destructive/70' },
  pending: { label: 'Today, not yet', cls: 'fill-primary/30 stroke-primary' },
  not_scheduled: { label: 'Not scheduled', cls: 'fill-muted' },
  future: { label: 'Future', cls: 'fill-transparent stroke-border/50' },
  before_start: { label: 'Before start', cls: 'fill-transparent stroke-border/50' },
};

/** Habit calendar heatmap: weeks as columns, weekdays as rows; states with a legend. */
export function HabitHeatmap({
  days,
  weekStartsOn,
  label,
}: {
  days: { date: string; state: string }[];
  weekStartsOn: 1 | 7;
  label: string;
}) {
  const CELL = 12;
  const GAP = 2;
  if (!days.length) return null;
  const first = days[0]!.date;
  const dow = (d: string) =>
    (new Date(`${d}T00:00:00Z`).getUTCDay() + 7 - (weekStartsOn === 7 ? 0 : 1)) % 7;
  const offset = dow(first);
  const cols = Math.ceil((days.length + offset) / 7);
  const shown = ['done', 'missed', 'skipped', 'not_scheduled', 'before_start'];
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg width={cols * (CELL + GAP)} height={7 * (CELL + GAP)} role="img" aria-label={label}>
          {days.map((d, k) => {
            const idx = k + offset;
            const s = HEAT[d.state] ?? HEAT.not_scheduled!;
            return (
              <rect
                key={d.date}
                x={Math.floor(idx / 7) * (CELL + GAP)}
                y={(idx % 7) * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={2}
                className={cn(s.cls)}
                strokeWidth={1}
              >
                <title>{`${shortDate(d.date)}: ${s.label}`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <ul
        className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
        aria-label="Legend"
      >
        {shown.map((k) => (
          <li key={k} className="flex items-center gap-1">
            <svg width={10} height={10} aria-hidden>
              <rect width={10} height={10} rx={2} className={HEAT[k]!.cls} strokeWidth={1} />
            </svg>
            {HEAT[k]!.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
