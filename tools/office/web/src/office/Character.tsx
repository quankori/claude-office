import { useTick } from '@pixi/react';
import { Rectangle, type Container, type Sprite, type Ticker } from 'pixi.js';
import { useCallback, useEffect, useRef } from 'react';
import { useOfficeStore } from '../store/office';
import type { AgentView } from '../types';
import { useHeldValue } from '../useHeldValue';
import { findPath } from './astar';
import { DOOR, TILE, WALKABLE, type Tile } from './layout';
import type { Placement, Pose } from './mapping';
import { bubbleTexture, characterTexture, ringTexture, type Frame } from './sprites';

const SPEED_TILES_PER_SEC = 4;
const HOLD_MS = 700; // each animation/position is shown for at least this long
const STEP_MS = 140;
const LEG_CYCLE: Frame['legs'][] = [1, 0, 2, 0];
const IDLE_FRAME: Frame = { facing: 'down', legs: 0, arms: 'down', blink: false };
const TICKET_STYLE = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 6,
  fontWeight: 'bold' as const,
  fill: 0xffffff,
  stroke: { color: 0x1f2340, width: 2 },
};

type Dir = 'down' | 'up' | 'left' | 'right';

interface Sim {
  x: number;
  y: number;
  path: Tile[];
  goalKey: string;
  dir: Dir;
  legPhase: number;
  legMs: number;
  t: number;
}

function frameFor(pose: Pose, moving: boolean, dir: Dir, legPhase: number, t: number): Frame {
  if (moving) {
    const facing = dir === 'left' || dir === 'right' ? 'side' : dir;
    return { facing, legs: LEG_CYCLE[legPhase], arms: 'down', blink: false };
  }
  const blink = t % 3200 < 120;
  switch (pose) {
    case 'type':
      return { facing: 'down', legs: 0, arms: t % 320 < 160 ? 'type1' : 'type2', blink };
    case 'terminal':
      return { facing: 'down', legs: 0, arms: t % 560 < 280 ? 'type1' : 'type2', blink };
    case 'read':
      return { facing: 'down', legs: 0, arms: 'paper', blink };
    case 'raise':
      return { facing: 'down', legs: 0, arms: t % 1200 < 800 ? 'raise' : 'down', blink };
    case 'board':
      return { facing: 'up', legs: 0, arms: t % 1200 < 600 ? 'pointUp' : 'down', blink: false };
    case 'rack':
      return { facing: 'up', legs: 0, arms: 'down', blink: false };
    case 'mug':
      return { facing: 'down', legs: 0, arms: t % 4000 < 900 ? 'mug2' : 'mug1', blink };
    default:
      return { facing: 'down', legs: 0, arms: 'down', blink };
  }
}

const placementKey = (p: Placement) => `${p.goal.x},${p.goal.y}|${p.behavior.pose}|${p.behavior.place}`;

export interface CharacterProps {
  agent: AgentView;
  placement: Placement;
  selected: boolean;
  onSelect: (key: string) => void;
  ticketKey?: string;
}

