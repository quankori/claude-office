// One barn = one Claude Code session. A cut-away red barn (tall back walls, low front walls) whose floor plan is
// ../office/layout.ts: the Lead's desk and the approvals hay bale, six role desks, the Jira board, the milk
// tanks (DB), the shared picnic table, and the hay bar for breaks.
import { Html } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useMemo } from 'react';
import * as THREE from 'three';
import { HOT_SEATS, LEAD_SEAT, ROLE_SEATS, sameTile, type Tile } from '../office/layout';
import { placeAgents, type Screen } from '../office/mapping';
import { planStatusText, useLang, useT } from '../i18n';
import { roleLabel } from '../office/palette';
import type { AgentView, PlanView, SessionView } from '../types';
import { Cow } from './Cow';
import { BarnFire } from './Fire';
import { Bake, glow, Inst, mat, P, type InstanceItem, type V3 } from './kit';
import { overlayRef } from './view';
import { CattleTruck } from './Truck';
import { tileToLocal } from './world';

const RED = '#b5432f';
const RED_DARK = '#8f3527';
const TRIM = '#f2ece0';
const WOOD = '#b98450';
const WOOD_DARK = '#7d4f2c';
const INNER = '#9c6f45';
const STRAW = '#e3c467';
const WALL_H = 3.8;
export const DESK_Y = 1.38;
const F = 1.5; // furniture scale, matches the cows

const SCREEN: Record<Screen, () => THREE.Material> = {
  code: () => glow('#5aa9ff', 0.7, 1.7),
  terminal: () => glow('#3fdc7e', 0.7, 1.7),
  doc: () => glow('#f4f0e2', 0.6, 1.4),
  dim: () => glow('#3a4a66', 0.25, 0.6),
  off: () => mat('#16191e'),
};

function Label({ p, text, tone = '' }: { p: V3; text: string; tone?: string }) {
  return (
    <group position={p}>
      <Html center portal={overlayRef} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <span className={`area-label ${tone}`}>{text}</span>
      </Html>
    </group>
  );
}

function HayBale({ p, s = [0.9, 0.62, 0.72] }: { p: V3; s?: V3 }) {
  return (
    <group position={p}>
      <P p={[0, s[1] / 2, 0]} s={s} c={STRAW} recv />
      <P p={[s[0] * 0.28, s[1] / 2, 0]} s={[0.05, s[1] + 0.01, s[2] + 0.01]} c="#9c7a3a" cast={false} />
      <P p={[-s[0] * 0.28, s[1] / 2, 0]} s={[0.05, s[1] + 0.01, s[2] + 0.01]} c="#9c7a3a" cast={false} />
    </group>
  );
}

/** Laptop on a desk, keyboard toward the cow (−z); we see the back of the lid. */
function Laptop({ p, screen }: { p: V3; screen: Screen }) {
  return (
    <group position={p} scale={F}>
      <P p={[0, 0.015, 0]} s={[0.56, 0.03, 0.38]} c="#aeb5bf" />
      <group position={[0, 0.03, 0.18]} rotation={[-0.28, 0, 0]}>
        <P p={[0, 0.19, 0]} s={[0.56, 0.38, 0.025]} c="#8f96a0" />
        <P p={[0, 0.19, -0.014]} s={[0.5, 0.33, 0.005]} c={SCREEN[screen]()} cast={false} />
        <P p={[0, 0.2, 0.014]} s={[0.12, 0.1, 0.005]} c={screen === 'off' ? '#2b2724' : glow('#f3efe6', 0.3, 1)} cast={false} />
      </group>
    </group>
  );
}

function Mug({ p, color }: { p: V3; color: string }) {
  return (
    <group position={p} scale={F}>
      <P geo="cyl8" p={[0, 0.07, 0]} s={[0.12, 0.14, 0.12]} c={color} />
      <P p={[0.08, 0.07, 0]} s={[0.04, 0.08, 0.03]} c={color} cast={false} />
    </group>
  );
}

