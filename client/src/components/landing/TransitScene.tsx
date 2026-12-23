/**
 * WebGL scene for the landing hero (lazy chunk: the only module that imports Three.js).
 * Lines draw in (a dash offset moves along each line), stations appear as their line reaches
 * them, and the whole network turns slowly. Colours come from the theme tokens and follow theme
 * changes. Rendering stops entirely when `active` is false (off screen or tab hidden).
 */
import { Line, PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import type { Group, Mesh } from 'three';
import { distances, HERO_LINES, INTERCHANGES, isInterchange, type Vec3 } from './network';

interface Palette {
  lines: string[];
  foreground: string;
  background: string;
}

function readPalette(): Palette {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim() || '#888888';
  return {
    lines: [1, 2, 3, 4, 5, 6].map((i) => v(`--line-${i}`)),
    foreground: v('--foreground'),
    background: v('--background'),
  };
}

/** Theme colours, re-read when the theme class on <html> changes. */
function usePalette(): Palette {
  const [p, setP] = useState(readPalette);
  useEffect(() => {
    const mo = new MutationObserver(() => setP(readPalette()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return p;
}

const DRAW_S = 1.1; // each line draws in over ~1.1 s
const STAGGER_S = 0.12;
const ease = (t: number) => 1 - (1 - t) ** 3;

function NetworkLine({
  points,
  color,
  background,
  index,
}: {
  points: readonly Vec3[];
  color: string;
  background: string;
  index: number;
}) {
  const ref = useRef<ComponentRef<typeof Line>>(null);
  const stations = useRef<(Mesh | null)[]>([]);
  const dist = useMemo(() => distances(points), [points]);
  const total = dist.at(-1)!;
  const t0 = useRef<number | null>(null);
  const done = useRef(false);

  useFrame(({ clock }) => {
    if (done.current) return;
    t0.current ??= clock.elapsedTime;
    const p = ease(
      Math.min(1, Math.max(0, (clock.elapsedTime - t0.current - index * STAGGER_S) / DRAW_S)),
    );
    // Visible where distance < p·total (dash = gap = total; offset slides the dash in).
    const m = ref.current?.material;
    if (m) m.dashOffset = total * (1 - p);
    stations.current.forEach((s, i) => {
      if (!s) return;
      const reached = p * total >= dist[i]! - 1e-3;
      s.scale.setScalar(reached ? 1 : 0.001);
    });
    if (p >= 1) done.current = true;
  });

  return (
    <group>
      <Line
        ref={ref}
        points={points as Vec3[]}
        color={color}
        lineWidth={7}
        dashed
        dashSize={total}
        gapSize={total}
        dashOffset={total}
      />
      {points.map((pt, i) =>
        isInterchange(pt) ? null : (
          <mesh
            key={i}
            position={pt as Vec3}
            ref={(m) => {
              stations.current[i] = m;
            }}
            scale={0.001}
          >
            <sphereGeometry args={[0.13, 16, 12]} />
            <meshBasicMaterial color={background} />
            <mesh>
              <sphereGeometry args={[0.17, 16, 12]} />
              <meshBasicMaterial color={color} side={1} />
            </mesh>
          </mesh>
        ),
      )}
    </group>
  );
}

function Network({ palette }: { palette: Palette }) {
  const group = useRef<Group>(null);
  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    // A slow turn with a gentle sway, so depth reads without spinning.
    g.rotation.y += Math.min(delta, 0.05) * 0.12;
    g.rotation.x = -0.18 + Math.sin(g.rotation.y * 0.8) * 0.05;
  });
  return (
    <group ref={group} rotation={[-0.18, -0.5, 0]}>
      {HERO_LINES.map((l, i) => (
        <NetworkLine
          key={i}
          index={i}
          points={l.points}
          color={palette.lines[l.color - 1]!}
          background={palette.background}
        />
      ))}
      {INTERCHANGES.map((p, i) => (
        // Interchanges: an open ring in ink (the same look as the SVG map).
        <mesh key={`x${i}`} position={p as Vec3}>
          <sphereGeometry args={[0.17, 20, 14]} />
          <meshBasicMaterial color={palette.background} />
          <mesh>
            <sphereGeometry args={[0.25, 20, 14]} />
            <meshBasicMaterial color={palette.foreground} side={1} />
          </mesh>
        </mesh>
      ))}
    </group>
  );
}

export default function TransitScene({
  active,
  onTooSlow,
}: {
  active: boolean;
  onTooSlow: () => void;
}) {
  const palette = usePalette();
  const [dpr, setDpr] = useState<number | [number, number]>([1, 2]); // never above 2
  return (
    <Canvas
      dpr={dpr}
      frameloop={active ? 'always' : 'never'}
      camera={{ position: [0, 0, 11], fov: 42 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      style={{ width: '100%', height: '100%' }}
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} flipflops={3} onFallback={onTooSlow} />
      <Network palette={palette} />
    </Canvas>
  );
}
