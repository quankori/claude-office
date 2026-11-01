// Pixel art drawn with Canvas 2D, then turned into PixiJS textures ("nearest" scaling).
// No external asset files; every color and shape here belongs to this project.
import { Texture } from 'pixi.js';
import { COLS, ROWS, TILE, type FurnitureKind } from './layout';
import type { Screen } from './mapping';
import { paletteFor, type RolePalette } from './palette';

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function rect(ctx: Ctx, color: string, x: number, y: number, w = 1, h = 1): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

const cache = new Map<string, Texture>();

function cached(key: string, w: number, h: number, draw: (ctx: Ctx) => void): Texture {
  let tex = cache.get(key);
  if (!tex) {
    const [c, ctx] = makeCanvas(w, h);
    draw(ctx);
    tex = Texture.from(c);
    tex.source.scaleMode = 'nearest';
    cache.set(key, tex);
  }
  return tex;
}

/** Seeded pseudo-random generator, so patterns look the same on every draw. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- background

export function backgroundTexture(): Texture {
  const W = COLS * TILE;
  const H = ROWS * TILE;
  return cached('bg', W, H, (ctx) => {
    rect(ctx, '#2a2636', 0, 0, W, H);

    // Wooden floor: 4px planks with staggered seams.
    for (let y = 2 * TILE; y < (ROWS - 1) * TILE; y += 4) {
      const row = y / 4;
      rect(ctx, row % 2 ? '#cdb28a' : '#c8ac83', TILE, y, W - 2 * TILE, 4);
      rect(ctx, '#b89c76', TILE, y + 3, W - 2 * TILE, 1);
      for (let x = TILE + ((row * 11) % 24); x < W - TILE; x += 24) rect(ctx, '#b3976f', x, y, 1, 3);
    }

    // The Lead's rug.
    rect(ctx, '#5e3346', 11 * TILE, 2 * TILE, 10 * TILE, 4 * TILE);
    rect(ctx, '#7a4560', 11 * TILE + 2, 2 * TILE + 2, 10 * TILE - 4, 4 * TILE - 4);
    for (let x = 11 * TILE + 6; x < 21 * TILE - 4; x += 8) {
      for (let y = 2 * TILE + 6; y < 6 * TILE - 4; y += 8) rect(ctx, '#8a5470', x, y, 2, 2);
    }

    // Coffee corner rug.
    rect(ctx, '#3f6157', 23 * TILE + 4, 15 * TILE + 6, 5 * TILE, 3 * TILE - 6);
    rect(ctx, '#4b7166', 23 * TILE + 6, 15 * TILE + 8, 5 * TILE - 4, 3 * TILE - 10);

    // Top wall: face, top edge, baseboard.
    rect(ctx, '#e3dacb', TILE, 0, W - 2 * TILE, 2 * TILE);
    rect(ctx, '#d2c7b5', TILE, 2 * TILE - 6, W - 2 * TILE, 3);
    rect(ctx, '#8a7563', TILE, 2 * TILE - 3, W - 2 * TILE, 3);
    rect(ctx, '#4a4458', 0, 0, W, 3);

    // Windows.
    for (const tx of [9, 22]) {
      const x = tx * TILE - 12;
      const y = 6;
      const w = 40;
      const h = 18;
      rect(ctx, '#6c6478', x - 2, y - 2, w + 4, h + 4);
      rect(ctx, '#9fd3e6', x, y, w, h);
      rect(ctx, '#c4e7f2', x + 2, y + 2, 6, 2);
      rect(ctx, '#c4e7f2', x + 2, y + 4, 2, 4);
      rect(ctx, '#6c6478', x + w / 2 - 1, y, 2, h);
      rect(ctx, '#6c6478', x, y + h / 2 - 1, w, 2);
    }

    drawJiraBoard(ctx, 2 * TILE + 2, 4, 5 * TILE - 4, 22);

    // Wall clock.
    rect(ctx, '#4a4458', 16 * TILE - 5, 8, 10, 10);
    rect(ctx, '#f4f1ea', 16 * TILE - 4, 9, 8, 8);
    rect(ctx, '#2b2b3a', 16 * TILE - 1, 10, 1, 4);
    rect(ctx, '#2b2b3a', 16 * TILE, 13, 3, 1);

    // Side walls and bottom wall.
    rect(ctx, '#4a4458', 0, 0, TILE, H);
    rect(ctx, '#5d566c', TILE - 3, 2 * TILE, 3, H - 3 * TILE);
    rect(ctx, '#4a4458', W - TILE, 0, TILE, H);
    rect(ctx, '#5d566c', W - TILE, 2 * TILE, 3, H - 3 * TILE);
    rect(ctx, '#4a4458', 0, H - TILE, W, TILE);

    // Entrance door + doormat.
    rect(ctx, '#c8ac83', 15 * TILE, H - TILE, 2 * TILE, TILE);
    rect(ctx, '#7a5f48', 15 * TILE + 3, H - TILE + 2, 2 * TILE - 6, TILE - 4);
    for (let x = 15 * TILE + 5; x < 17 * TILE - 4; x += 4) rect(ctx, '#6a5140', x, H - TILE + 4, 2, TILE - 8);
    rect(ctx, '#6c6478', 15 * TILE - 2, H - TILE, 2, TILE);
    rect(ctx, '#6c6478', 17 * TILE, H - TILE, 2, TILE);
  });
}

function drawJiraBoard(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  rect(ctx, '#7b6f62', x - 2, y - 2, w + 4, h + 4);
  rect(ctx, '#f4f1ea', x, y, w, h);
  const colW = Math.floor(w / 3);
  const heads = ['#9aa5b8', '#e0b23a', '#4caf6a'];
  heads.forEach((color, i) => {
    rect(ctx, color, x + i * colW + 1, y + 1, colW - 2, 3);
    if (i > 0) rect(ctx, '#d9d3c6', x + i * colW, y, 1, h);
  });
  const stickies = ['#f6e27a', '#f2a0b6', '#9cc7f0', '#a6dc8c'];
  const r = rng(7);
  for (let col = 0; col < 3; col++) {
    const count = col === 2 ? 2 : 3;
    for (let j = 0; j < count; j++) {
      const sx = x + col * colW + 2 + Math.floor(r() * (colW - 11));
      const sy = y + 6 + j * 5;
      rect(ctx, stickies[Math.floor(r() * stickies.length)], sx, sy, 7, 4);
      rect(ctx, '#00000033', sx, sy + 3, 7, 1);
    }
  }
}

// ---------------------------------------------------------------- furniture

interface Wood {
  top: string;
  light: string;
  front: string;
  dark: string;
}

const WOOD: Record<'desk' | 'leadDesk' | 'approvalDesk' | 'bench', Wood> = {
  desk: { top: '#b07f50', light: '#c79565', front: '#7d5636', dark: '#5f4129' },
  leadDesk: { top: '#86593b', light: '#9d6c4a', front: '#5e3d27', dark: '#452c1b' },
  approvalDesk: { top: '#a7845c', light: '#bd9a70', front: '#76593c', dark: '#59422c' },
  bench: { top: '#b8946a', light: '#ccaa80', front: '#86684a', dark: '#6a5139' },
};

/** Desks are 20px tall: 8px top + 12px front; drawn at y = row*16 - 4 so they hide a seated character's legs. */
export function deskTexture(kind: FurnitureKind, wTiles: number): Texture {
  const w = wTiles * TILE;
  return cached(`desk|${kind}|${w}`, w, 20, (ctx) => {
    const wood = WOOD[kind as keyof typeof WOOD] ?? WOOD.desk;
    rect(ctx, wood.top, 0, 0, w, 8);
    rect(ctx, wood.light, 0, 0, w, 1);
    rect(ctx, wood.dark, 0, 7, w, 1);
    rect(ctx, wood.front, 0, 8, w, 10);
    rect(ctx, wood.dark, 0, 8, 2, 12);
    rect(ctx, wood.dark, w - 2, 8, 2, 12);
    rect(ctx, 'rgba(0,0,0,0.18)', 2, 18, w - 4, 2);

    if (kind === 'desk') {
      rect(ctx, '#3b3d4a', 18, 3, 12, 3); // keyboard
      for (let x = 19; x < 29; x += 2) rect(ctx, '#6b6e80', x, 4, 1, 1);
      rect(ctx, '#efe9dc', 36, 2, 6, 4); // paper
      rect(ctx, '#e8e8e8', 43, 2, 3, 3); // mug
      for (let x = 6; x < w - 6; x += 16) rect(ctx, wood.dark, x, 12, 6, 1); // drawers
    } else if (kind === 'leadDesk') {
      rect(ctx, '#3b3d4a', 26, 3, 12, 3);
      rect(ctx, '#d8c27a', 24, 11, 16, 4); // name plate
      rect(ctx, '#b49d55', 24, 14, 16, 1);
      rect(ctx, '#e8d47a', 54, 1, 6, 3); // desk lamp
      rect(ctx, '#6b6e80', 56, 4, 2, 3);
    } else if (kind === 'approvalDesk') {
      rect(ctx, '#5a5f73', 4, 1, 24, 6); // document tray
      rect(ctx, '#6e748a', 5, 2, 22, 4);
      rect(ctx, '#e5484d', 12, 11, 8, 3); // red label
    } else if (kind === 'bench') {
      for (let x = 22; x < w; x += 32) {
        rect(ctx, '#3b3d4a', x, 3, 10, 3);
      }
    }
  });
}

