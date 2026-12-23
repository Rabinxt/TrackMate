/**
 * The Line signature (Phase 11 redesign). A tracker drawn as a transit line from its start date
 * to its target date:
 * - the outlined track is the whole plan; it draws in on first show;
 * - the solid segment is the share of work done (it grows when progress changes);
 * - the dashed tick is where steady pace would put you today;
 * - stations are milestones, placed by due date. A station looks reached ONLY when the milestone
 *   is complete, never because of where it sits on the line. When one completes it "arrives"
 *   (a short pulse and fill).
 * Everything animates with transform and opacity only, and not at all under reduced motion.
 */
import type { Milestone } from '@trackmate/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { lineColor, lineLetter, positionOf } from '@/lib/lines';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';

export function LineBullet({
  trackerId,
  title,
  size = 'md',
  label,
}: {
  trackerId: string;
  title: string;
  size?: 'sm' | 'md' | 'lg';
  /** Accessible name; omit when the title is next to it (then it is decorative). */
  label?: string;
}) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full font-display font-extrabold leading-none text-on-line',
        size === 'sm' && 'size-6 text-xs',
        size === 'md' && 'size-8 text-sm',
        size === 'lg' && 'size-11 text-xl',
      )}
      style={{ background: lineColor(trackerId) }}
    >
      {lineLetter(title)}
    </span>
  );
}

interface Station {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
}

export function stationsOf(milestones: Milestone[]): Station[] {
  return milestones
    .filter((m): m is Milestone & { dueDate: string } => !!m.dueDate)
    .map((m) => ({
      id: m.id,
      title: m.title,
      dueDate: m.dueDate,
      done: m.progress.status === 'completed',
    }));
}

/** A station that pulses once when its milestone becomes complete (not on first show). */
function StationDot({
  station,
  color,
  dense,
  delay,
}: {
  station: Station;
  color: string;
  dense: boolean;
  delay: number;
}) {
  const { reduce, snappy, fade } = useMotionPresets();
  // Count arrivals: a change to "done" after first show (React's adjust-state-in-render pattern).
  const [prevDone, setPrevDone] = useState(station.done);
  const [arrived, setArrived] = useState(0);
  if (station.done !== prevDone) {
    setPrevDone(station.done);
    if (station.done) setArrived((n) => n + 1);
  }
  // Many stations (e.g. 26 weekly milestones): thin ticks, tall and ink when reached.
  const size = dense
    ? station.done
      ? 'h-5 w-1 rounded-full'
      : 'h-3 w-1 rounded-full'
    : 'size-4 rounded-full border-[3px]';
  return (
    <motion.span
      className={cn('absolute top-1/2 -translate-x-1/2 -translate-y-1/2')}
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ ...fade, delay: reduce ? 0 : delay }}
    >
      {arrived > 0 && !reduce && (
        // The arrival ring: expands and fades once.
        <motion.span
          key={arrived}
          aria-hidden
          className="absolute inset-0 rounded-full border-2"
          style={{ borderColor: color }}
          initial={{ scale: 1, opacity: 0.8 }}
          animate={{ scale: 2.6, opacity: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        />
      )}
      <motion.span
        key={`dot-${arrived}`}
        className={cn('block', size)}
        style={
          dense
            ? { background: station.done ? 'var(--foreground)' : color }
            : {
                borderColor: station.done ? 'var(--foreground)' : color,
                background: station.done ? 'var(--foreground)' : 'var(--background)',
              }
        }
        initial={arrived > 0 && !reduce ? { scale: 1 } : false}
        animate={arrived > 0 && !reduce ? { scale: [1, 1.5, 1] } : { scale: 1 }}
        transition={arrived > 0 ? { duration: 0.3, ease: 'easeOut' } : snappy}
      />
    </motion.span>
  );
}

export function LineDiagram({
  trackerId,
  start,
  end,
  percent,
  expected,
  milestones,
  label,
  showLabels = true,
}: {
  trackerId: string;
  start: string;
  /** Target date; open-ended trackers have none (the line runs on without stations by date). */
  end: string | null;
  percent: number;
  expected: number | null;
  milestones: Milestone[];
  /** Accessible summary of the whole diagram. */
  label: string;
  /** Show the next station's name under the line (hidden on small screens if crowded). */
  showLabels?: boolean;
}) {
  const { reduce, draw } = useMotionPresets();
  const color = lineColor(trackerId);
  const stations = end ? stationsOf(milestones) : [];
  const dense = stations.length > 10;
  const next = stations.find((s) => !s.done) ?? null;
  const done = Math.min(100, Math.max(0, percent));
  const pace = expected != null && expected > 0 && expected < 100 ? expected : null;

  return (
    <div role="img" aria-label={label} className="relative">
      <div className="flex justify-between text-xs font-bold text-muted-foreground" aria-hidden>
        <span>Start</span>
        <span>{end ? 'Target' : 'Ongoing'}</span>
      </div>
      {/* Clipped sideways (no scroll area): the train layer translates across the full width.
          Padding keeps markers at 0% and 100% fully visible. */}
      <div className="-mx-4 overflow-x-clip px-4" aria-hidden>
        <div className="relative my-2 h-5">
          {/* Outlined track: the whole plan, drawn in from the start. */}
          <motion.div
            className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 rounded-full border-[3px]"
            style={{ borderColor: color, background: 'var(--background)', originX: 0 }}
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={draw}
          />
          {/* Ridden: the share of work done. Grows from the left whenever progress changes. */}
          <motion.div
            className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 rounded-full"
            style={{ background: color, originX: 0 }}
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: done / 100 }}
            transition={{ ...draw, delay: reduce ? 0 : 0.1 }}
          />
          {pace != null && (
            <motion.span
              className="absolute top-1/2 h-6 -translate-y-1/2 border-l-2 border-dashed border-foreground"
              style={{ left: `${pace}%` }}
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.15, delay: reduce ? 0 : 0.3 }}
            />
          )}
          {stations.map((s) => {
            const at = positionOf(s.dueDate, start, end!);
            return (
              <span key={s.id} className="absolute inset-y-0" style={{ left: `${at}%` }}>
                <StationDot station={s} color={color} dense={dense} delay={0.4 * (at / 100)} />
              </span>
            );
          })}
          {/* You: a small train at the share done. Moves with transform only. */}
          <motion.div
            className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2"
            initial={reduce ? false : { x: '0%' }}
            animate={{ x: `${done}%` }}
            transition={{ ...draw, delay: reduce ? 0 : 0.1 }}
          >
            <span className="block h-4 w-7 -translate-x-1/2 rounded-md bg-foreground" />
          </motion.div>
        </div>
      </div>
      {showLabels && next && (
        <p className="text-sm text-muted-foreground" aria-hidden>
          Next station: <span className="font-bold text-foreground">{next.title}</span>
        </p>
      )}
    </div>
  );
}
