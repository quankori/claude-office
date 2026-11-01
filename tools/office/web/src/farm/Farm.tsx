// Everything around the barns: yard, lanes, fence, crop fields, trees, windmill, silo, pond, tractor, chickens,
// lamp posts, and stars and fireflies by night. Laid out from the barns' bounds, deterministic per layout.
import { Stars } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { glow, Inst, mat, P, rng, type InstanceItem } from './kit';
import type { Bounds, Vec2 } from './world';

const GRASS = '#8cbf5f';
const DIRT = '#cfa874';
const LANE = '#b48a5a';

interface Layout {
  yard: Bounds;
  fence: Bounds;
  lanes: number[]; // z of each east-west lane
  doors: Vec2[];
  barns: Vec2[];
}

function makeLayout(b: Bounds, slots: Vec2[]): Layout {
  const rows = [...new Set(slots.map((s) => s.z))].sort((a, c) => a - c);
  const lanes = (rows.length ? rows : [0]).map((z) => z + 13);
  const yard = { minX: b.minX - 6, maxX: b.maxX + 6, minZ: b.minZ - 5, maxZ: Math.max(b.maxZ, ...lanes) + 3 };
  const fence = { minX: yard.minX - 2, maxX: yard.maxX + 2, minZ: yard.minZ - 2, maxZ: yard.maxZ + 2 };
  const barns = slots.length ? slots : [{ x: 0, z: 0 }];
  return { yard, fence, lanes, doors: barns.map((s) => ({ x: s.x, z: s.z + 10 })), barns };
}

function Ground({ l }: { l: Layout }) {
  const { yard } = l;
  const w = yard.maxX - yard.minX;
  const d = yard.maxZ - yard.minZ;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.07, 0]} receiveShadow material={mat(GRASS)}>
        <planeGeometry args={[900, 900]} />
      </mesh>
      <P p={[(yard.minX + yard.maxX) / 2, -0.06, (yard.minZ + yard.maxZ) / 2]} s={[w, 0.02, d]} c="#93c766" cast={false} recv />
      {l.barns.map((b) => (
        <P key={`${b.x},${b.z}`} p={[b.x, -0.045, b.z + 0.5]} s={[34, 0.02, 22]} c={DIRT} cast={false} recv />
      ))}
      {l.lanes.map((z) => (
        <P key={z} p={[0, -0.03, z]} s={[2000, 0.02, 2.6]} c={LANE} cast={false} recv />
      ))}
      {l.doors.map((d0) => (
        <P key={`${d0.x},${d0.z}`} p={[d0.x, -0.025, d0.z + 1.5]} s={[2.2, 0.02, 3.2]} c={LANE} cast={false} recv />
      ))}
    </group>
  );
}

function Fence({ l }: { l: Layout }) {
  const { posts, rails } = useMemo(() => {
    const f = l.fence;
    const posts: InstanceItem[] = [];
    const rails: InstanceItem[] = [];
    // The lanes leave the yard through gaps in the east and west fences.
    const gap = (z: number) => l.lanes.some((lz) => Math.abs(lz - z) < 2);
    const side = (x0: number, z0: number, x1: number, z1: number) => {
      const vertical = x0 === x1;
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.5));
      let prev: [number, number] | null = null;
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const z = z0 + ((z1 - z0) * i) / n;
        if (vertical && gap(z)) {
          prev = null;
          continue;
        }
        posts.push({ p: [x, 0.5, z], s: [0.22, 1.0, 0.22] });
        if (prev) {
          for (const y of [0.4, 0.78]) {
            rails.push(
              vertical
                ? { p: [x, y, (prev[1] + z) / 2], s: [0.08, 0.1, Math.abs(z - prev[1])] }
                : { p: [(prev[0] + x) / 2, y, z], s: [Math.abs(x - prev[0]), 0.1, 0.08] },
            );
          }
        }
        prev = [x, z];
      }
    };
    side(f.minX, f.minZ, f.maxX, f.minZ);
    side(f.minX, f.maxZ, f.maxX, f.maxZ);
    side(f.minX, f.minZ, f.minX, f.maxZ);
    side(f.maxX, f.minZ, f.maxX, f.maxZ);
    return { posts, rails };
  }, [l]);
  return (
    <group>
      <Inst geo="box" items={posts} color="#f1ebdf" />
      <Inst geo="box" items={rails} color="#efe7d8" cast={false} />
    </group>
  );
}

