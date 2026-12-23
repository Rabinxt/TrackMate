/**
 * The next stations on a tracker's line (Phase 11 redesign): milestones in date order on a
 * vertical line, with "today" between them. A station is filled only when its milestone is
 * complete; when one completes it pulses once.
 */
import type { Milestone } from '@trackmate/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { lineColor } from '@/lib/lines';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { formatDay } from '@/utils/time';

/** A station mark: open in the line colour, filled only when complete; pulses once on arrival. */
export function StationMark({ done, color }: { done: boolean; color: string }) {
  const { reduce } = useMotionPresets();
  const [prev, setPrev] = useState(done);
  const [arrivals, setArrivals] = useState(0);
  if (done !== prev) {
    setPrev(done);
    if (done) setArrivals((n) => n + 1);
  }
  const pulse = arrivals > 0 && !reduce;
  return (
    <span className="absolute left-0 top-1 grid size-6 place-items-center" aria-hidden>
      {pulse && (
        <motion.span
          key={arrivals}
          className="absolute inset-0 rounded-full border-2"
          style={{ borderColor: color }}
          initial={{ scale: 1, opacity: 0.8 }}
          animate={{ scale: 2.2, opacity: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        />
      )}
      <motion.span
        key={`d${arrivals}`}
        className="block size-5 rounded-full border-[3px]"
        style={{
          borderColor: done ? 'var(--foreground)' : color,
          background: done ? 'var(--foreground)' : 'var(--background)',
        }}
        initial={pulse ? { scale: 1 } : false}
        animate={pulse ? { scale: [1, 1.4, 1] } : { scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
      />
    </span>
  );
}

export function StationList({
  trackerId,
  milestones,
  today,
  limit = 5,
}: {
  trackerId: string;
  milestones: Milestone[];
  today: string | null;
  limit?: number;
}) {
  const color = lineColor(trackerId);
  const sorted = [...milestones].sort(
    (a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.order - b.order,
  );
  // The last finished station for context, then what's next.
  const firstOpen = sorted.findIndex((m) => m.progress.status !== 'completed');
  const from = firstOpen <= 0 ? 0 : firstOpen - 1;
  const shown = (firstOpen === -1 ? sorted.slice(-limit) : sorted.slice(from, from + limit)).map(
    (m) => ({ m, done: m.progress.status === 'completed' }),
  );
  const todayAt = today == null ? -1 : shown.findIndex(({ m }) => (m.dueDate ?? '9999') > today);

  const rows: ({ kind: 'today' } | { kind: 'station'; m: Milestone; done: boolean })[] = [];
  shown.forEach((s, i) => {
    if (i === todayAt) rows.push({ kind: 'today' });
    rows.push({ kind: 'station', ...s });
  });

  return (
    <ol className="relative" aria-label="Stations on this line">
      {/* The line itself: outlined, in the tracker's colour. */}
      <span
        aria-hidden
        className="absolute bottom-3 left-[9px] top-3 w-1.5 rounded-full border-2"
        style={{ borderColor: color, background: 'var(--background)' }}
      />
      {rows.map((r) =>
        r.kind === 'today' ? (
          <li key="today" className="relative pb-6 pl-10">
            <span
              aria-hidden
              className="absolute left-0 top-1 block h-4 w-6 rounded-md bg-foreground"
            />
            <p className="font-display font-extrabold">
              Today{today ? `, ${formatDay(today)}` : ''}
            </p>
          </li>
        ) : (
          <li key={r.m.id} className="relative pb-6 pl-10 last:pb-0">
            <StationMark done={r.done} color={color} />
            <p className={cn('font-display font-bold', r.done && 'text-muted-foreground')}>
              {r.m.title}
            </p>
            <p className="text-sm text-muted-foreground">
              {r.m.dueDate ? formatDay(r.m.dueDate) : 'No date'}
              {', '}
              {r.done
                ? 'reached'
                : r.m.progress.eligible > 0
                  ? `${r.m.progress.completed} of ${r.m.progress.eligible} done`
                  : 'nothing planned yet'}
            </p>
          </li>
        ),
      )}
    </ol>
  );
}