export function rackTexture(frame: number): Texture {
  const f = frame % 3;
  return cached(`rack|${f}`, 16, 32, (ctx) => {
    rect(ctx, '#2d3142', 1, 0, 14, 32);
    rect(ctx, '#3b4157', 1, 0, 14, 2);
    rect(ctx, '#1f222d', 1, 30, 14, 2);
    rect(ctx, '#1f222d', 1, 0, 1, 32);
    for (let i = 0; i < 5; i++) {
      const y = 4 + i * 5;
      rect(ctx, '#22252f', 3, y, 10, 4);
      rect(ctx, '#363b4f', 4, y + 1, 5, 1);
      rect(ctx, '#363b4f', 4, y + 2, 5, 1);
      const phase = (i + f) % 3;
      rect(ctx, phase === 0 ? '#4ade80' : '#1e5a35', 10, y + 1);
      rect(ctx, phase === 1 ? '#fbbf24' : '#5a4513', 11, y + 2);
      rect(ctx, phase === 2 ? '#60a5fa' : '#1e3a5f', 11, y + 1);
    }
  });
}

/** Coffee counter 32×28: the machine stands 12px above the counter top. */
export function counterTexture(): Texture {
  return cached('counter', 32, 28, (ctx) => {
    rect(ctx, '#8794a6', 0, 12, 32, 4);
    rect(ctx, '#a3afc0', 0, 12, 32, 1);
    rect(ctx, '#5f6b7a', 0, 16, 32, 10);
    rect(ctx, '#4b5563', 0, 16, 2, 12);
    rect(ctx, '#4b5563', 30, 16, 2, 12);
    rect(ctx, 'rgba(0,0,0,0.18)', 2, 26, 28, 2);
    // coffee machine
    rect(ctx, '#3a3d4c', 14, 0, 14, 13);
    rect(ctx, '#4c5063', 14, 0, 14, 2);
    rect(ctx, '#2a2c38', 16, 3, 10, 4);
    rect(ctx, '#e5484d', 24, 4);
    rect(ctx, '#4ade80', 22, 4);
    rect(ctx, '#1f2029', 19, 7, 3, 2);
    rect(ctx, '#e8e8e8', 18, 9, 5, 3);
    rect(ctx, '#6b4226', 18, 9, 5, 1);
    // mugs on the counter
    rect(ctx, '#e8e8e8', 3, 9, 4, 3);
    rect(ctx, '#d65252', 8, 9, 4, 3);
  });
}

