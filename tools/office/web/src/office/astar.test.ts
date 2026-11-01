import { describe, expect, it } from 'vitest';
import { findPath } from './astar';
import {
  COFFEE_SPOTS,
  DOOR,
  HOT_SEATS,
  JIRA_SPOTS,
  LEAD_SEAT,
  ROLE_SEATS,
  SERVER_SPOTS,
  WALKABLE,
  type Tile,
} from './layout';

const grid = (rows: string[]) => rows.map((r) => [...r].map((c) => c !== '#'));

describe('findPath', () => {
  it('walks around obstacles', () => {
    const g = grid(['.....', '.###.', '.....']);
    const path = findPath(g, { x: 0, y: 1 }, { x: 4, y: 1 });
    expect(path.at(-1)).toEqual({ x: 4, y: 1 });
    expect(path).toHaveLength(6); // 2 vertical steps + 4 horizontal steps
    for (const t of path) expect(g[t.y][t.x]).toBe(true);
  });

  it('moves one tile per step in 4 directions', () => {
    const g = grid(['......', '.####.', '......', '.####.', '......']);
    const path = findPath(g, { x: 0, y: 0 }, { x: 5, y: 4 });
    let prev: Tile = { x: 0, y: 0 };
    for (const t of path) {
      expect(Math.abs(t.x - prev.x) + Math.abs(t.y - prev.y)).toBe(1);
      prev = t;
    }
  });

  it('returns an empty array when there is no path or already at the goal', () => {
    const g = grid(['..#..', '..#..']);
    expect(findPath(g, { x: 0, y: 0 }, { x: 4, y: 0 })).toEqual([]);
    expect(findPath(g, { x: 1, y: 1 }, { x: 1, y: 1 })).toEqual([]);
    expect(findPath(g, { x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([]); // the goal is a wall
  });
});

describe('office floor plan', () => {
  const spots: [string, Tile][] = [
    ['Lead seat', LEAD_SEAT],
    ...Object.entries(ROLE_SEATS).map(([role, t]): [string, Tile] => [`${role} seat`, t]),
    ...HOT_SEATS.map((t, i): [string, Tile] => [`hot desk ${i}`, t]),
    ...JIRA_SPOTS.map((t, i): [string, Tile] => [`Jira ${i}`, t]),
    ...SERVER_SPOTS.map((t, i): [string, Tile] => [`server ${i}`, t]),
    ...COFFEE_SPOTS.map((t, i): [string, Tile] => [`coffee ${i}`, t]),
  ];

  it.each(spots)('%s is reachable from the door', (_name, tile) => {
    expect(WALKABLE[tile.y][tile.x]).toBe(true);
    const path = findPath(WALKABLE, DOOR, tile);
    expect(path.at(-1)).toEqual(tile);
  });
});
