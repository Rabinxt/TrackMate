import { motion } from 'motion/react';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';

/**
 * Real progress from the server, as a short line: an outlined track, a solid share done (grows
 * with transform when it changes) and, optionally, a dashed tick for "expected by today".
 */
export function ProgressBar({
  percent,
  expected,
  className,
  label = 'Progress',
  color = 'var(--primary)',
}: {
  percent: number;
  expected?: number | null | undefined;
  className?: string;
  label?: string;
  /** A tracker's line colour; defaults to the primary blue. */
  color?: string;
}) {
  const { reduce, draw } = useMotionPresets();
  const done = Math.min(100, Math.max(0, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn('relative h-2.5 w-full rounded-full border-2', className)}
      style={{ borderColor: color, background: 'var(--background)' }}
    >
      <motion.div
        className="absolute inset-0 rounded-full"
        style={{ background: color, originX: 0 }}
        initial={reduce ? false : { scaleX: 0 }}
        animate={{ scaleX: done / 100 }}
        transition={draw}
      />
      {expected != null && expected > 0 && expected < 100 && (
        <div
          className="absolute -top-1.5 -bottom-1.5 border-l-2 border-dashed border-foreground"
          style={{ left: `${expected}%` }}
          title={`Expected by today: ${expected}%`}
        />
      )}
    </div>
  );
}
