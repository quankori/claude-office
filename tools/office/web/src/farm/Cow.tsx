// A low-poly cow that plays one agent: walks (A* on the barn floor plan), sits on a hay bale at its desk and
// types, reads, thinks, raises a hoof to delegate, studies the Jira board, checks the milk tanks (DB), or
// munches hay on a break. Built from boxes; joints are groups animated every frame.
import { Html } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';
import type * as THREE from 'three';
import { findPath } from '../office/astar';
import { DOOR, WALKABLE, type Tile } from '../office/layout';
import type { Placement, Pose } from '../office/mapping';
import { paletteFor, roleLabel } from '../office/palette';
import { useOfficeStore } from '../store/office';
import type { AgentView } from '../types';
import { useHeldValue, useNow } from '../useHeldValue';
import { glow, hashString, P, type V3 } from './kit';
import { overlayRef, useView } from './view';
import { translate } from '../i18n';
import { angleDelta, FACING, tileToLocal } from './world';

const SPEED = 3; // tiles per second
const HOLD_MS = 700;
const LEG = 0.44;
const HIP_Y = 0.44;
const HIP_Z = -0.3;
const SCALE = 1.5; // cow size relative to the 1-unit floor tiles

interface Coat {
  body: string;
  spot: string;
  face: string;
  snout: string;
}

const COATS: Coat[] = [
  { body: '#f3efe6', spot: '#2b2724', face: '#f3efe6', snout: '#f0a8a2' }, // black and white
  { body: '#f3efe6', spot: '#8c5a39', face: '#f3efe6', snout: '#f2b3a0' }, // brown patches
  { body: '#b97a4c', spot: '#93583a', face: '#efe0c8', snout: '#e8b49c' }, // jersey
  { body: '#34302d', spot: '#f3efe6', face: '#34302d', snout: '#d99a94' }, // black with white patches
];

interface Spot {
  p: V3;
  s: V3;
}

function coatFor(key: string, lead: boolean): { coat: Coat; spots: Spot[] } {
  const h = hashString(key);
  const coat = lead ? COATS[0] : COATS[h % COATS.length];
  const r = (i: number) => ((h >>> (i * 3)) % 97) / 97;
  const spots: Spot[] = [
    { p: [0.305, 0.14 + r(1) * 0.12, 0.15 + r(2) * 0.45], s: [0.02, 0.18 + r(3) * 0.12, 0.22 + r(4) * 0.14] },
    { p: [-0.305, 0.08 + r(5) * 0.16, 0.2 + r(6) * 0.4], s: [0.02, 0.2 + r(7) * 0.1, 0.26 + r(8) * 0.1] },
    { p: [0.08 - r(9) * 0.16, 0.365, 0.25 + r(10) * 0.4], s: [0.26, 0.02, 0.24] },
  ];
  if (r(2) > 0.4) spots.push({ p: [0.305, 0.22, 0.72], s: [0.02, 0.16, 0.14] });
  return { coat, spots };
}

interface Sim {
  x: number;
  y: number;
  path: Tile[];
  goalKey: string;
  yaw: number;
  sit: number;
  walk: number;
  t: number;
}

const placementKey = (p: Placement) => `${p.goal.x},${p.goal.y}|${p.behavior.pose}|${p.behavior.place}`;

export interface CowProps {
  agent: AgentView;
  placement: Placement;
  selected: boolean;
  chips: boolean;
  ticketKey?: string;
  onSelect: (key: string) => void;
}

function Leg({ legRef, p, coat }: { legRef: RefObject<THREE.Group | null>; p: V3; coat: Coat }) {
  return (
    <group ref={legRef} position={p}>
      <P p={[0, -LEG / 2, 0]} s={[0.13, LEG, 0.13]} c={coat.body} />
      <P p={[0, -LEG + 0.03, 0]} s={[0.15, 0.07, 0.15]} c="#3a2f2a" />
    </group>
  );
}

