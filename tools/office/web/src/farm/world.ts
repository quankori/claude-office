// Where things are on the farm. One barn per Claude Code session, laid out on a grid; inside a barn the
// office floor plan of ../office/layout.ts is used as is (1 tile = 1 world unit, x → east, y → south).
import { COLS, ROWS, type Tile } from '../office/layout';
import type { SessionView } from '../types';

export const MAX_BARNS = 12;
export const BARN_W = COLS; // 32
export const BARN_D = ROWS; // 20
const GAP_X = 14;
const GAP_Z = 16;

export interface Vec2 {
  x: number;
  z: number;
}

/** Barn-local position of a tile center (the barn is centered on its origin). */
export function tileToLocal(t: Tile): Vec2 {
  return { x: t.x + 0.5 - BARN_W / 2, z: t.y + 0.5 - BARN_D / 2 };
}

/** Sessions that get a barn: the newest MAX_BARNS, oldest first so a barn keeps its place. */
export function barnSessions(sessions: SessionView[]): SessionView[] {
  const sorted = [...sessions].sort((a, b) => Date.parse(a.firstSeen) - Date.parse(b.firstSeen) || a.id.localeCompare(b.id));
  return sorted.slice(Math.max(0, sorted.length - MAX_BARNS));
}

export function gridColumns(n: number): number {
  if (n <= 3) return Math.max(1, n);
  return Math.ceil(Math.sqrt(n));
}

/** World center of every barn, in a grid centered on the origin. */
export function barnSlots(ids: string[]): Map<string, Vec2> {
  const cols = gridColumns(ids.length);
  const rows = Math.max(1, Math.ceil(ids.length / cols));
  const stepX = BARN_W + GAP_X;
  const stepZ = BARN_D + GAP_Z;
  const out = new Map<string, Vec2>();
  ids.forEach((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.set(id, { x: (col - (cols - 1) / 2) * stepX, z: (row - (rows - 1) / 2) * stepZ });
  });
  return out;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** The area covered by the barns (at least one barn's size, so an empty farm still has a yard). */
export function barnBounds(slots: Map<string, Vec2>): Bounds {
  const centers = slots.size > 0 ? [...slots.values()] : [{ x: 0, z: 0 }];
  return {
    minX: Math.min(...centers.map((c) => c.x)) - BARN_W / 2,
    maxX: Math.max(...centers.map((c) => c.x)) + BARN_W / 2,
    minZ: Math.min(...centers.map((c) => c.z)) - BARN_D / 2,
    maxZ: Math.max(...centers.map((c) => c.z)) + BARN_D / 2,
  };
}

/** Which way a cow faces (radians around +y; 0 = +z, toward the camera side) at each kind of place. */
export const FACING = {
  seat: 0,
  jira: Math.PI,
  server: Math.PI,
  coffee: Math.PI / 2,
} as const;

/** Shortest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