export function Character({ agent, placement, selected, onSelect, ticketKey }: CharacterProps) {
  const rootRef = useRef<Container>(null);
  const bodyRef = useRef<Sprite>(null);
  const bubbleRef = useRef<Sprite>(null);
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const staleAfterMs = useOfficeStore((s) => s.staleAfterMs);

  // Hold each position/animation for at least HOLD_MS so bursts of tool calls do not flicker.
  const seen = useRef(new Map<string, Placement>());
  const key = placementKey(placement);
  seen.current.set(key, placement);
  const heldKey = useHeldValue(key, HOLD_MS);
  const shown = seen.current.get(heldKey) ?? placement;
  if (seen.current.size > 12) {
    for (const k of seen.current.keys()) if (k !== key && k !== heldKey) seen.current.delete(k);
  }

  const live = useRef({ shown, agent, clockOffsetMs, staleAfterMs });
  live.current = { shown, agent, clockOffsetMs, staleAfterMs };

  const sim = useRef<Sim | null>(null);
  if (sim.current === null) {
    // A brand-new agent (SubagentStart) walks in from the door; agents already present on page load start in place.
    const fresh = agent.role !== 'lead' && Date.now() + clockOffsetMs - Date.parse(agent.firstSeen) < 5000;
    const start = fresh ? DOOR : shown.goal;
    sim.current = { x: start.x, y: start.y, path: [], goalKey: '', dir: 'up', legPhase: 0, legMs: 0, t: Math.random() * 3000 };
  }

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new Rectangle(-8, -24, 16, 24);
    const handler = () => onSelect(agent.key);
    root.on('pointertap', handler);
    return () => {
      root.off('pointertap', handler);
    };
  }, [agent.key, onSelect]);

  const tick = useCallback((ticker: Ticker) => {
    const s = sim.current;
    const root = rootRef.current;
    const body = bodyRef.current;
    const bubble = bubbleRef.current;
    if (!s || !root || !body || !bubble) return;
    const { shown: cur, agent: a, clockOffsetMs: offset, staleAfterMs: staleAfter } = live.current;

    const goal = cur.goal;
    const goalKey = `${goal.x},${goal.y}`;
    if (goalKey !== s.goalKey) {
      s.goalKey = goalKey;
      s.path = findPath(WALKABLE, { x: Math.round(s.x), y: Math.round(s.y) }, goal);
      if (s.path.length === 0) {
        s.x = goal.x; // already there or no path: place directly
        s.y = goal.y;
      }
    }

    const dt = Math.min(ticker.deltaMS, 100);
    s.t += dt;
    let moving = false;
    if (s.path.length > 0) {
      moving = true;
      const next = s.path[0];
      const dx = next.x - s.x;
      const dy = next.y - s.y;
      const dist = Math.hypot(dx, dy);
      const step = (SPEED_TILES_PER_SEC * dt) / 1000;
      if (dist <= step) {
        s.x = next.x;
        s.y = next.y;
        s.path.shift();
      } else {
        s.x += (dx / dist) * step;
        s.y += (dy / dist) * step;
      }
      if (Math.abs(dx) > Math.abs(dy)) s.dir = dx > 0 ? 'right' : 'left';
      else if (dy !== 0) s.dir = dy > 0 ? 'down' : 'up';
      s.legMs += dt;
      if (s.legMs >= STEP_MS) {
        s.legMs = 0;
        s.legPhase = (s.legPhase + 1) % LEG_CYCLE.length;
      }
    }

    const seated = !moving && cur.behavior.place === 'seat';
    const footY = (s.y + 1) * TILE + (seated ? 2 : -1); // seated characters sink behind the desk top
    root.x = Math.round((s.x + 0.5) * TILE);
    root.y = Math.round(footY);
    root.zIndex = footY;

    body.texture = characterTexture(a.role, frameFor(cur.behavior.pose, moving, s.dir, s.legPhase, s.t));
    body.scale.x = moving && s.dir === 'left' ? -1 : 1;

    const stale = Date.now() + offset - Date.parse(a.lastSeen) > staleAfter;
    root.alpha = stale || a.state === 'ended' ? 0.4 : 1;

    if (a.attention) {
      bubble.visible = true;
      bubble.texture = bubbleTexture('alert', Math.floor(s.t / 350));
    } else if (!moving && cur.behavior.pose === 'raise') {
      bubble.visible = true;
      bubble.texture = bubbleTexture('talk', 0);
    } else if (!moving && cur.behavior.pose === 'think' && s.t % 4000 < 1600) {
      bubble.visible = true;
      bubble.texture = bubbleTexture('think', 0);
    } else {
      bubble.visible = false;
    }
  }, []);
  useTick(tick);

  return (
    <pixiContainer ref={rootRef}>
      <pixiSprite texture={ringTexture()} anchor={{ x: 0.5, y: 0.5 }} y={-1} visible={selected} />
      <pixiSprite ref={bodyRef} texture={characterTexture(agent.role, IDLE_FRAME)} anchor={{ x: 0.5, y: 1 }} />
      {ticketKey ? (
        <pixiText text={ticketKey} style={TICKET_STYLE} resolution={6} anchor={{ x: 0.5, y: 1 }} y={-24} />
      ) : null}
      <pixiSprite
        ref={bubbleRef}
        texture={bubbleTexture('alert', 0)}
        anchor={{ x: 0.5, y: 1 }}
        y={ticketKey ? -32 : -24}
        visible={false}
      />
    </pixiContainer>
  );
}