export function Cow({ agent, placement, selected, chips, ticketKey, onSelect }: CowProps) {
  const lead = agent.role === 'lead';
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const staleAfterMs = useOfficeStore((s) => s.staleAfterMs);
  const now = useNow(15_000);
  const lang = useView((s) => s.lang);

  const seen = useRef(new Map<string, Placement>());
  const key = placementKey(placement);
  seen.current.set(key, placement);
  const heldKey = useHeldValue(key, HOLD_MS);
  const shown = seen.current.get(heldKey) ?? placement;
  if (seen.current.size > 12) {
    for (const k of seen.current.keys()) if (k !== key && k !== heldKey) seen.current.delete(k);
  }
  const live = useRef({ shown, agent });
  live.current = { shown, agent };

  const root = useRef<THREE.Group>(null);
  const hips = useRef<THREE.Group>(null);
  const neck = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const fl = useRef<THREE.Group>(null);
  const fr = useRef<THREE.Group>(null);
  const bl = useRef<THREE.Group>(null);
  const br = useRef<THREE.Group>(null);
  const chip = useRef<THREE.Group>(null);

  const sim = useRef<Sim | null>(null);
  if (sim.current === null) {
    const fresh = !lead && Date.now() + clockOffsetMs - Date.parse(agent.firstSeen) < 5000;
    const start = fresh ? DOOR : shown.goal;
    sim.current = { x: start.x, y: start.y, path: [], goalKey: '', yaw: FACING.seat, sit: 0, walk: 0, t: Math.random() * 10 };
  }

  const { coat, spots } = coatFor(agent.key, lead);
  const scarf = lead ? '#d64545' : paletteFor(agent.role).shirt;
  const sleeping = agent.state === 'ended' || now + clockOffsetMs - Date.parse(agent.lastSeen) > staleAfterMs;

  useFrame((_, delta) => {
    const s = sim.current;
    if (!s || !root.current || !hips.current || !neck.current || !tail.current) return;
    if (!fl.current || !fr.current || !bl.current || !br.current) return;
    const { shown: cur, agent: a } = live.current;
    const dt = Math.min(delta, 0.1);
    s.t += dt;

    const goal = cur.goal;
    const goalKey = `${goal.x},${goal.y}`;
    if (goalKey !== s.goalKey) {
      s.goalKey = goalKey;
      s.path = findPath(WALKABLE, { x: Math.round(s.x), y: Math.round(s.y) }, goal);
      if (s.path.length === 0) {
        s.x = goal.x;
        s.y = goal.y;
      }
    }

    let moving = false;
    let yawGoal: number = FACING[cur.behavior.place];
    if (s.path.length > 0) {
      moving = true;
      const next = s.path[0];
      const dx = next.x - s.x;
      const dy = next.y - s.y;
      const dist = Math.hypot(dx, dy);
      const step = SPEED * dt;
      if (dist <= step) {
        s.x = next.x;
        s.y = next.y;
        s.path.shift();
      } else {
        s.x += (dx / dist) * step;
        s.y += (dy / dist) * step;
      }
      if (dist > 0.001) yawGoal = Math.atan2(dx, dy);
      s.walk += dt * 9;
    }
    s.yaw += angleDelta(s.yaw, yawGoal) * Math.min(1, dt * 8);

    const seated = !moving && cur.behavior.place === 'seat';
    s.sit += ((seated ? 1 : 0) - s.sit) * Math.min(1, dt * 6);
    const k = s.sit;

    const pos = tileToLocal({ x: s.x, y: s.y });
    const pose: Pose = cur.behavior.pose;
    const t = s.t;
    const bob = moving ? Math.abs(Math.sin(s.walk)) * 0.04 : 0;
    const alert = a.attention ? Math.abs(Math.sin(t * 7)) * 0.06 : 0;
    root.current.position.set(pos.x + Math.sin(s.yaw) * 0.1 * k, (bob + alert) * SCALE, pos.z + Math.cos(s.yaw) * 0.1 * k);
    root.current.rotation.y = s.yaw;

    // Standing → sitting blend for the big joints.
    hips.current.position.y = HIP_Y + 0.12 * k;
    hips.current.rotation.x = -1.0 * k;
    let neckX = 1.2 * k + (moving ? Math.sin(s.walk * 2) * 0.05 : 0);
    let neckY = 0;
    let neckZ = 0;
    let fL = 0;
    let fR = 0;
    let bL = -1.45 * k;
    let bR = -1.45 * k;

    if (moving) {
      const sw = Math.sin(s.walk) * 0.55;
      fL = sw;
      bR = sw;
      fR = -sw;
      bL = -sw;
    } else if (sleeping) {
      neckX += 0.55;
      fL = fR = -0.1 * k;
    } else if (seated) {
      switch (pose) {
        case 'type':
          fL = -0.35 + Math.max(0, Math.sin(t * 13)) * 0.18;
          fR = -0.35 + Math.max(0, Math.sin(t * 13 + Math.PI)) * 0.18;
          neckX += Math.sin(t * 3) * 0.04;
          break;
        case 'terminal':
          fL = -0.35 + Math.max(0, Math.sin(t * 20)) * 0.14;
          fR = -0.35 + Math.max(0, Math.sin(t * 20 + Math.PI)) * 0.14;
          break;
        case 'read':
          fL = fR = -0.2;
          neckY = Math.sin(t * 0.9) * 0.3;
          neckX += 0.1;
          break;
        case 'think':
          fL = -0.2;
          fR = -1.25;
          neckZ = 0.22;
          neckX -= 0.25;
          break;
        case 'raise':
          fL = -0.2;
          fR = -2.7 + Math.sin(t * 7) * 0.25;
          neckX -= 0.35;
          break;
        default:
          fL = fR = -0.12;
          neckX += Math.sin(t * 0.7) * 0.05;
      }
    } else {
      switch (pose) {
        case 'board':
          neckX = -0.45;
          fR = t % 3 < 1.2 ? -1.3 : 0;
          break;
        case 'rack':
          neckX = -0.15;
          neckY = Math.sin(t * 0.8) * 0.35;
          break;
        case 'mug':
          neckX = 0.75 + Math.abs(Math.sin(t * 5)) * 0.08;
          break;
        default:
          neckX = 0.05;
      }
    }
    if (a.attention) neckX -= 0.3;

    neck.current.rotation.set(neckX, neckY, neckZ);
    fl.current.rotation.x = fL;
    fr.current.rotation.x = fR;
    bl.current.rotation.x = bL;
    br.current.rotation.x = bR;
    tail.current.rotation.set(0.35, 0, Math.sin(t * (moving ? 6 : 2)) * 0.35);
    if (chip.current) chip.current.position.y = 1.55 + k * 0.55;
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(agent.key);
  };

  const target = agent.target ? agent.target.split(/[\\/]/).pop() : '';
  const working = ['type', 'terminal', 'read'].includes(shown.behavior.pose) && shown.behavior.place === 'seat';
  let label: { text: string; tone: string } | null = null;
  if (agent.attention) label = { text: translate(lang, 'chipNeedsYou'), tone: 'alert' };
  else if (sleeping) label = { text: 'zzz', tone: 'sleep' };
  else if (chips && working && target) label = { text: target.length > 30 ? `${target.slice(0, 29)}…` : target, tone: 'file' };
  else if (selected && chips) label = { text: roleLabel(agent.role, lang), tone: 'role' };
  const showTicket = lead && ticketKey && (chips || selected);

  return (
    <group
      ref={root}
      scale={SCALE}
      onClick={click}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = '';
      }}
    >
      {selected && <P geo="ring" p={[0, 0.03, 0]} r={[-Math.PI / 2, 0, 0]} s={1.5} c={glow('#ffc94d', 1, 1.6)} cast={false} />}
      <Leg legRef={bl} p={[0.19, HIP_Y, HIP_Z]} coat={coat} />
      <Leg legRef={br} p={[-0.19, HIP_Y, HIP_Z]} coat={coat} />
      <group ref={hips} position={[0, HIP_Y, HIP_Z]}>
        <P p={[0, 0.12, 0.42]} s={[0.6, 0.48, 0.96]} c={coat.body} />
        {spots.map((sp, i) => (
          <P key={i} p={sp.p} s={sp.s} c={coat.spot} cast={false} />
        ))}
        <P p={[0, -0.13, 0.2]} s={[0.22, 0.08, 0.2]} c={coat.snout} cast={false} />
        <group ref={tail} position={[0, 0.3, -0.07]}>
          <P p={[0, -0.21, 0]} s={[0.05, 0.42, 0.05]} c={coat.body} cast={false} />
          <P p={[0, -0.44, 0]} s={[0.1, 0.12, 0.1]} c="#3a2f2a" cast={false} />
        </group>
        <Leg legRef={fl} p={[0.19, -0.02, 0.74]} coat={coat} />
        <Leg legRef={fr} p={[-0.19, -0.02, 0.74]} coat={coat} />
        <P p={[0, 0.24, 0.86]} s={[0.5, 0.12, 0.22]} c={scarf} cast={false} />
        {lead ? (
          <P geo="cyl8" p={[0, 0.1, 0.99]} s={[0.13, 0.15, 0.13]} c={glow('#f2c14e', 0.35, 0.8)} cast={false} />
        ) : (
          <P geo="cone4" p={[0, 0.12, 0.97]} r={[Math.PI, Math.PI / 4, 0]} s={[0.24, 0.16, 0.24]} c={scarf} cast={false} />
        )}
        <group ref={neck} position={[0, 0.34, 0.86]}>
          <P p={[0, 0.06, 0.12]} s={[0.44, 0.4, 0.42]} c={coat.face} />
          <P p={[0.225, 0.1, 0.1]} s={[0.02, 0.2, 0.22]} c={coat.spot} cast={false} />
          <P p={[0, -0.06, 0.38]} s={[0.4, 0.2, 0.14]} c={coat.snout} />
          <P p={[0.09, -0.04, 0.455]} s={[0.06, 0.06, 0.02]} c="#a85a5a" cast={false} />
          <P p={[-0.09, -0.04, 0.455]} s={[0.06, 0.06, 0.02]} c="#a85a5a" cast={false} />
          <P p={[0.12, 0.13, 0.335]} s={[0.075, 0.09, 0.02]} c="#1d1a19" cast={false} />
          <P p={[-0.12, 0.13, 0.335]} s={[0.075, 0.09, 0.02]} c="#1d1a19" cast={false} />
          <P p={[0.105, 0.155, 0.347]} s={[0.025, 0.025, 0.01]} c="#ffffff" cast={false} />
          <P p={[-0.135, 0.155, 0.347]} s={[0.025, 0.025, 0.01]} c="#ffffff" cast={false} />
          <P p={[0.3, 0.15, 0.08]} r={[0, 0, -0.35]} s={[0.2, 0.07, 0.13]} c={coat.face} cast={false} />
          <P p={[-0.3, 0.15, 0.08]} r={[0, 0, 0.35]} s={[0.2, 0.07, 0.13]} c={coat.face} cast={false} />
          <P p={[0.31, 0.15, 0.115]} r={[0, 0, -0.35]} s={[0.14, 0.04, 0.07]} c="#e9a3a0" cast={false} />
          <P p={[-0.31, 0.15, 0.115]} r={[0, 0, 0.35]} s={[0.14, 0.04, 0.07]} c="#e9a3a0" cast={false} />
          <P geo="cone6" p={[0.15, 0.33, 0.05]} r={[0, 0, -0.35]} s={[0.08, 0.17, 0.08]} c="#efe3c2" cast={false} />
          <P geo="cone6" p={[-0.15, 0.33, 0.05]} r={[0, 0, 0.35]} s={[0.08, 0.17, 0.08]} c="#efe3c2" cast={false} />
          {lead && (
            <>
              <P geo="cyl12" p={[0, 0.28, 0.1]} s={[0.7, 0.04, 0.7]} c="#e7c46a" />
              <P geo="cyl12" p={[0, 0.37, 0.1]} s={[0.38, 0.16, 0.38]} c="#e7c46a" />
              <P geo="cyl12" p={[0, 0.32, 0.1]} s={[0.39, 0.05, 0.39]} c="#c0392b" cast={false} />
            </>
          )}
        </group>
      </group>
      {(label || showTicket) && (
        <group ref={chip} position={[0, 1.6, 0]}>
          <Html center portal={overlayRef} zIndexRange={[30, 10]} style={{ pointerEvents: 'none' }}>
            <div className="cow-tags">
              {showTicket && <span className="cow-chip ticket">{ticketKey}</span>}
              {label && <span className={`cow-chip ${label.tone}`}>{label.text}</span>}
            </div>
          </Html>
        </group>
      )}
    </group>
  );
}
