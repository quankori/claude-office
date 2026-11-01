// Office floor plan: 32×20 tiles of 16px. Tile coordinates: x to the right, y downwards.
//
//  y0-1   wall (Jira board x2-6, windows)                 server racks x26-29 (y2-3)
//  y2-5   Lead's rug: desk x14-17 (y4), "Awaiting approval" desk x19-20 (y4)
//  y7-8   chairs/desks: ticket-analyst · backend-go · db-reader
//  y11-12 chairs/desks: qa-automation · frontend-react · compat-reviewer
//  y15-16 hot desk (6 seats) x3-14              coffee machine x28-29 (y15), standing spots x24-27
//  y19    wall, door x15-16

export const TILE = 16;
export const COLS = 32;
export const ROWS = 20;

export interface Tile {
  x: number;
  y: number;
}

export const DOOR: Tile = { x: 15, y: 19 };
export const LEAD_SEAT: Tile = { x: 15, y: 3 };

export const ROLE_SEATS: Record<string, Tile> = {
  'ticket-analyst': { x: 5, y: 7 },
  'backend-go': { x: 14, y: 7 },
  'db-reader': { x: 23, y: 7 },
  'qa-automation': { x: 5, y: 11 },
  'frontend-react': { x: 14, y: 11 },
  'compat-reviewer': { x: 23, y: 11 },
};

export const HOT_SEATS: Tile[] = [4, 6, 8, 10, 12, 14].map((x) => ({ x, y: 15 }));
export const JIRA_SPOTS: Tile[] = [3, 4, 5, 6].map((x) => ({ x, y: 2 }));
export const SERVER_SPOTS: Tile[] = [26, 27, 28, 29].map((x) => ({ x, y: 4 }));
export const COFFEE_SPOTS: Tile[] = [
  { x: 27, y: 16 },
  { x: 26, y: 16 },
  { x: 25, y: 16 },
  { x: 24, y: 16 },
  { x: 27, y: 17 },
  { x: 26, y: 17 },
  { x: 25, y: 17 },
  { x: 24, y: 17 },
];

export type FurnitureKind = 'desk' | 'leadDesk' | 'approvalDesk' | 'bench' | 'rack' | 'counter' | 'plant';

export interface Furniture {
  kind: FurnitureKind;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const APPROVAL_DESK: Furniture = { kind: 'approvalDesk', x: 19, y: 4, w: 2, h: 1 };
export const COFFEE_COUNTER: Furniture = { kind: 'counter', x: 28, y: 15, w: 2, h: 1 };

export const FURNITURE: Furniture[] = [
  { kind: 'leadDesk', x: 14, y: 4, w: 4, h: 1 },
  APPROVAL_DESK,
  ...[26, 27, 28, 29].map((x): Furniture => ({ kind: 'rack', x, y: 2, w: 1, h: 2 })),
  ...Object.values(ROLE_SEATS).map((s): Furniture => ({ kind: 'desk', x: s.x - 1, y: s.y + 1, w: 3, h: 1 })),
  { kind: 'bench', x: 3, y: 16, w: 12, h: 1 },
  COFFEE_COUNTER,
  { kind: 'plant', x: 1, y: 2, w: 1, h: 1 },
  { kind: 'plant', x: 30, y: 6, w: 1, h: 1 },
  { kind: 'plant', x: 1, y: 18, w: 1, h: 1 },
  { kind: 'plant', x: 30, y: 18, w: 1, h: 1 },
];

/** A seat with a monitor: the monitor sits on the desk, one tile left of the chair. */
export interface Workstation {
  seat: Tile;
  monitor: Tile;
}

export const WORKSTATIONS: Workstation[] = [
  { seat: LEAD_SEAT, monitor: { x: LEAD_SEAT.x - 1, y: LEAD_SEAT.y + 1 } },
  ...Object.values(ROLE_SEATS).map((seat) => ({ seat, monitor: { x: seat.x - 1, y: seat.y + 1 } })),
  ...HOT_SEATS.map((seat) => ({ seat, monitor: { x: seat.x - 1, y: seat.y + 1 } })),
];

export const DESK_LABELS: { text: string; x: number; y: number }[] = [
  { text: 'Lead', x: 16, y: 5 },
  { text: 'Approvals', x: 20, y: 5 },
  { text: 'Ticket analyst', x: 5.5, y: 9 },
  { text: 'Backend Go', x: 14.5, y: 9 },
  { text: 'DB reader', x: 23.5, y: 9 },
  { text: 'QA automation', x: 5.5, y: 13 },
  { text: 'Frontend React', x: 14.5, y: 13 },
  { text: 'Compat reviewer', x: 23.5, y: 13 },
  { text: 'Hot desk', x: 9, y: 17 },
  { text: 'Coffee', x: 26, y: 18 },
];

export function isWall(x: number, y: number): boolean {
  if (x <= 0 || x >= COLS - 1 || y <= 1) return true;
  return y >= ROWS - 1 && x !== 15 && x !== 16;
}

function buildWalkable(): boolean[][] {
  const grid = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, (_, x) => !isWall(x, y)));
  for (const f of FURNITURE) {
    for (let y = f.y; y < f.y + f.h; y++) {
      for (let x = f.x; x < f.x + f.w; x++) {
        grid[y][x] = false;
      }
    }
  }
  return grid;
}

export const WALKABLE: boolean[][] = buildWalkable();

export function sameTile(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}