export function steamTexture(frame: number): Texture {
  const f = frame % 3;
  return cached(`steam|${f}`, 8, 8, (ctx) => {
    const c = 'rgba(236,238,242,0.85)';
    const pts: [number, number][][] = [
      [[3, 6], [4, 4], [3, 2], [4, 0]],
      [[4, 6], [3, 4], [4, 2], [3, 1]],
      [[3, 5], [4, 3], [5, 1], [3, 0]],
    ];
    for (const [x, y] of pts[f]) rect(ctx, c, x, y, 1, 2);
  });
}

export function plantTexture(): Texture {
  return cached('plant', 14, 20, (ctx) => {
    rect(ctx, '#3e8e4f', 2, 3, 10, 10);
    rect(ctx, '#5fb06e', 4, 0, 6, 5);
    rect(ctx, '#5fb06e', 0, 6, 4, 4);
    rect(ctx, '#5fb06e', 10, 5, 4, 5);
    rect(ctx, '#2f7040', 6, 8, 2, 5);
    rect(ctx, '#c9762a', 2, 13, 10, 2);
    rect(ctx, '#b5651d', 3, 15, 8, 5);
  });
}

export function chairTexture(): Texture {
  return cached('chair', 12, 12, (ctx) => {
    rect(ctx, '#454a5e', 1, 0, 10, 8);
    rect(ctx, '#5a607a', 1, 0, 10, 1);
    rect(ctx, '#5a607a', 0, 8, 12, 3);
    rect(ctx, '#2f3240', 5, 11, 2, 1);
  });
}