type Crop = 'wheat' | 'corn' | 'cabbage' | 'pumpkin' | 'lavender';

function Fields({ l }: { l: Layout }) {
  const crops = useMemo(() => {
    const rand = rng(7);
    const f = l.fence;
    const plots: { x: number; z: number; w: number; d: number; crop: Crop }[] = [];
    const kinds: Crop[] = ['wheat', 'corn', 'cabbage', 'wheat', 'pumpkin', 'lavender'];
    const band = (x0: number, z0: number, x1: number, z1: number) => {
      const pw = 11;
      const pd = 8;
      for (let x = x0; x + pw <= x1; x += pw + 1.6) {
        for (let z = z0; z + pd <= z1; z += pd + 1.6) {
          if (l.lanes.some((lz) => lz > z - 2 && lz < z + pd + 2)) continue;
          plots.push({ x, z, w: pw, d: pd, crop: kinds[Math.floor(rand() * kinds.length)] });
        }
      }
    };
    band(f.minX - 4, f.minZ - 32, f.maxX + 4, f.minZ - 3);
    band(f.minX - 40, f.minZ - 6, f.minX - 3, f.maxZ + 18);
    band(f.maxX + 3, f.minZ - 6, f.maxX + 40, f.maxZ + 18);
    band(f.minX - 4, f.maxZ + 4, f.maxX + 4, f.maxZ + 22);

    const soil: InstanceItem[] = [];
    const out: Record<Crop, InstanceItem[]> = { wheat: [], corn: [], cabbage: [], pumpkin: [], lavender: [] };
    const tips: InstanceItem[] = [];
    for (const p of plots) {
      soil.push({ p: [p.x + p.w / 2, -0.035, p.z + p.d / 2], s: [p.w, 0.03, p.d], c: p.crop === 'wheat' ? '#a88552' : '#8f6b45' });
      for (let row = 0; row < p.d; row += 1.1) {
        const z = p.z + 0.55 + row;
        if (p.crop === 'wheat') {
          out.wheat.push({ p: [p.x + p.w / 2, 0.32, z], s: [p.w - 0.6, 0.64, 0.55], c: rand() > 0.5 ? '#e8c95a' : '#dcbb4c' });
          continue;
        }
        for (let x = p.x + 0.6; x < p.x + p.w - 0.3; x += p.crop === 'corn' ? 0.9 : 1.1) {
          const j = (rand() - 0.5) * 0.2;
          if (p.crop === 'corn') {
            const h = 1.3 + rand() * 0.5;
            out.corn.push({ p: [x + j, h / 2, z], s: [0.22, h, 0.22], c: rand() > 0.5 ? '#5d9c45' : '#6aab4f' });
            tips.push({ p: [x + j, h + 0.08, z], s: [0.14, 0.2, 0.14], c: '#e9c85a' });
          } else if (p.crop === 'cabbage') {
            out.cabbage.push({ p: [x + j, 0.22, z], s: [0.6, 0.45, 0.6], c: rand() > 0.5 ? '#7fbf5a' : '#93cc6a' });
          } else if (p.crop === 'pumpkin') {
            if (rand() > 0.45) out.pumpkin.push({ p: [x + j, 0.22, z], s: [0.62, 0.42, 0.62], c: rand() > 0.3 ? '#e8823a' : '#f0a040' });
            else out.cabbage.push({ p: [x + j, 0.1, z], s: [0.45, 0.2, 0.45], c: '#5d9c45' });
          } else {
            out.lavender.push({ p: [x + j, 0.3, z], s: [0.5, 0.6, 0.5], c: rand() > 0.5 ? '#9b7fd1' : '#8a6cc2' });
          }
        }
      }
    }
    return { soil, out, tips };
  }, [l]);
  return (
    <group>
      <Inst geo="box" items={crops.soil} cast={false} recv />
      <Inst geo="box" items={crops.out.wheat} cast={false} recv />
      <Inst geo="box" items={crops.out.corn} />
      <Inst geo="cone4" items={crops.tips} cast={false} />
      <Inst geo="ico" items={crops.out.cabbage} cast={false} />
      <Inst geo="dodeca" items={crops.out.pumpkin} />
      <Inst geo="cone6" items={crops.out.lavender} cast={false} />
    </group>
  );
}

