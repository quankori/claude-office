import { useTick } from '@pixi/react';
import type { Sprite, Ticker } from 'pixi.js';
import { useCallback, useMemo, useRef } from 'react';
import type { AgentView, PlanView } from '../types';
import {
  APPROVAL_DESK,
  COFFEE_COUNTER,
  DESK_LABELS,
  FURNITURE,
  TILE,
  WORKSTATIONS,
  type Furniture as FurnitureDef,
  type Workstation as WorkstationDef,
} from './layout';
import type { Placement, Screen } from './mapping';
import {
  chairTexture,
  counterTexture,
  deskTexture,
  docTexture,
  monitorTexture,
  plantTexture,
  rackTexture,
  screenTexture,
  steamTexture,
} from './sprites';

const LABEL_STYLE = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 6, fill: 0x5a4632 };
const DOC_LABEL_STYLE = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 6,
  fontWeight: 'bold' as const,
  fill: 0xffffff,
  stroke: { color: 0x9b1c1c, width: 2 },
};

/** Calls fn every frame with the elapsed time (ms); fn stays stable across renders. */
function useClock(fn: (elapsedMs: number) => void): void {
  const elapsed = useRef(Math.random() * 1000);
  const latest = useRef(fn);
  latest.current = fn;
  const tick = useCallback((ticker: Ticker) => {
    elapsed.current += ticker.deltaMS;
    latest.current(elapsed.current);
  }, []);
  useTick(tick);
}

export function DeskLabels() {
  return (
    <>
      {DESK_LABELS.map((l) => (
        <pixiText
          key={l.text}
          text={l.text}
          style={LABEL_STYLE}
          resolution={6}
          anchor={{ x: 0.5, y: 0 }}
          x={l.x * TILE}
          y={l.y * TILE + 2}
        />
      ))}
    </>
  );
}

export function Furniture({ busyRacks }: { busyRacks: boolean }) {
  return (
    <>
      {FURNITURE.map((f) =>
        f.kind === 'rack' ? (
          <Rack key={`${f.kind}-${f.x}-${f.y}`} f={f} busy={busyRacks} />
        ) : (
          <StaticFurniture key={`${f.kind}-${f.x}-${f.y}`} f={f} />
        ),
      )}
    </>
  );
}

function StaticFurniture({ f }: { f: FurnitureDef }) {
  const bottom = (f.y + f.h) * TILE;
  switch (f.kind) {
    case 'plant':
      return <pixiSprite texture={plantTexture()} x={f.x * TILE + 1} y={bottom - 20} zIndex={bottom - 1} />;
    case 'counter':
      return <pixiSprite texture={counterTexture()} x={f.x * TILE} y={bottom - 28} zIndex={bottom} />;
    default:
      return <pixiSprite texture={deskTexture(f.kind, f.w)} x={f.x * TILE} y={f.y * TILE - 4} zIndex={bottom} />;
  }
}

function Rack({ f, busy }: { f: FurnitureDef; busy: boolean }) {
  const ref = useRef<Sprite>(null);
  useClock((t) => {
    if (ref.current) ref.current.texture = rackTexture(Math.floor(t / (busy ? 150 : 700)));
  });
  return <pixiSprite ref={ref} texture={rackTexture(0)} x={f.x * TILE} y={f.y * TILE} zIndex={(f.y + f.h) * TILE} />;
}

const seatKey = (x: number, y: number) => `${x},${y}`;

/** Chair + monitor for every seat; the monitor shows code/terminal/document depending on who sits there. */
export function Workstations({ agents, placements }: { agents: AgentView[]; placements: Map<string, Placement> }) {
  const screens = useMemo(() => {
    const m = new Map<string, Screen>();
    for (const a of agents) {
      const p = placements.get(a.key);
      if (p && p.behavior.place === 'seat') m.set(seatKey(p.seat.x, p.seat.y), p.behavior.screen);
    }
    return m;
  }, [agents, placements]);
  return (
    <>
      {WORKSTATIONS.map((ws) => {
        const key = seatKey(ws.seat.x, ws.seat.y);
        return <Workstation key={key} ws={ws} screen={screens.get(key) ?? 'off'} />;
      })}
    </>
  );
}

function Workstation({ ws, screen }: { ws: WorkstationDef; screen: Screen }) {
  const screenRef = useRef<Sprite>(null);
  useClock((t) => {
    if (screenRef.current) screenRef.current.texture = screenTexture(screen, Math.floor(t / 240));
  });
  const mx = ws.monitor.x * TILE + 1;
  const my = ws.monitor.y * TILE - 10;
  const z = (ws.monitor.y + 1) * TILE + 1;
  return (
    <>
      <pixiSprite
        texture={chairTexture()}
        x={ws.seat.x * TILE + 2}
        y={(ws.seat.y + 1) * TILE - 13}
        zIndex={(ws.seat.y + 1) * TILE + 1}
      />
      <pixiSprite texture={monitorTexture()} x={mx} y={my} zIndex={z} />
      <pixiSprite ref={screenRef} texture={screenTexture('off', 0)} x={mx + 1} y={my + 1} zIndex={z + 0.5} />
    </>
  );
}

/** WAITING_APPROVAL plans lie as documents on the "Awaiting approval" desk. */
export function ApprovalDocs({ plans }: { plans: PlanView[] }) {
  if (plans.length === 0) return null;
  const d = APPROVAL_DESK;
  const baseX = d.x * TILE + 6;
  const baseY = d.y * TILE - 13;
  const z = (d.y + 1) * TILE + 1;
  const label =
    plans.length > 2 ? `${plans[0].ticketKey} +${plans.length - 1}` : plans.map((p) => p.ticketKey).join(' · ');
  return (
    <>
      {plans.slice(0, 3).map((p, i) => (
        <pixiSprite key={p.ticketKey} texture={docTexture()} x={baseX + i * 7} y={baseY - i} zIndex={z + i * 0.01} />
      ))}
      <pixiText
        text={label}
        style={DOC_LABEL_STYLE}
        resolution={6}
        anchor={{ x: 0.5, y: 1 }}
        x={(d.x + 1) * TILE}
        y={baseY - 3}
        zIndex={z + 1}
      />
    </>
  );
}

/** Steam rises from the coffee machine while someone is in the coffee corner. */
export function CoffeeSteam({ active }: { active: boolean }) {
  const ref = useRef<Sprite>(null);
  useClock((t) => {
    const s = ref.current;
    if (!s) return;
    s.visible = active;
    if (active) s.texture = steamTexture(Math.floor(t / 300));
  });
  const c = COFFEE_COUNTER;
  const top = (c.y + c.h) * TILE - 28;
  return (
    <pixiSprite
      ref={ref}
      texture={steamTexture(0)}
      x={c.x * TILE + 17}
      y={top + 1}
      zIndex={(c.y + c.h) * TILE + 1}
      visible={false}
    />
  );
}
