/**
 * The landing page's one 3D piece (Phase 11 redesign): tracker lines as a transit network that
 * draws in and slowly turns. The WebGL scene (Three.js) is lazy-loaded, so no other page ever
 * downloads it, and only when it can run well:
 * - prefers-reduced-motion, no WebGL, or a low-end device → the static SVG map below instead;
 * - it renders only while on screen and while the tab is visible;
 * - pixel ratio capped at 2 (dropped to 1 if frames slow down; persistent slowness → SVG).
 * The picture is decorative (aria-hidden); the hero text says what it means.
 */
import { useReducedMotion } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { HERO_LINES, INTERCHANGES, isInterchange, type Vec3 } from './network';

const TransitScene = lazy(() => import('./TransitScene'));

/** Can this device run the scene comfortably? Checked once, before anything 3D is loaded. */
function canRun3D(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  if (nav.connection?.saveData) return false;
  if ((nav.hardwareConcurrency ?? 8) <= 2) return false;
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** A flat projection of the same network (a slight isometric tilt shows the depth). */
const project = ([x, y, z]: Vec3): [number, number] => [
  300 + x * 52 + z * 18,
  170 - y * 52 + z * 10,
];

export function TransitMap({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 340" className={className} aria-hidden focusable="false">
      {HERO_LINES.map((l, i) => (
        <polyline
          key={i}
          points={l.points.map((p) => project(p).join(',')).join(' ')}
          fill="none"
          stroke={`var(--line-${l.color})`}
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {HERO_LINES.flatMap((l, i) =>
        l.points
          .filter((p) => !isInterchange(p))
          .map((p, j) => {
            const [x, y] = project(p);
            return (
              <circle
                key={`${i}-${j}`}
                cx={x}
                cy={y}
                r="6.5"
                fill="var(--background)"
                stroke={`var(--line-${l.color})`}
                strokeWidth="4"
              />
            );
          }),
      )}
      {INTERCHANGES.map((p, i) => {
        const [x, y] = project(p);
        return (
          <circle
            key={`x${i}`}
            cx={x}
            cy={y}
            r="9"
            fill="var(--background)"
            stroke="var(--foreground)"
            strokeWidth="5"
          />
        );
      })}
    </svg>
  );
}

export function TransitHero({ className }: { className?: string }) {
  const reduce = useReducedMotion() ?? false;
  const [capable] = useState(canRun3D);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState(true);
  const [tabVisible, setTabVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible',
  );

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting), {
      rootMargin: '64px',
    });
    io.observe(el);
    const onVis = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const use3D = capable && !reduce && !failed;
  return (
    <div ref={box} className={className} aria-hidden data-hero={use3D ? '3d' : 'svg'}>
      {use3D ? (
        <Suspense fallback={<TransitMap className="size-full" />}>
          <TransitScene active={onScreen && tabVisible} onTooSlow={() => setFailed(true)} />
        </Suspense>
      ) : (
        <TransitMap className="size-full" />
      )}
    </div>
  );
}