function Trees({ l }: { l: Layout }) {
  const t = useMemo(() => {
    const rand = rng(42);
    const f = l.fence;
    const trunks: InstanceItem[] = [];
    const round: InstanceItem[] = [];
    const pines: InstanceItem[] = [];
    const inner = { minX: f.minX - 44, maxX: f.maxX + 44, minZ: f.minZ - 36, maxZ: f.maxZ + 26 };
    let placed = 0;
    for (let i = 0; i < 2000 && placed < 170; i++) {
      const x = inner.minX - 30 + rand() * (inner.maxX - inner.minX + 60);
      const z = inner.minZ - 30 + rand() * (inner.maxZ - inner.minZ + 60);
      const inside = x > inner.minX && x < inner.maxX && z > inner.minZ && z < inner.maxZ;
      if (inside || l.lanes.some((lz) => Math.abs(lz - z) < 3)) continue;
      placed++;
      const s = 0.8 + rand() * 0.9;
      trunks.push({ p: [x, 0.8 * s, z], s: [0.35 * s, 1.6 * s, 0.35 * s], c: '#7a5233' });
      if (rand() > 0.45) {
        pines.push({ p: [x, 2.3 * s, z], s: [2.2 * s, 2.4 * s, 2.2 * s], c: rand() > 0.5 ? '#3f7d4a' : '#4c8c52' });
        pines.push({ p: [x, 3.6 * s, z], s: [1.6 * s, 2.0 * s, 1.6 * s], c: '#4f9455' });
      } else {
        const c = ['#6aab4f', '#7bb85a', '#5d9c45', '#93c25e'][Math.floor(rand() * 4)];
        round.push({ p: [x, 2.6 * s, z], s: [2.6 * s, 2.4 * s, 2.6 * s], c });
      }
    }
    // A few trees inside the yard corners for shade.
    for (const [x, z] of [
      [l.yard.minX + 2, l.yard.minZ + 2],
      [l.yard.maxX - 2, l.yard.minZ + 2],
    ]) {
      trunks.push({ p: [x, 1, z], s: [0.4, 2, 0.4], c: '#7a5233' });
      round.push({ p: [x, 3.1, z], s: [3, 2.8, 3], c: '#6aab4f' });
    }
    return { trunks, round, pines };
  }, [l]);
  return (
    <group>
      <Inst geo="cyl6" items={t.trunks} />
      <Inst geo="ico" items={t.round} />
      <Inst geo="cone6" items={t.pines} />
    </group>
  );
}

const towerGeo = new THREE.CylinderGeometry(0.55, 1, 1, 6);

