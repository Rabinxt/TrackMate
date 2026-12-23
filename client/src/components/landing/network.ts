/**
 * The landing hero's illustrative transit network (decorative: not user data). Shared by the 3D
 * scene and the static SVG fallback, so both show the same map. Coordinates are in scene units:
 * x −5…5, y −2.5…2.5, z −2…2. A point shared by two lines is an interchange.
 */
export type Vec3 = readonly [number, number, number];

export interface HeroLine {
  /** Index into the tracker line colours (--line-1 … --line-6). */
  color: 1 | 2 | 3 | 4 | 5 | 6;
  points: readonly Vec3[];
}

const I = {
  a: [-2, -1, 0],
  b: [0, 1, 0],
  c: [-2, 1.5, -0.6],
  d: [2, -1, 0.8],
  e: [3, 1, 0],
} as const satisfies Record<string, Vec3>;

export const HERO_LINES: readonly HeroLine[] = [
  { color: 1, points: [[-5, -1, 0], I.a, I.b, I.e, [5, 2, 0.4]] },
  { color: 2, points: [[-5, 1.5, -1.2], I.c, I.b, I.d, [5, -1, 1.5]] },
  { color: 3, points: [[-4, -2.5, 1], I.a, I.c, [-0.5, 2.5, -1.5]] },
  { color: 4, points: [[-5, 0, 1.8], [-1, 0, 0.8], I.d, [4, -2.5, 0.2]] },
  { color: 5, points: [[1, -2.5, -1.5], [1, -0.5, -0.8], I.e, [4.5, 2.5, -0.5]] },
  {
    color: 6,
    points: [
      [2.5, -2.5, 1.8],
      [3.5, -1, 1.4],
      [5, 0, 1],
    ],
  },
];

const key = (p: Vec3) => p.join(',');

/** Interchanges: points that appear on more than one line. */
export const INTERCHANGES: readonly Vec3[] = (() => {
  const seen = new Map<string, { p: Vec3; n: number }>();
  for (const l of HERO_LINES)
    for (const p of l.points) {
      const k = key(p);
      const e = seen.get(k);
      seen.set(k, { p, n: (e?.n ?? 0) + 1 });
    }
  return [...seen.values()].filter((e) => e.n > 1).map((e) => e.p);
})();

export const isInterchange = (p: Vec3) => INTERCHANGES.some((q) => key(q) === key(p));

/** Cumulative distance along a line, for drawing it in and placing stations as it grows. */
export function distances(points: readonly Vec3[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    out.push(out[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return out;
}
