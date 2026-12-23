/** Shared motion building blocks (Phase 11 redesign). Presets live in lib/motion.ts. */
import {
  animate,
  motion,
  MotionConfig,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import { useEffect, type ReactNode } from 'react';
import { useMotionPresets } from '@/lib/motion';

/**
 * Root config: honours the OS setting, and under reduced motion turns every animation off
 * (not just transforms), including ones that would only fade.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion() ?? false;
  return (
    <MotionConfig
      reducedMotion={reduce ? 'always' : 'never'}
      transition={reduce ? { duration: 0 } : undefined}
    >
      {children}
    </MotionConfig>
  );
}

/**
 * A number that counts up to its value (from 0 on first show, then from the previous value).
 * The motion value writes straight to the DOM (no re-render per frame). Screen readers only get
 * the final value.
 */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const { reduce, count } = useMotionPresets();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (n) => format(n));
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, count);
    return () => controls.stop();
  }, [value, reduce, count, mv]);
  if (reduce) return <span className={className}>{format(value)}</span>;
  return (
    <span className={className}>
      <span className="sr-only">{format(value)}</span>
      <motion.span aria-hidden>{text}</motion.span>
    </span>
  );
}
