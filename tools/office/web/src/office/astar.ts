import type { Tile } from './layout';

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Min-heap keyed by f-score, storing cell indexes. */
class MinHeap {
  private items: number[] = [];
  private scores: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, score: number): void {
    this.items.push(item);
    this.scores.push(score);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.scores[parent] <= this.scores[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop() as number;
    const lastScore = this.scores.pop() as number;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.scores[0] = lastScore;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.scores[l] < this.scores[m]) m = l;
        if (r < this.items.length && this.scores[r] < this.scores[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.scores[a], this.scores[b]] = [this.scores[b], this.scores[a]];
  }
}

/**
 * 4-directional A* on a grid. Returns the tiles to walk through (excluding the start, including the goal);
 * an empty array when already at the goal or when there is no path. The start tile need not be walkable
 * (e.g. standing in the doorway).
 */
export function findPath(walkable: boolean[][], start: Tile, goal: Tile): Tile[] {
  const rows = walkable.length;
  const cols = rows > 0 ? walkable[0].length : 0;
  const inside = (t: Tile) => t.x >= 0 && t.y >= 0 && t.x < cols && t.y < rows;
  if (!inside(start) || !inside(goal) || !walkable[goal.y][goal.x]) return [];
  if (start.x === goal.x && start.y === goal.y) return [];

  const idx = (x: number, y: number) => y * cols + x;
  const h = (x: number, y: number) => Math.abs(x - goal.x) + Math.abs(y - goal.y);
  const g = new Float64Array(rows * cols).fill(Infinity);
  const cameFrom = new Int32Array(rows * cols).fill(-1);
  const closed = new Uint8Array(rows * cols);
  const startIdx = idx(start.x, start.y);
  const goalIdx = idx(goal.x, goal.y);

  const open = new MinHeap();
  g[startIdx] = 0;
  open.push(startIdx, h(start.x, start.y));

  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) break;
    const cx = cur % cols;
    const cy = (cur - cx) / cols;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !walkable[ny][nx]) continue;
      const ni = idx(nx, ny);
      if (closed[ni]) continue;
      const ng = g[cur] + 1;
      if (ng < g[ni]) {
        g[ni] = ng;
        cameFrom[ni] = cur;
        open.push(ni, ng + h(nx, ny));
      }
    }
  }

  if (cameFrom[goalIdx] === -1) return [];
  const path: Tile[] = [];
  for (let cur = goalIdx; cur !== startIdx; cur = cameFrom[cur]) {
    const x = cur % cols;
    path.push({ x, y: (cur - x) / cols });
  }
  return path.reverse();
}