function Windmill({ x, z }: { x: number; z: number }) {
  const blades = useRef<THREE.Group>(null);
  useFrame((_, d) => {
    if (blades.current) blades.current.rotation.z += d * 0.6;
  });
  return (
    <group position={[x, 0, z]} rotation={[0, Math.PI / 5, 0]}>
      <mesh geometry={towerGeo} material={mat('#efe6d6')} position={[0, 4, 0]} scale={[2.6, 8, 2.6]} castShadow />
      <P geo="cone6" p={[0, 9.2, 0]} s={[3.2, 2.4, 3.2]} c="#b5432f" />
      <P p={[0, 1.1, 1.25]} s={[0.9, 1.6, 0.2]} c="#8a5a34" />
      <group ref={blades} position={[0, 8.2, 1.75]}>
        <P geo="cyl8" r={[Math.PI / 2, 0, 0]} s={[0.5, 0.5, 0.5]} c="#8a5a34" />
        {[0, 1, 2, 3].map((i) => (
          <group key={i} rotation={[0, 0, (i * Math.PI) / 2]}>
            <P p={[0, 2.6, 0]} s={[0.18, 5, 0.12]} c="#8a5a34" />
            <P p={[0.45, 2.9, 0]} s={[0.8, 3.8, 0.06]} c="#f5efe3" />
          </group>
        ))}
      </group>
    </group>
  );
}

function Silo({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <P geo="cyl12" p={[0, 5, 0]} s={[4.4, 10, 4.4]} c="#cfd6dc" />
      {[2.5, 5, 7.5].map((y) => (
        <P key={y} geo="cyl12" p={[0, y, 0]} s={[4.5, 0.15, 4.5]} c="#9fa9b3" cast={false} />
      ))}
      <P geo="ico1" p={[0, 10, 0]} s={[4.4, 2.6, 4.4]} c="#b5432f" />
      <P geo="cyl8" p={[4, 2.5, 1]} s={[3, 5, 3]} c="#b9c2ca" />
      <P geo="cone8" p={[4, 5.6, 1]} s={[3.3, 1.4, 3.3]} c="#9fa9b3" />
    </group>
  );
}

function Pond({ x, z }: { x: number; z: number }) {
  const duck = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!duck.current) return;
    const t = clock.elapsedTime * 0.25;
    duck.current.position.set(Math.cos(t) * 3.2, 0.05, Math.sin(t) * 2.2);
    duck.current.rotation.y = -t;
  });
  const rocks = useMemo<InstanceItem[]>(() => {
    const rand = rng(3);
    return Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const r = 6.3 + rand() * 0.6;
      const s = 0.5 + rand() * 0.7;
      return { p: [Math.cos(a) * r * 1.25, 0.1, Math.sin(a) * r * 0.85], s: [s, s * 0.6, s], c: rand() > 0.5 ? '#9a958c' : '#b1aca2' };
    });
  }, []);
  return (
    <group position={[x, 0, z]}>
      <P geo="cyl12" p={[0, -0.02, 0]} s={[15.5, 0.06, 10.5]} c="#6b8f4e" cast={false} recv />
      <P geo="cyl12" p={[0, 0.0, 0]} s={[15, 0.06, 10]} c={glow('#4aa3d8', 0.15, 0.25)} cast={false} recv />
      <Inst geo="dodeca" items={rocks} />
      {[
        [-3, 1.5],
        [2.5, -2],
        [4, 2.4],
      ].map(([px, pz]) => (
        <P key={`${px}`} geo="cyl8" p={[px, 0.05, pz]} s={[0.9, 0.02, 0.9]} c="#5d9c45" cast={false} />
      ))}
      <group ref={duck}>
        <P p={[0, 0.15, 0]} s={[0.35, 0.22, 0.5]} c="#f7f2e6" />
        <P p={[0, 0.35, 0.2]} s={[0.22, 0.2, 0.2]} c="#2f7d4a" />
        <P p={[0, 0.33, 0.35]} s={[0.12, 0.05, 0.12]} c="#f0a040" cast={false} />
      </group>
    </group>
  );
}