function Desk({ p, w, seed }: { p: V3; w: number; seed: number }) {
  return (
    <group position={p}>
      <P p={[0, DESK_Y - 0.05, 0]} s={[w, 0.1, 0.95]} c={WOOD} recv />
      <P p={[0, DESK_Y / 2, 0.42]} s={[w - 0.12, DESK_Y - 0.1, 0.07]} c={WOOD_DARK} />
      <P p={[w / 2 - 0.06, DESK_Y / 2, 0]} s={[0.08, DESK_Y, 0.9]} c={WOOD_DARK} />
      <P p={[-w / 2 + 0.06, DESK_Y / 2, 0]} s={[0.08, DESK_Y, 0.9]} c={WOOD_DARK} />
      <P p={[0, DESK_Y * 0.55, 0.465]} s={[w - 0.5, 0.06, 0.02]} c="#6b4226" cast={false} />
      <Mug p={[w / 2 - 0.4, DESK_Y, 0.1]} color={['#f2ece0', '#5aa9ff', '#e46a4f', '#f2c14e'][seed % 4]} />
      {seed % 2 === 0 ? (
        <group position={[-w / 2 + 0.4, DESK_Y, 0.08]} scale={F}>
          <P geo="cyl6" p={[0, 0.07, 0]} s={[0.16, 0.14, 0.16]} c="#b5653b" />
          <P geo="ico" p={[0, 0.22, 0]} s={0.22} c="#5fa04e" />
        </group>
      ) : (
        <P p={[-w / 2 + 0.5, DESK_Y + 0.02, 0.05]} r={[0, 0.3, 0]} s={[0.42, 0.03, 0.55]} c="#f4f1e8" cast={false} />
      )}
    </group>
  );
}

function Sunflower({ p }: { p: V3 }) {
  return (
    <group position={p} scale={F}>
      <P geo="cyl8" p={[0, 0.2, 0]} s={[0.45, 0.4, 0.45]} c="#b5653b" />
      <P p={[0, 0.75, 0]} s={[0.06, 0.8, 0.06]} c="#4f8a3a" cast={false} />
      <P geo="ico" p={[0.12, 0.65, 0]} s={[0.22, 0.08, 0.14]} c="#5fa04e" cast={false} />
      <P geo="cyl8" p={[0, 1.2, 0.05]} r={[Math.PI / 2.4, 0, 0]} s={[0.46, 0.06, 0.46]} c="#f5c518" />
      <P geo="cyl8" p={[0, 1.21, 0.09]} r={[Math.PI / 2.4, 0, 0]} s={[0.22, 0.07, 0.22]} c="#6b4423" cast={false} />
    </group>
  );
}

function Crate({ p, r = 0 }: { p: V3; r?: number }) {
  return (
    <group position={p} rotation={[0, r, 0]}>
      <P p={[0, 0.4, 0]} s={[0.8, 0.8, 0.8]} c="#a87545" />
      <P p={[0, 0.4, 0.405]} s={[0.82, 0.12, 0.02]} c={WOOD_DARK} cast={false} />
      <P p={[0.405, 0.4, 0]} s={[0.02, 0.12, 0.82]} c={WOOD_DARK} cast={false} />
    </group>
  );
}

function MilkCan({ p }: { p: V3 }) {
  return (
    <group position={p}>
      <P geo="cyl8" p={[0, 0.35, 0]} s={[0.42, 0.7, 0.42]} c="#cfd6dc" />
      <P geo="cyl8" p={[0, 0.78, 0]} s={[0.26, 0.16, 0.26]} c="#aeb8c2" />
      <P geo="cyl8" p={[0, 0.5, 0]} s={[0.44, 0.06, 0.44]} c="#4a7fd0" cast={false} />
    </group>
  );
}

function MilkTanks({ busy }: { busy: boolean }) {
  const light = useMemo(() => new THREE.MeshLambertMaterial({ color: '#3fdc7e', emissive: '#3fdc7e' }), []);
  useFrame(({ clock }) => {
    light.emissiveIntensity = busy ? (Math.sin(clock.elapsedTime * 10) > 0 ? 2.2 : 0.3) : 0.15;
  });
  return (
    <group>
      {[10.5, 11.5, 12.5, 13.5].map((x) => (
        <group key={x} position={[x, 0, -7]} scale={[1, 1.45, 1]}>
          <P geo="cyl12" p={[0, 0.8, 0]} s={[0.84, 1.6, 0.84]} c="#c7d0d8" />
          <P geo="cone8" p={[0, 1.78, 0]} s={[0.84, 0.36, 0.84]} c="#aeb8c2" />
          <P geo="cyl12" p={[0, 1.15, 0]} s={[0.86, 0.08, 0.86]} c="#4a7fd0" cast={false} />
          <P geo="cyl12" p={[0, 0.45, 0]} s={[0.86, 0.08, 0.86]} c="#4a7fd0" cast={false} />
          <P p={[0, 0.7, 0.43]} s={[0.14, 0.1, 0.06]} c={light} cast={false} />
          <P geo="cyl6" p={[0.2, 0.25, 0.42]} r={[Math.PI / 2, 0, 0]} s={[0.08, 0.16, 0.08]} c="#8a939c" cast={false} />
        </group>
      ))}
      <P p={[12, 0.3, -6.35]} s={[3.6, 0.07, 0.07]} c="#8a939c" cast={false} />
      <MilkCan p={[9.4, 0, -7.3]} />
      <MilkCan p={[9.5, 0, -6.6]} />
    </group>
  );
}