/** Monitor 14×12 (bezel + stand); the screen content is a separate 12×7 sprite at (1,1). */
export function monitorTexture(): Texture {
  return cached('monitor', 14, 12, (ctx) => {
    rect(ctx, '#2b2e3b', 0, 0, 14, 9);
    rect(ctx, '#3a3d4c', 6, 9, 2, 2);
    rect(ctx, '#3a3d4c', 4, 11, 6, 1);
  });
}

const CODE_COLORS = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#f7768e'];

export function screenTexture(screen: Screen, frame: number): Texture {
  const f = screen === 'code' || screen === 'terminal' ? frame % 4 : 0;
  return cached(`screen|${screen}|${f}`, 12, 7, (ctx) => {
    switch (screen) {
      case 'off':
        rect(ctx, '#141a26', 0, 0, 12, 7);
        rect(ctx, '#222b3d', 1, 1, 2, 1);
        break;
      case 'dim':
        rect(ctx, '#1d2638', 0, 0, 12, 7);
        rect(ctx, '#2c3953', 1, 1, 4, 1);
        rect(ctx, '#2c3953', 1, 3, 6, 1);
        break;
      case 'code':
        rect(ctx, '#1e2030', 0, 0, 12, 7);
        for (let r = 0; r < 3; r++) {
          const line = (r + f) % 5;
          const indent = (line * 2) % 4;
          rect(ctx, CODE_COLORS[line], 1 + indent, 1 + r * 2, Math.min(3 + ((line * 7) % 6), 10 - indent), 1);
        }
        break;
      case 'terminal':
        rect(ctx, '#0b0f0b', 0, 0, 12, 7);
        for (let r = 0; r < 2; r++) {
          const line = (r + f) % 5;
          rect(ctx, '#4ade80', 1, 1 + r * 2, 2 + ((line * 5) % 8), 1);
        }
        rect(ctx, '#86efac', 1, 5, 2, 1);
        if (f % 2 === 0) rect(ctx, '#86efac', 4, 5, 1, 1);
        break;
      case 'doc':
        rect(ctx, '#e9e6da', 0, 0, 12, 7);
        rect(ctx, '#9a978c', 1, 1, 8, 1);
        rect(ctx, '#9a978c', 1, 3, 10, 1);
        rect(ctx, '#9a978c', 1, 5, 6, 1);
        break;
    }
  });
}