function Tractor({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, -Math.PI / 2.4, 0]}>
      <P p={[0, 1.1, 0]} s={[1.6, 0.9, 2.6]} c="#c0392b" />
      <P p={[0, 1.9, -0.5]} s={[1.5, 1.2, 1.2]} c="#c0392b" />
      <P p={[0, 2.1, -0.5]} s={[1.3, 0.8, 1.25]} c={glow('#bfe3ff', 0.1, 0.3)} cast={false} />
      <P p={[0, 2.55, -0.5]} s={[1.7, 0.12, 1.5]} c="#2b2724" />
      <P geo="cyl6" p={[0.5, 1.9, 0.9]} s={[0.16, 1.2, 0.16]} c="#3a3a3a" />
      {[-0.95, 0.95].map((sx) => (
        <group key={sx}>
          <P geo="cyl12" p={[sx, 0.85, -0.7]} r={[0, 0, Math.PI / 2]} s={[1.7, 0.5, 1.7]} c="#2b2724" />
          <P geo="cyl8" p={[sx * 1.02, 0.85, -0.7]} r={[0, 0, Math.PI / 2]} s={[0.8, 0.52, 0.8]} c="#f2c14e" cast={false} />
          <P geo="cyl12" p={[sx * 0.9, 0.5, 1.0]} r={[0, 0, Math.PI / 2]} s={[1.0, 0.4, 1.0]} c="#2b2724" />
        </group>
      ))}
    </group>
  );
}

function RoundBales({ l }: { l: Layout }) {
  const items = useMemo<InstanceItem[]>(() => {
    const rand = rng(11);
    const f = l.fence;
    return Array.from({ length: 10 }, () => {
      const side = rand() > 0.5 ? f.maxX + 2 + rand() * 6 : f.minX - 2 - rand() * 6;
      return { p: [side, 0.75, f.minZ + rand() * (f.maxZ - f.minZ)], r: [Math.PI / 2, 0, rand() * Math.PI], s: [1.5, 1.4, 1.5], c: '#e2c46b' };
    });
  }, [l]);
  return <Inst geo="cyl12" items={items} />;
}

function LampPosts({ l }: { l: Layout }) {
  const { posts, bulbs } = useMemo(() => {
    const posts: InstanceItem[] = [];
    const bulbs: InstanceItem[] = [];
    for (const z of l.lanes) {
      for (let x = l.yard.minX + 3; x < l.yard.maxX - 2; x += 14) {
        posts.push({ p: [x, 1.3, z + 2], s: [0.18, 2.6, 0.18] });
        posts.push({ p: [x, 2.72, z + 2], s: [0.5, 0.1, 0.5] });
        posts.push({ p: [x, 2.05, z + 2], s: [0.5, 0.08, 0.5] });
        bulbs.push({ p: [x, 2.38, z + 2], s: [0.36, 0.6, 0.36] });
      }
    }
    return { posts, bulbs };
  }, [l]);
  return (
    <group>
      <Inst geo="box" items={posts} color="#4a4f55" />
      <Inst geo="box" items={bulbs} material={glow('#ffd27a', 0.25, 2.4)} cast={false} />
    </group>
  );
}

interface Chick {
  x: number;
  z: number;
  tx: number;
  tz: number;
  wait: number;
}