function JiraBoard() {
  const notes = useMemo(() => {
    const colors = ['#f7d154', '#f59ab8', '#7fc4f5', '#9be08a', '#f7d154', '#f59ab8'];
    const out: InstanceItem[] = [];
    for (let col = 0; col < 3; col++) {
      for (let row = 0; row < 3 - (col === 2 ? 1 : 0); row++) {
        out.push({ p: [-12.9 + col * 1.4 + (row % 2) * 0.12, 2.7 - row * 0.5, -7.83], s: [0.48, 0.4, 0.02], c: colors[(col * 3 + row) % colors.length] });
      }
    }
    return out;
  }, []);
  return (
    <group>
      <P p={[-11.5, 2.2, -7.92]} s={[4.9, 2.0, 0.1]} c={WOOD_DARK} />
      <P p={[-11.5, 2.2, -7.86]} s={[4.6, 1.72, 0.04]} c="#2f5a46" cast={false} />
      {[-12.2, -10.8].map((x) => (
        <P key={x} p={[x, 2.2, -7.84]} s={[0.02, 1.6, 0.01]} c="#e9efe9" cast={false} />
      ))}
      <Inst geo="box" items={notes} cast={false} />
      <P p={[-11.5, 1.18, -7.8]} s={[4.6, 0.08, 0.18]} c={WOOD_DARK} />
    </group>
  );
}

function ApprovalBale({ waiting }: { waiting: PlanView[] }) {
  return (
    <group position={[4, 0, -5.5]}>
      <HayBale p={[0, 0, 0]} s={[1.9, 0.95, 0.9]} />
      <P p={[-0.35, 1.0, 0]} s={[0.75, 0.07, 0.6]} c={WOOD_DARK} />
      {waiting.slice(0, 4).map((_, i) => (
        <P key={i} p={[-0.35 + (i % 2) * 0.05, 1.06 + i * 0.035, (i % 2) * 0.04]} r={[0, i * 0.2, 0]} s={[0.45, 0.03, 0.55]} c="#fbf8f0" cast={false} />
      ))}
      {waiting.length > 0 && (
        <group position={[0.6, 0.95, -0.1]}>
          <P geo="cyl6" p={[0, 0.6, 0]} s={[0.06, 1.2, 0.06]} c="#ddd6c8" />
          <P p={[0.24, 1.05, 0]} s={[0.44, 0.3, 0.02]} c={glow('#e5484d', 0.7, 1.4)} />
        </group>
      )}
    </group>
  );
}