export function docTexture(): Texture {
  return cached('doc', 10, 12, (ctx) => {
    rect(ctx, '#c9c2b0', 0, 0, 10, 12);
    rect(ctx, '#f7f4ea', 1, 1, 8, 10);
    for (const y of [3, 5, 7]) rect(ctx, '#a39d8f', 2, y, 5, 1);
    rect(ctx, '#d64545', 6, 9, 3, 2);
  });
}

export type BubbleKind = 'alert' | 'talk' | 'think';

export function bubbleTexture(kind: BubbleKind, frame: number): Texture {
  const f = frame % 2;
  const sizes: Record<BubbleKind, [number, number]> = { alert: [11, 11], talk: [13, 10], think: [9, 7] };
  const [w, h] = sizes[kind];
  return cached(`bubble|${kind}|${f}`, w, h, (ctx) => {
    if (kind === 'think') {
      rect(ctx, '#d8dbe8', 1, 0, 7, 5);
      rect(ctx, '#d8dbe8', 0, 1, 9, 3);
      for (const x of [2, 4, 6]) rect(ctx, '#6b7085', x, 2);
      rect(ctx, '#d8dbe8', 2, 6);
      return;
    }
    const border = '#2b2b3a';
    const fill = kind === 'alert' && f === 1 ? '#ffe066' : '#ffffff';
    const bh = h - 3; // bubble body; the rest is the tail
    rect(ctx, border, 1, 0, w - 2, 1);
    rect(ctx, border, 0, 1, 1, bh - 1);
    rect(ctx, border, w - 1, 1, 1, bh - 1);
    rect(ctx, border, 1, bh, w - 2, 1);
    rect(ctx, fill, 1, 1, w - 2, bh - 1);
    const cx = Math.floor(w / 2);
    rect(ctx, fill, cx - 1, bh, 3, 1);
    rect(ctx, border, cx - 1, bh + 1);
    rect(ctx, border, cx + 1, bh + 1);
    rect(ctx, fill, cx, bh + 1);
    rect(ctx, border, cx, bh + 2);
    if (kind === 'alert') {
      rect(ctx, '#e5484d', cx, 2, 1, 3);
      rect(ctx, '#e5484d', cx, 6);
    } else {
      for (const x of [3, 6, 9]) rect(ctx, border, x, 3);
    }
  });
}

export function ringTexture(): Texture {
  return cached('ring', 14, 5, (ctx) => {
    const c = '#ffd166';
    rect(ctx, c, 4, 0, 6, 1);
    rect(ctx, c, 1, 1, 3, 1);
    rect(ctx, c, 10, 1, 3, 1);
    rect(ctx, c, 0, 2, 1, 1);
    rect(ctx, c, 13, 2, 1, 1);
    rect(ctx, c, 1, 3, 3, 1);
    rect(ctx, c, 10, 3, 3, 1);
    rect(ctx, c, 4, 4, 6, 1);
  });
}

// ---------------------------------------------------------------- characters 16×24

export type Facing = 'down' | 'up' | 'side';
export type Arms = 'down' | 'type1' | 'type2' | 'paper' | 'raise' | 'pointUp' | 'mug1' | 'mug2';

export interface Frame {
  facing: Facing;
  legs: 0 | 1 | 2;
  arms: Arms;
  blink: boolean;
}

