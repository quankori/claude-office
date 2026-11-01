import { describe, expect, it } from 'vitest';
import type { SessionView } from '../types';
import { angleDelta, barnBounds, barnSessions, barnSlots, gridColumns, MAX_BARNS, tileToLocal } from './world';

function session(id: string, minute: number, ended = false): SessionView {
  const t = new Date(Date.UTC(2026, 10, 1, 8, minute)).toISOString();
  return { id, project: 'p', cwd: '/w', firstSeen: t, lastSeen: t, ended };
}

describe('tileToLocal', () => {
  it('centers the barn on its origin', () => {
    expect(tileToLocal({ x: 0, y: 0 })).toEqual({ x: -15.5, z: -9.5 });
    expect(tileToLocal({ x: 31, y: 19 })).toEqual({ x: 15.5, z: 9.5 });
  });
});

describe('barnSessions', () => {
  it('orders by first seen, ended sessions keep their place', () => {
    const out = barnSessions([session('b', 2, true), session('a', 1), session('c', 3)]);
    expect(out.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps only the newest barns', () => {
    const many = Array.from({ length: MAX_BARNS + 3 }, (_, i) => session(`s${i}`, i));
    const out = barnSessions(many);
    expect(out).toHaveLength(MAX_BARNS);
    expect(out[0].id).toBe('s3');
  });
});

describe('barnSlots', () => {
  it('uses a row for up to three barns, then a square-ish grid', () => {
    expect([1, 2, 3, 4, 5, 9, 10].map(gridColumns)).toEqual([1, 2, 3, 2, 3, 3, 4]);
  });

  it('places one barn at the origin and spreads the others symmetrically', () => {
    expect(barnSlots(['a']).get('a')).toEqual({ x: 0, z: 0 });
    const two = barnSlots(['a', 'b']);
    expect(two.get('a')!.x).toBe(-two.get('b')!.x);
    expect(two.get('a')!.z).toBe(0);
  });

  it('never overlaps barns', () => {
    const slots = [...barnSlots(['a', 'b', 'c', 'd', 'e']).values()];
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const apart = Math.abs(slots[i].x - slots[j].x) >= 32 || Math.abs(slots[i].z - slots[j].z) >= 20;
        expect(apart).toBe(true);
      }
    }
  });

  it('bounds cover every barn', () => {
    const b = barnBounds(barnSlots(['a', 'b']));
    expect(b.maxX - b.minX).toBeGreaterThan(64);
    expect(b.maxZ - b.minZ).toBe(20);
  });
});

describe('angleDelta', () => {
  it('turns the short way round', () => {
    expect(angleDelta(0.1, -0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
  });
});
