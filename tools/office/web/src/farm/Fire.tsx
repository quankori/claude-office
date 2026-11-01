// A barn on fire (a run failed, or Claude stopped on an API error): flickering flames along the roof line and the
// low walls, smoke rising, and an orange light pulsing over the barn. Meant to be seen from across the room.
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GEO, type V3 } from './kit';

const WALL_H = 3.8;

// Barn-local spots: the gable, the back and west wall tops, the low front walls.
const SPOTS: { p: V3; s: number }[] = [
  { p: [0, WALL_H + 3.6, -8.15], s: 1.5 },
  { p: [-10, WALL_H + 0.2, -8.15], s: 1.2 },
  { p: [-4.5, WALL_H + 0.2, -8.15], s: 1.0 },
  { p: [5, WALL_H + 0.2, -8.15], s: 1.15 },
  { p: [11, WALL_H + 0.2, -8.15], s: 1.0 },
  { p: [-15.15, WALL_H + 0.2, -2.5], s: 1.1 },
  { p: [-15.15, WALL_H + 0.2, 4.5], s: 1.0 },
  { p: [-7, 1.1, 9.15], s: 0.85 },
  { p: [9, 1.1, 9.15], s: 0.9 },
  { p: [15.15, 1.1, 2], s: 0.8 },
];

const FLAME_COLORS = ['#ff4d1a', '#ff9f1c', '#ffe066'];
const flameMats = FLAME_COLORS.map((c, i) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: [0.85, 0.9, 0.95][i] }));

function Flame({ p, s, seed }: { p: V3; s: number; seed: number }) {
  const layers = useRef<(THREE.Mesh | null)[]>([]);
  const puffs = useRef<(THREE.Mesh | null)[]>([]);
  const smoke = useMemo(
    () => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: '#4a4a4f', transparent: true, opacity: 0.5, depthWrite: false })),
    [],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + seed * 1.7;
    layers.current.forEach((m, i) => {
      if (!m) return;
      const k = 1 - i * 0.28;
      const h = (2.4 + Math.sin(t * (9 + i * 3)) * 0.35 + Math.sin(t * 23 + i) * 0.2) * k * s;
      m.scale.set(1.3 * k * s * (1 + Math.sin(t * 13 + i) * 0.08), h, 1.3 * k * s);
      m.position.y = h / 2;
      m.rotation.y = t * (0.6 + i * 0.4);
    });
    puffs.current.forEach((m, i) => {
      if (!m) return;
      const phase = (t * 0.35 + i / 3) % 1;
      m.position.set(Math.sin(t * 0.8 + i * 2) * 0.6 * phase, 1.6 * s + phase * 6, Math.cos(t * 0.6 + i) * 0.4 * phase);
      m.scale.setScalar((0.9 + phase * 2.4) * s);
      smoke[i].opacity = 0.55 * (1 - phase);
    });
  });
  return (
    <group position={p}>
      {flameMats.map((m, i) => (
        <mesh
          key={i}
          ref={(el) => {
            layers.current[i] = el;
          }}
          geometry={GEO.cone6}
          material={m}
        />
      ))}
      {smoke.map((m, i) => (
        <mesh
          key={`s${i}`}
          ref={(el) => {
            puffs.current[i] = el;
          }}
          geometry={GEO.ico}
          material={m}
        />
      ))}
    </group>
  );
}

export function BarnFire() {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = 90 + Math.sin(t * 11) * 25 + Math.sin(t * 27) * 15;
  });
  return (
    <group>
      {SPOTS.map((f, i) => (
        <Flame key={i} p={f.p} s={f.s} seed={i} />
      ))}
      <pointLight ref={light} position={[0, 8, 0]} distance={46} decay={1.2} color="#ff7a2f" />
    </group>
  );
}