const SKIN = '#f1c7a0';
const SKIN_SHADE = '#d8a57f';
const EYE = '#2b2b3a';
const MOUTH = '#c98a76';
const PANTS = '#3b3f58';
const SHOES = '#23242e';
const BELT = '#2a2d3d';
const SHADOW = 'rgba(0,0,0,0.22)';
const MUG = '#e8e8e8';
const COFFEE = '#6b4226';

export function characterTexture(role: string, f: Frame): Texture {
  const key = `char|${role}|${f.facing}|${f.legs}|${f.arms}|${f.blink ? 1 : 0}`;
  return cached(key, 16, 24, (ctx) => drawCharacter(ctx, paletteFor(role), f));
}

function drawCharacter(ctx: Ctx, p: RolePalette, f: Frame): void {
  rect(ctx, SHADOW, 4, 22, 8, 2);
  if (f.facing === 'side') {
    drawSide(ctx, p, f);
    return;
  }
  // legs
  const liftL = f.legs === 1 ? 1 : 0;
  const liftR = f.legs === 2 ? 1 : 0;
  rect(ctx, PANTS, 5, 17, 3, 4 - liftL);
  rect(ctx, SHOES, 5, 21 - liftL, 3, 1);
  rect(ctx, PANTS, 8, 17, 3, 4 - liftR);
  rect(ctx, SHOES, 8, 21 - liftR, 3, 1);
  // body
  rect(ctx, p.shirt, 4, 11, 8, 5);
  rect(ctx, p.shirtDark, 4, 11, 1, 5);
  rect(ctx, p.shirtDark, 11, 11, 1, 5);
  rect(ctx, BELT, 4, 16, 8, 1);
  if (f.facing === 'down') {
    if (p.tie) {
      rect(ctx, '#f4f4f4', 6, 11);
      rect(ctx, '#f4f4f4', 9, 11);
      rect(ctx, p.tie, 7, 11, 2, 5);
    } else {
      rect(ctx, p.shirtDark, 7, 11, 2, 1);
    }
  }
  rect(ctx, SKIN, 7, 10, 2, 1); // neck
  // head
  if (f.facing === 'up') {
    rect(ctx, p.hair, 5, 1, 6, 1);
    rect(ctx, p.hair, 4, 2, 8, 8);
    rect(ctx, SKIN_SHADE, 4, 5, 1, 2);
    rect(ctx, SKIN_SHADE, 11, 5, 1, 2);
  } else {
    rect(ctx, SKIN, 5, 3, 6, 7);
    rect(ctx, SKIN, 4, 5, 1, 3);
    rect(ctx, SKIN, 11, 5, 1, 3);
    rect(ctx, p.hair, 5, 1, 6, 1);
    rect(ctx, p.hair, 4, 2, 8, 2);
    rect(ctx, p.hair, 4, 4, 1, 1);
    rect(ctx, p.hair, 11, 4, 1, 1);
    if (f.blink) {
      rect(ctx, SKIN_SHADE, 6, 6);
      rect(ctx, SKIN_SHADE, 9, 6);
    } else {
      rect(ctx, EYE, 6, 5, 1, 2);
      rect(ctx, EYE, 9, 5, 1, 2);
    }
    rect(ctx, f.arms === 'raise' ? '#7a3b3b' : MOUTH, 7, 8, 2, 1);
  }
  drawArms(ctx, p, f.arms);
}

