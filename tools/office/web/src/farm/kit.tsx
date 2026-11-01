// Shared low-poly building blocks: one unit geometry per shape (meshes scale it), one flat-shaded material per
// color, glowing materials that follow day/night, and an instanced helper for props repeated many times.
import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];

export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl5: new THREE.CylinderGeometry(0.5, 0.5, 1, 5),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cone4: new THREE.ConeGeometry(0.5, 1, 4),
  cone6: new THREE.ConeGeometry(0.5, 1, 6),
  cone8: new THREE.ConeGeometry(0.5, 1, 8),
  ico: new THREE.IcosahedronGeometry(0.5, 0),
  ico1: new THREE.IcosahedronGeometry(0.5, 1),
  dodeca: new THREE.DodecahedronGeometry(0.5, 0),
  ring: new THREE.RingGeometry(0.42, 0.5, 24),
  plane: new THREE.PlaneGeometry(1, 1),
};
export type GeoName = keyof typeof GEO;

const mats = new Map<string, THREE.MeshLambertMaterial>();

/** Flat-shaded matte material, cached per color. */
export function mat(color: string): THREE.MeshLambertMaterial {
  let m = mats.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    mats.set(color, m);
  }
  return m;
}

interface Glow {
  mat: THREE.MeshLambertMaterial;
  day: number;
  night: number;
}
const glows = new Map<string, Glow>();
let nightNow = true;

/** A material that glows (emissive), dimmer by day and bright at night. */
export function glow(color: string, day = 0.25, night = 1.4): THREE.MeshLambertMaterial {
  const key = `${color}|${day}|${night}`;
  let g = glows.get(key);
  if (!g) {
    const m = new THREE.MeshLambertMaterial({ color, emissive: color, flatShading: true });
    m.emissiveIntensity = nightNow ? night : day;
    g = { mat: m, day, night };
    glows.set(key, g);
  }
  return g.mat;
}

export function applyNight(night: boolean): void {
  nightNow = night;
  for (const g of glows.values()) g.mat.emissiveIntensity = night ? g.night : g.day;
}

export interface PrimProps {
  p?: V3;
  s?: V3 | number;
  r?: V3;
  c: string | THREE.Material;
  geo?: GeoName;
  cast?: boolean;
  recv?: boolean;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
}

/** One primitive: unit geometry scaled to size, at a position. */
export function P({ p, s, r, c, geo = 'box', cast = true, recv = false, onClick }: PrimProps) {
  return (
    <mesh
      geometry={GEO[geo]}
      material={typeof c === 'string' ? mat(c) : c}
      position={p}
      scale={s}
      rotation={r}
      castShadow={cast}
      receiveShadow={recv}
      onClick={onClick}
    />
  );
}

export interface InstanceItem {
  p: V3;
  s?: V3 | number;
  r?: V3;
  c?: string;
}

const instMat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });

/** Many copies of one shape in a single draw call; each copy has its own transform and color. */
export function Inst({
  geo,
  items,
  color,
  material,
  cast = true,
  recv = false,
}: {
  geo: GeoName;
  items: InstanceItem[];
  color?: string;
  material?: THREE.Material;
  cast?: boolean;
  recv?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const m = material ?? (color ? mat(color) : instMat);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach((it, i) => {
      o.position.set(...it.p);
      if (typeof it.s === 'number') o.scale.setScalar(it.s);
      else if (it.s) o.scale.set(...it.s);
      else o.scale.setScalar(1);
      if (it.r) o.rotation.set(...it.r);
      else o.rotation.set(0, 0, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      if (!color && !material) mesh.setColorAt(i, col.set(it.c ?? '#ffffff'));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items, color, material]);
  return (
    <instancedMesh
      key={items.length}
      ref={ref}
      args={[GEO[geo], m, items.length]}
      castShadow={cast}
      receiveShadow={recv}
      frustumCulled={false}
    />
  );
}

/** Deterministic pseudo-random numbers (mulberry32), so the farm looks the same on every load. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function useSeeded<T>(seed: number, build: (rand: () => number) => T, deps: unknown[] = []): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => build(rng(seed)), [seed, ...deps]);
}

/**
 * Static scenery: after mounting, every plain mesh inside is merged with the others that share its material
 * (and shadow flags) into one mesh, and the originals are hidden. Hundreds of draw calls become a few dozen.
 * Only for things that never change after mount; instanced meshes inside are left as they are.
 */
export function Bake({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const [merged, setMerged] = useState<THREE.Mesh[]>([]);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.updateWorldMatrix(true, true);
    const inv = g.matrixWorld.clone().invert();
    const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geos: THREE.BufferGeometry[] }>();
    const sources: THREE.Mesh[] = [];
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || Array.isArray(o.material)) return;
      const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()) as THREE.BufferGeometry;
      for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}`;
      const b = buckets.get(key) ?? { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, geos: [] as THREE.BufferGeometry[] };
      b.geos.push(geo);
      buckets.set(key, b);
      sources.push(o);
    });
    const out: THREE.Mesh[] = [];
    for (const b of buckets.values()) {
      const geo = mergeGeometries(b.geos, false);
      b.geos.forEach((x) => x.dispose());
      if (!geo) continue;
      const m = new THREE.Mesh(geo, b.mat);
      m.castShadow = b.cast;
      m.receiveShadow = b.recv;
      out.push(m);
    }
    for (const o of sources) o.visible = false;
    setMerged(out);
    return () => {
      out.forEach((m) => m.geometry.dispose());
      for (const o of sources) o.visible = true;
    };
  }, []);
  return (
    <group ref={ref}>
      {children}
      {merged.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}