/** The barn shell: slab, plank floor, walls with posts, gable, windows, fairy lights, aisle runner. */
function Shell({ onFloor }: { onFloor: (e: ThreeEvent<MouseEvent>) => void }) {
  const gable = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-8, 0);
    s.lineTo(8, 0);
    s.lineTo(0, 4);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false });
    g.translate(0, 0, -0.15);
    return g;
  }, []);
  const planks = useMemo<InstanceItem[]>(
    () => Array.from({ length: 17 }, (_, i) => ({ p: [0, 0.03, -7.5 + i], s: [30, 0.06, 0.97], c: i % 2 ? '#b98a58' : '#ae7f4e' })),
    [],
  );
  const lights = useMemo<InstanceItem[]>(() => {
    const out: InstanceItem[] = [];
    for (let x = -14.4; x <= 14.4; x += 1.2) out.push({ p: [x, WALL_H - 0.3 - Math.abs(Math.sin(x * 1.3)) * 0.15, -7.8], s: 0.13 });
    for (let z = -7.2; z <= 8.6; z += 1.2) out.push({ p: [-14.8, WALL_H - 0.3 - Math.abs(Math.sin(z * 1.3)) * 0.15, z], s: 0.13 });
    return out;
  }, []);
  const posts = useMemo<InstanceItem[]>(() => {
    const out: InstanceItem[] = [];
    for (const x of [-9, -3, 3, 9]) out.push({ p: [x, WALL_H / 2, -7.85], s: [0.32, WALL_H, 0.3] });
    for (const z of [1, 6.5]) out.push({ p: [-14.85, WALL_H / 2, z], s: [0.3, WALL_H, 0.32] });
    out.push({ p: [0, WALL_H - 0.55, -7.85], s: [29.6, 0.2, 0.25] });
    out.push({ p: [-14.85, WALL_H - 0.55, 0.5], s: [0.25, 0.2, 16.6] });
    return out;
  }, []);
  const gableLines = useMemo<InstanceItem[]>(
    () => [-6, -4, -2, 0, 2, 4, 6].map((x) => ({ p: [x, WALL_H + 0.12 + (4 - Math.abs(x) / 2) / 2, -7.99], s: [0.06, 4 - Math.abs(x) / 2 - 0.2, 0.02] })),
    [],
  );
  const win = glow('#ffd68a', 0.08, 1.25);
  const tall = WALL_H;
  return (
    <group>
      <P p={[0, -0.2, 0.5]} s={[31.2, 0.4, 18.2]} c="#8f8a83" recv />
      <group onClick={onFloor}>
        <Inst geo="box" items={planks} recv cast={false} />
      </group>
      <P p={[-1, 0.065, 0]} s={[24, 0.02, 1.3]} c="#d8c38f" cast={false} recv />
      <P p={[-1, 0.075, 0]} s={[23.4, 0.02, 0.9]} c="#4f7d5c" cast={false} recv />
      {/* north wall + gable */}
      <P p={[0, tall / 2, -8.15]} s={[30.6, tall, 0.3]} c={RED} recv />
      <P p={[0, tall / 2, -7.99]} s={[30, tall - 0.1, 0.03]} c={INNER} cast={false} recv />
      <P p={[0, tall + 0.06, -8.15]} s={[30.9, 0.14, 0.42]} c={TRIM} />
      <mesh geometry={gable} material={mat(RED_DARK)} position={[0, tall + 0.12, -8.15]} castShadow />
      <Inst geo="box" items={gableLines} color="#7a2c21" cast={false} />
      <P p={[0, tall + 1.5, -7.97]} s={[2.0, 1.6, 0.06]} c={TRIM} cast={false} />
      <P p={[0, tall + 1.5, -7.94]} s={[1.7, 1.3, 0.04]} c={glow('#ffcf7a', 0.05, 0.9)} cast={false} />
      {[-1, 1].map((d) => (
        <P key={d} p={[d * 4, tall + 2.15, -7.96]} r={[0, 0, d * -0.4636]} s={[8.95, 0.18, 0.08]} c={TRIM} cast={false} />
      ))}
      {[-5.5, 5.5].map((x) => (
        <group key={x} position={[x, 2.4, -7.95]}>
          <P s={[1.6, 1.3, 0.06]} c={TRIM} cast={false} />
          <P p={[0, 0, 0.02]} s={[1.4, 1.1, 0.04]} c={win} cast={false} />
          <P p={[0, 0, 0.05]} s={[0.07, 1.1, 0.02]} c={TRIM} cast={false} />
          <P p={[0, 0, 0.05]} s={[1.4, 0.07, 0.02]} c={TRIM} cast={false} />
        </group>
      ))}
      {/* west wall */}
      <P p={[-15.15, tall / 2, 0.5]} s={[0.3, tall, 17.6]} c={RED} recv />
      <P p={[-14.99, tall / 2, 0.5]} s={[0.03, tall - 0.1, 17]} c={INNER} cast={false} recv />
      <P p={[-15.15, tall + 0.06, 0.5]} s={[0.42, 0.14, 17.9]} c={TRIM} />
      {[-2.5, 3.8].map((z) => (
        <group key={z} position={[-14.95, 2.4, z]}>
          <P s={[0.06, 1.3, 1.6]} c={TRIM} cast={false} />
          <P p={[0.02, 0, 0]} s={[0.04, 1.1, 1.4]} c={win} cast={false} />
          <P p={[0.05, 0, 0]} s={[0.02, 1.1, 0.07]} c={TRIM} cast={false} />
        </group>
      ))}
      <Inst geo="box" items={posts} color="#6e4426" />
      {/* low east and south walls, door gap at x −1..1 */}
      <P p={[15.15, 0.5, 0.5]} s={[0.3, 1.0, 17.6]} c={RED} />
      <P p={[15.15, 1.04, 0.5]} s={[0.42, 0.1, 17.8]} c={TRIM} />
      {[-1, 1].map((d) => (
        <group key={d}>
          <P p={[d * 8.15, 0.5, 9.15]} s={[14.3, 1.0, 0.3]} c={RED} />
          <P p={[d * 8.15, 1.04, 9.15]} s={[14.5, 0.1, 0.42]} c={TRIM} />
          <P p={[d * 1.15, 1.7, 9.15]} s={[0.26, 3.4, 0.36]} c={TRIM} />
        </group>
      ))}
      <P p={[0, 3.3, 9.15]} s={[2.6, 0.4, 0.32]} c={RED_DARK} />
      <P p={[0, 0.02, 10.1]} s={[1.8, 0.04, 1.0]} c="#8b6b45" cast={false} />
      {(
        [
          [-15.15, -8.15, true],
          [15.15, -8.15, true],
          [-15.15, 9.15, true],
          [15.15, 9.15, false],
        ] as const
      ).map(([x, z, high]) => (
        <P key={`${x},${z}`} p={[x, high ? (tall + 0.1) / 2 : 0.55, z]} s={[0.46, high ? tall + 0.1 : 1.1, 0.46]} c={TRIM} />
      ))}
      <Inst geo="ico" items={lights} material={glow('#ffd27a', 0.35, 2.4)} cast={false} />
    </group>
  );
}