function Chickens({ l }: { l: Layout }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const rand = useMemo(() => rng(5), []);
  const area = useMemo(() => {
    const z = l.lanes[l.lanes.length - 1];
    return { minX: l.yard.minX + 2, maxX: l.yard.maxX - 2, minZ: z - 1.5, maxZ: z + 3 };
  }, [l]);
  const chicks = useRef<Chick[]>([]);
  if (chicks.current.length === 0) {
    chicks.current = Array.from({ length: 9 }, () => {
      const x = area.minX + rand() * (area.maxX - area.minX);
      const z = area.minZ + rand() * (area.maxZ - area.minZ);
      return { x, z, tx: x, tz: z, wait: rand() * 3 };
    });
  }
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    chicks.current.forEach((c, i) => {
      const g = refs.current[i];
      if (!g) return;
      const dx = c.tx - c.x;
      const dz = c.tz - c.z;
      const dist = Math.hypot(dx, dz);
      if (c.wait > 0) {
        c.wait -= dt;
        g.rotation.x = Math.sin(c.wait * 12) > 0.3 ? 0.5 : 0; // pecking
        if (c.wait <= 0) {
          c.tx = Math.min(area.maxX, Math.max(area.minX, c.x + (rand() - 0.5) * 8));
          c.tz = Math.min(area.maxZ, Math.max(area.minZ, c.z + (rand() - 0.5) * 4));
        }
      } else if (dist < 0.1) {
        c.wait = 1 + rand() * 3;
      } else {
        const step = Math.min(dist, dt * 1.6);
        c.x += (dx / dist) * step;
        c.z += (dz / dist) * step;
        g.rotation.y = Math.atan2(dx, dz);
        g.rotation.x = 0;
      }
      g.position.set(c.x, Math.abs(Math.sin(performance.now() / 90 + i)) * (c.wait > 0 ? 0 : 0.05), c.z);
    });
  });
  return (
    <group>
      {chicks.current.map((_, i) => (
        <group key={i} ref={(g) => void (refs.current[i] = g)}>
          <P p={[0, 0.28, 0]} s={[0.32, 0.3, 0.42]} c={i % 3 === 0 ? '#b5653b' : '#f7f2e6'} />
          <P p={[0, 0.5, 0.17]} s={[0.2, 0.22, 0.2]} c={i % 3 === 0 ? '#b5653b' : '#f7f2e6'} />
          <P p={[0, 0.64, 0.17]} s={[0.05, 0.1, 0.14]} c="#d64545" cast={false} />
          <P p={[0, 0.48, 0.3]} s={[0.07, 0.05, 0.08]} c="#f0a040" cast={false} />
          <P p={[0, 0.07, 0]} s={[0.05, 0.14, 0.05]} c="#f0a040" cast={false} />
        </group>
      ))}
    </group>
  );
}

function Fireflies({ l }: { l: Layout }) {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const rand = rng(9);
    const f = l.fence;
    const n = 140;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = f.minX - 30 + rand() * (f.maxX - f.minX + 60);
      pos[i * 3 + 1] = 0.5 + rand() * 2.5;
      pos[i * 3 + 2] = f.minZ - 30 + rand() * (f.maxZ - f.minZ + 50);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [l]);
  const material = useMemo(() => new THREE.PointsMaterial({ color: '#fff3a0', size: 0.35, transparent: true, depthWrite: false }), []);
  useFrame(({ clock }) => {
    material.opacity = 0.55 + Math.sin(clock.elapsedTime * 2.2) * 0.35;
    if (ref.current) ref.current.position.y = Math.sin(clock.elapsedTime * 0.7) * 0.3;
  });
  return <points ref={ref} geometry={geo} material={material} />;
}

export function Farm({ bounds, slots, night }: { bounds: Bounds; slots: Vec2[]; night: boolean }) {
  const key = `${bounds.minX},${bounds.maxX},${bounds.minZ},${bounds.maxZ},${slots.map((s) => `${s.x}:${s.z}`).join('|')}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const l = useMemo(() => makeLayout(bounds, slots), [key]);
  const f = l.fence;
  return (
    <group>
      <Ground l={l} />
      <Fence l={l} />
      <Fields l={l} />
      <Trees l={l} />
      <RoundBales l={l} />
      <LampPosts l={l} />
      <Chickens l={l} />
      <Windmill x={f.minX - 12} z={f.minZ - 10} />
      <Silo x={f.maxX + 12} z={f.minZ - 12} />
      <Pond x={f.minX - 16} z={f.maxZ + 6} />
      <Tractor x={f.maxX + 7} z={l.lanes[l.lanes.length - 1] + 3.5} />
      {night && (
        <>
          <Stars radius={260} depth={60} count={2500} factor={6} fade speed={0.5} />
          <Fireflies l={l} />
        </>
      )}
    </group>
  );
}