function drawArms(ctx: Ctx, p: RolePalette, arms: Arms): void {
  const leftDown = () => {
    rect(ctx, p.shirt, 3, 11, 1, 5);
    rect(ctx, SKIN, 3, 16);
  };
  switch (arms) {
    case 'down':
      leftDown();
      rect(ctx, p.shirt, 12, 11, 1, 5);
      rect(ctx, SKIN, 12, 16);
      break;
    case 'type1':
    case 'type2': {
      rect(ctx, p.shirt, 3, 11, 1, 3);
      rect(ctx, p.shirt, 12, 11, 1, 3);
      rect(ctx, p.shirtDark, 4, 14, 2, 1);
      rect(ctx, p.shirtDark, 10, 14, 2, 1);
      const up = arms === 'type1' ? 0 : 1;
      rect(ctx, SKIN, 5, 15 - up, 2, 1);
      rect(ctx, SKIN, 9, 14 + up, 2, 1);
      break;
    }
    case 'paper':
      rect(ctx, p.shirt, 3, 11, 1, 3);
      rect(ctx, p.shirt, 12, 11, 1, 3);
      rect(ctx, '#f7f4ea', 5, 12, 6, 5);
      rect(ctx, '#b8b2a3', 6, 13, 4, 1);
      rect(ctx, '#b8b2a3', 6, 15, 3, 1);
      rect(ctx, SKIN, 4, 14);
      rect(ctx, SKIN, 11, 14);
      break;
    case 'raise':
      leftDown();
      rect(ctx, p.shirt, 12, 5, 1, 7);
      rect(ctx, SKIN, 12, 4);
      break;
    case 'pointUp':
      leftDown();
      rect(ctx, p.shirt, 12, 4, 1, 8);
      rect(ctx, SKIN, 12, 3);
      break;
    case 'mug1':
      leftDown();
      rect(ctx, p.shirt, 12, 11, 1, 3);
      rect(ctx, MUG, 10, 13, 3, 3);
      rect(ctx, COFFEE, 10, 13, 3, 1);
      rect(ctx, SKIN, 12, 14);
      break;
    case 'mug2':
      leftDown();
      rect(ctx, p.shirt, 12, 10, 1, 4);
      rect(ctx, MUG, 8, 8, 3, 3);
      rect(ctx, COFFEE, 8, 8, 3, 1);
      rect(ctx, SKIN, 11, 10);
      break;
  }
}

/** Side view facing right (mirror the sprite for left). legs: 0 together, 1/2 mid-stride. */
function drawSide(ctx: Ctx, p: RolePalette, f: Frame): void {
  if (f.legs === 0) {
    rect(ctx, PANTS, 6, 17, 4, 4);
    rect(ctx, SHOES, 6, 21, 5, 1);
  } else {
    const frontLift = f.legs === 2 ? 1 : 0;
    const backLift = f.legs === 1 ? 1 : 0;
    rect(ctx, PANTS, 8, 17, 3, 4 - frontLift);
    rect(ctx, SHOES, 9, 21 - frontLift, 3, 1);
    rect(ctx, PANTS, 5, 17, 3, 4 - backLift);
    rect(ctx, SHOES, 4, 21 - backLift, 3, 1);
  }
  rect(ctx, p.shirt, 5, 11, 6, 5);
  rect(ctx, p.shirtDark, 5, 11, 1, 5);
  if (p.tie) rect(ctx, p.tie, 10, 11, 1, 4);
  rect(ctx, BELT, 5, 16, 6, 1);
  rect(ctx, SKIN, 7, 10, 2, 1);
  // head
  rect(ctx, SKIN, 6, 3, 6, 7);
  rect(ctx, SKIN, 12, 6);
  rect(ctx, p.hair, 5, 1, 6, 1);
  rect(ctx, p.hair, 5, 2, 7, 2);
  rect(ctx, p.hair, 5, 4, 2, 4);
  rect(ctx, EYE, 10, 5, 1, 2);
  rect(ctx, MOUTH, 10, 8);
  // arm swings with the stride
  if (f.legs === 1) {
    rect(ctx, p.shirtDark, 8, 11, 2, 3);
    rect(ctx, SKIN, 9, 14, 2, 1);
  } else if (f.legs === 2) {
    rect(ctx, p.shirtDark, 6, 11, 2, 3);
    rect(ctx, SKIN, 5, 14, 2, 1);
  } else {
    rect(ctx, p.shirtDark, 7, 11, 2, 4);
    rect(ctx, SKIN, 7, 15, 2, 1);
  }
}