export interface BarnProps {
  session: SessionView;
  title: string; // the ticket key (or "No ticket")
  fire?: string; // why the barn is on fire; empty = not on fire
  shipped?: boolean; // the ticket is shipped: the cattle truck waits at the door
  origin: { x: number; z: number };
  agents: AgentView[];
  waiting: PlanView[];
  planStatus?: string;
  selected: boolean;
  selectedAgentKey: string | null;
  labels: boolean;
  detail: boolean;
  night: boolean;
  onSelectSession: (id: string) => void;
  onSelectAgent: (key: string) => void;
}

export const Barn = memo(function Barn({
  session,
  title,
  fire = '',
  shipped = false,
  origin,
  agents,
  waiting,
  planStatus,
  selected,
  selectedAgentKey,
  labels,
  detail,
  night,
  onSelectSession,
  onSelectAgent,
}: BarnProps) {
  const t = useT();
  const lang = useLang();
  const placements = useMemo(() => placeAgents(agents), [agents]);
  const screens = useMemo(() => {
    const out = new Map<string, Screen>();
    for (const a of agents) {
      const pl = placements.get(a.key);
      if (pl && pl.behavior.place === 'seat') out.set(`${pl.seat.x},${pl.seat.y}`, pl.behavior.screen);
    }
    return out;
  }, [agents, placements]);
  const racksBusy = agents.some((a) => a.state === 'db');
  const attention = agents.some((a) => a.attention);
  const active = agents.filter((a) => a.state !== 'ended').length;
  const screenAt = (t: Tile): Screen => screens.get(`${t.x},${t.y}`) ?? 'off';
  const showLabels = labels && selected && detail;

  const onFloor = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (session.id) onSelectSession(session.id);
  };
  const lead = tileToLocal(LEAD_SEAT);

  return (
    <group position={[origin.x, 0, origin.z]}>
      <Bake>
        <Shell onFloor={onFloor} />
      {/* Lead corner */}
      <P p={[0, 0.06, -6]} s={[6.2, 0.04, 4.1]} c="#c9a24a" cast={false} recv />
      <P p={[0, 0.08, -6]} s={[5.8, 0.04, 3.7]} c="#9c3d36" cast={false} recv />
      <group position={[0, 0, -5.5]}>
        <P p={[0, DESK_Y - 0.05, 0]} s={[4, 0.12, 0.95]} c="#7a4a2a" recv />
        <P p={[0, DESK_Y / 2, 0.42]} s={[3.9, DESK_Y - 0.1, 0.08]} c="#5f3920" />
        <P p={[1.95, DESK_Y / 2, 0]} s={[0.1, DESK_Y, 0.9]} c="#5f3920" />
        <P p={[-1.95, DESK_Y / 2, 0]} s={[0.1, DESK_Y, 0.9]} c="#5f3920" />
        <P p={[0, DESK_Y * 0.55, 0.47]} s={[3.2, 0.3, 0.02]} c="#c9a24a" cast={false} />
        <group position={[1.3, DESK_Y, 0]} scale={F}>
          <P geo="cone8" p={[0, 0.1, 0]} s={[0.22, 0.2, 0.22]} c={glow('#f2c14e', 0.35, 0.8)} />
          <P geo="cyl6" p={[0, 0.23, 0]} s={[0.04, 0.08, 0.04]} c="#7a4a2a" cast={false} />
        </group>
        <Mug p={[0.7, DESK_Y, 0.15]} color="#e46a4f" />
      </group>
      <HayBale p={[lead.x, 0, lead.z]} s={[1.1, 0.66, 0.85]} />
      <P p={[lead.x, 1.05, lead.z - 0.45]} s={[1.1, 0.9, 0.22]} c={STRAW} />

        {/* Role desks */}
        {Object.entries(ROLE_SEATS).map(([role, seat], i) => {
          const at = tileToLocal(seat);
          return (
            <group key={role}>
              <HayBale p={[at.x, 0, at.z]} />
              <Desk p={[at.x, 0, at.z + 1]} w={2.8} seed={i} />
            </group>
          );
        })}

        {/* Shared picnic table (hot desk) */}
        <Desk p={[-7.5, 0, 6.5]} w={11.8} seed={1} />
        {HOT_SEATS.map((seat) => {
          const at = tileToLocal(seat);
          return <HayBale key={seat.x} p={[at.x, 0, at.z]} s={[0.8, 0.62, 0.62]} />;
        })}

        <JiraBoard />
        <MilkTanks busy={racksBusy} />

      {/* Hay bar (breaks), crates and a shelf */}
      <group position={[13.4, 0, 6.6]} scale={[1.3, 1.3, 1]}>
        <P p={[0, 0.3, 0]} s={[1.2, 0.6, 3.0]} c={WOOD_DARK} />
        <P geo="dodeca" p={[0, 0.66, 0]} s={[1.0, 0.4, 2.7]} c={STRAW} cast={false} />
      </group>
      <group position={[13.7, 0, 4.4]} scale={1.3}>
        <P geo="cyl12" p={[0, 0.45, 0]} s={[0.8, 0.9, 0.8]} c="#8a5a34" />
        <P geo="cyl12" p={[0, 0.91, 0]} s={[0.7, 0.03, 0.7]} c={glow('#58a6e8', 0.25, 0.6)} cast={false} />
      </group>
      <Crate p={[14.3, 0, 1.6]} r={0.2} />
      <Crate p={[14.3, 0, 2.5]} r={-0.1} />
      <Crate p={[14.3, 0.8, 2.05]} r={0.4} />
      <group position={[-14.55, 0, 1]}>
        {[0.9, 1.7].map((y) => (
          <P key={y} p={[0, y, 0]} s={[0.5, 0.08, 2.2]} c={WOOD_DARK} />
        ))}
        {[-0.8, -0.3, 0.2, 0.7].map((z, i) => (
          <P key={z} geo="cyl8" p={[0.02, 1.08, z]} s={[0.26, 0.28, 0.26]} c={['#e46a4f', '#f2c14e', '#5aa9ff', '#9be08a'][i]} />
        ))}
        {[-0.6, 0.4].map((z) => (
          <P key={z} p={[0, 1.95, z]} s={[0.36, 0.42, 0.5]} c="#c9a24a" />
        ))}
      </group>

      {[
        { x: 1, y: 2 },
        { x: 30, y: 6 },
        { x: 1, y: 18 },
        { x: 30, y: 18 },
      ].map((t) => {
        const at = tileToLocal(t);
        return <Sunflower key={`${t.x},${t.y}`} p={[at.x, 0, at.z]} />;
      })}
      </Bake>

      {/* What changes: laptops (their screens follow the agent), approvals, labels, cows */}
      {selected && (
        <group>
          {[
            [0, -8.75, 31.8, 0.14],
            [0, 9.75, 31.8, 0.14],
            [-15.9, 0.5, 0.14, 18.5],
            [15.9, 0.5, 0.14, 18.5],
          ].map(([x, z, w, d]) => (
            <P key={`${x},${z}`} p={[x, 0.02, z]} s={[w, 0.04, d]} c={glow('#ffc94d', 1, 1.8)} cast={false} />
          ))}
        </group>
      )}
      {selected && night && <pointLight position={[0, 6, 1]} intensity={70} distance={34} decay={1.3} color="#ffcf8a" />}

      <Laptop p={[lead.x, DESK_Y, lead.z + 0.87]} screen={screenAt(LEAD_SEAT)} />
      {Object.entries(ROLE_SEATS).map(([role, seat]) => {
        const at = tileToLocal(seat);
        return (
          <group key={role}>
            <Laptop p={[at.x, DESK_Y, at.z + 0.88]} screen={screenAt(seat)} />
            {showLabels && <Label p={[at.x, 0.3, at.z + 1.65]} text={roleLabel(role, lang)} />}
          </group>
        );
      })}
      {HOT_SEATS.filter((seat) => agents.some((a) => sameTile(placements.get(a.key)?.seat ?? { x: -1, y: -1 }, seat))).map((seat) => {
        const at = tileToLocal(seat);
        return <Laptop key={seat.x} p={[at.x, DESK_Y, at.z + 0.88]} screen={screenAt(seat)} />;
      })}
      <ApprovalBale waiting={waiting} />

      {showLabels && (
        <>
          <Label p={[-11.5, 3.5, -7.6]} text={t('areaJira')} />
          <Label p={[12, 3.6, -6.6]} text={t('areaTanks')} />
          <Label p={[13.4, 1.6, 6.6]} text={t('areaHay')} />
          <Label p={[-7.5, 0.3, 7.15]} text={t('areaPicnic')} />
          <Label p={[0, 0.3, -4.85]} text={t('areaLead')} tone="lead" />
        </>
      )}
      {waiting.length > 0 && (
        <Label p={[4.6, 2.9, -5.6]} text={t('awaitingApproval', { keys: waiting.map((w) => w.ticketKey).join(', ') })} tone="warn" />
      )}

      {shipped && <CattleTruck p={[6.5, 0, 13.4]} />}
      {fire && <BarnFire />}

      {/* Big signs, readable from across the room at any zoom */}
      {session.id && (shipped || fire) && (
        <group position={[0, 13, -8.2]}>
          <Html center portal={overlayRef} zIndexRange={[45, 41]} style={{ pointerEvents: 'none' }}>
            <div className={`barn-sign ${fire ? 'fire' : 'done'}`}>
              <span>{fire ? '🔥' : '🚚'}</span>
              <strong>
                {fire ? t('signFire') : t('signShipped')} · {title}
              </strong>
              {fire && <small>{fire}</small>}
            </div>
          </Html>
        </group>
      )}

      {/* Barn name tag above the gable */}
      {session.id && (
        <group position={[0, 9, -8.2]}>
          <Html center portal={overlayRef} zIndexRange={[40, 20]}>
            <button
              type="button"
              className={['barn-tag', selected && 'selected', attention && 'attention', session.ended && 'ended', fire && 'fire', shipped && 'shipped']
                .filter(Boolean)
                .join(' ')}
              onClick={() => onSelectSession(session.id)}
            >
              <span className={`status-dot ${fire ? 'fire' : attention ? 'warn' : session.ended ? 'off' : active > 0 ? 'on' : 'off'}`} />
              <strong>{title}</strong>
              {planStatus && <span className={`tag-status st-${planStatus}`}>{planStatusText(t, planStatus)}</span>}
              <span className="tag-count">{active === 1 ? t('cowCount') : t('cowsCount', { n: active })}</span>
            </button>
          </Html>
        </group>
      )}

      {agents.map((a) => {
        const pl = placements.get(a.key);
        return pl ? (
          <Cow
            key={a.key}
            agent={a}
            placement={pl}
            selected={a.key === selectedAgentKey}
            chips={selected && detail}
            ticketKey={a.role === 'lead' ? session.ticketKey : undefined}
            onSelect={onSelectAgent}
          />
        ) : null;
      })}
    </group>
  );
});
