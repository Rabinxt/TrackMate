/**
 * Motion presets (Phase 11 redesign). Animations must explain a change, never decorate:
 * lines draw in, progress grows, stations arrive, finished tasks leave the board, panels open.
 *
 * Rules: 150–400 ms, transform and opacity only (60 fps on phones), never block input, and off
 * entirely under prefers-reduced-motion (every preset becomes `{ duration: 0 }`).
 */
import { useReducedMotion, type Transition } from 'motion/react';

/**
 * Springs, all critically damped (no wobble). Approximate settle times:
 * snappy ≈ 140 ms, panel ≈ 200 ms, layout ≈ 190 ms.
 */
export const SPRING = {
  /** Small responses: a tick, a tab indicator, a station arriving. */
  snappy: { type: 'spring', stiffness: 600, damping: 40, mass: 0.7 },
  /** Panels and pages: dialogs, the drawer, toasts, route and tab changes. */
  panel: { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 },
  /** Lists that reorder or lose an item (layout animations). */
  layout: { type: 'spring', stiffness: 500, damping: 42 },
} as const satisfies Record<string, Transition>;

/** Tweens, for things that grow or count: a line drawing in, a number counting up. */
export const TWEEN = {
  /** A line or a progress segment drawing in. */
  draw: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
  /** Numbers counting up. */
  count: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
  /** Cross-fades. */
  fade: { duration: 0.15, ease: 'easeOut' },
} as const satisfies Record<string, Transition>;

const OFF = { duration: 0 } as const;

export type Presets = { reduce: boolean } & {
  [K in keyof typeof SPRING | keyof typeof TWEEN]: Transition;
};

/**
 * The presets to use in a component. Under reduced motion every transition is instant, and
 * `reduce` tells components to skip entrance states (`initial={reduce ? false : …}`).
 */
export function useMotionPresets(): Presets {
  const reduce = useReducedMotion() ?? false;
  if (reduce)
    return {
      reduce,
      snappy: OFF,
      panel: OFF,
      layout: OFF,
      draw: OFF,
      count: OFF,
      fade: OFF,
    };
  return { reduce, ...SPRING, ...TWEEN };
}
