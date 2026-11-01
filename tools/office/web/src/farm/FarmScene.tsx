// The 3D farm: one barn per session, cows for agents. Orthographic "isometric" camera with map controls
// (drag to pan, right-drag to rotate, wheel to zoom), day/night lighting, and camera requests from the toolbar.
import { MapControls, OrthographicCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useT } from '../i18n';
import { byFirstSeen, fireReason, newestByTicket, pickSession, sessionPlanStatus, useOfficeStore } from '../store/office';
import type { AgentView, PlanView, SessionView } from '../types';
import { Barn } from './Barn';
import { Farm } from './Farm';
import { applyNight } from './kit';
import { overlayRef, useView } from './view';
import { BARN_D, BARN_W, barnBounds, barnSessions, barnSlots, type Bounds, type Vec2 } from './world';

interface Controls {
  target: THREE.Vector3;
  update: () => void;
  addEventListener: (type: 'start', fn: () => void) => void;
  removeEventListener: (type: 'start', fn: () => void) => void;
}

const OFFSET = new THREE.Vector3(1, 1.15, 1.25).normalize().multiplyScalar(160);

/** Reuses the previous array when its items are the same objects, so memoized barns skip re-rendering. */
function useStable<T>(groups: Map<string, T[]>): Map<string, T[]> {
  const prev = useRef(new Map<string, T[]>());
  const out = new Map<string, T[]>();
  for (const [k, list] of groups) {
    const old = prev.current.get(k);
    out.set(k, old && old.length === list.length && old.every((v, i) => v === list[i]) ? old : list);
  }
  prev.current = out;
  return out;
}

function Lights({ night, bounds }: { night: boolean; bounds: Bounds }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 45;
  useEffect(() => {
    const cam = light.current?.shadow.camera;
    if (!cam) return;
    cam.left = -span;
    cam.right = span;
    cam.top = span;
    cam.bottom = -span;
    cam.near = 1;
    cam.far = 400;
    cam.updateProjectionMatrix();
  }, [span]);
  useEffect(() => applyNight(night), [night]);
  return (
    <>
      <color attach="background" args={[night ? '#0c1322' : '#a8d8f0']} />
      <fog attach="fog" args={[night ? '#0c1322' : '#bfe2f2', 230, 520]} />
      <hemisphereLight args={night ? ['#5d6fae', '#151a26', 0.5] : ['#dff0ff', '#6d8a4a', 1.05]} />
      <ambientLight intensity={night ? 0.12 : 0.12} />
      <primitive object={target} position={[cx, 0, cz]} />
      <directionalLight
        ref={light}
        target={target}
        position={[cx + 60, 110, cz + 45]}
        color={night ? '#a8bcff' : '#fff1d6'}
        intensity={night ? 0.55 : 2.4}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
    </>
  );
}

/** Zoom at which an axis-aligned box fills the viewport (with a margin), for the current view direction. */
function fitZoom(camera: THREE.Camera, size: { width: number; height: number }, b: Bounds, height = 4): number {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  let minR = Infinity;
  let maxR = -Infinity;
  let minU = Infinity;
  let maxU = -Infinity;
  for (const x of [b.minX, b.maxX]) {
    for (const z of [b.minZ, b.maxZ]) {
      for (const y of [0, height]) {
        const p = new THREE.Vector3(x, y, z);
        const r = p.dot(right);
        const u = p.dot(up);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
      }
    }
  }
  return Math.min(size.width / (maxR - minR), size.height / (maxU - minU)) * 0.88;
}

function barnBox(o: Vec2): Bounds {
  return { minX: o.x - BARN_W / 2, maxX: o.x + BARN_W / 2, minZ: o.z - BARN_D / 2 - 2, maxZ: o.z + BARN_D / 2 };
}

function CameraRig({ slots, bounds, selectedId }: { slots: Map<string, Vec2>; bounds: Bounds; selectedId: string | null }) {
  const { camera, size, gl, scene } = useThree();
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const request = useView((s) => s.request);
  const setZoomPct = useView((s) => s.setZoomPct);
  const setCapture = useView((s) => s.setCapture);
  const setZoomBy = useView((s) => s.setZoomBy);
  const goal = useRef<{ target: THREE.Vector3; zoom: number } | null>(null);
  const handled = useRef(0);
  const started = useRef(false);
  const lastPct = useRef(0);
  const ortho = camera as THREE.OrthographicCamera;

  const unit = useCallback(() => fitZoom(camera, size, barnBox({ x: 0, z: 0 })), [camera, size]);

  const aim = useCallback(
    (b: Bounds) => {
      const target = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
      goal.current = { target, zoom: THREE.MathUtils.clamp(fitZoom(camera, size, b), 2, 80) };
    },
    [camera, size],
  );

  useEffect(() => {
    setCapture(() => {
      gl.render(scene, camera);
      return gl.domElement.toDataURL('image/png');
    });
    return () => setCapture(null);
  }, [gl, scene, camera, setCapture]);

  useEffect(() => {
    if (!controls) return;
    const cancel = () => {
      goal.current = null;
    };
    controls.addEventListener('start', cancel);
    return () => controls.removeEventListener('start', cancel);
  }, [controls]);

  // First view: the selected barn when there is one, otherwise the whole farm.
  useEffect(() => {
    if (started.current || !controls) return;
    started.current = true;
    const o = selectedId ? slots.get(selectedId) : undefined;
    aim(o ? barnBox(o) : bounds);
    if (goal.current) {
      controls.target.copy(goal.current.target);
      camera.position.copy(goal.current.target).add(OFFSET);
      ortho.zoom = goal.current.zoom;
      ortho.updateProjectionMatrix();
    }
  }, [controls, slots, bounds, selectedId, aim, camera, ortho]);

  useEffect(() => {
    if (!request || request.seq === handled.current) return;
    handled.current = request.seq;
    if (request.kind === 'fit') aim(bounds);
    else if (request.kind === 'focus') {
      const o = slots.get(request.sessionId);
      if (o) aim(barnBox(o));
    }
  }, [request, aim, bounds, slots]);

  useEffect(() => {
    if (!controls) return;
    setZoomBy((factor) => {
      const from = goal.current ?? { target: controls.target.clone(), zoom: ortho.zoom };
      goal.current = { target: from.target, zoom: THREE.MathUtils.clamp(from.zoom * factor, 2, 80) };
    });
    return () => setZoomBy(null);
  }, [controls, ortho, setZoomBy]);

  useFrame((_, delta) => {
    if (controls && goal.current) {
      const k = 1 - Math.exp(-delta * 6);
      const offset = camera.position.clone().sub(controls.target);
      controls.target.lerp(goal.current.target, k);
      camera.position.copy(controls.target).add(offset);
      ortho.zoom += (goal.current.zoom - ortho.zoom) * k;
      ortho.updateProjectionMatrix();
      controls.update();
      if (controls.target.distanceTo(goal.current.target) < 0.05 && Math.abs(ortho.zoom - goal.current.zoom) < 0.01) {
        goal.current = null;
      }
    }
    const pct = Math.round((ortho.zoom / unit()) * 100);
    if (pct !== lastPct.current) {
      lastPct.current = pct;
      setZoomPct(pct);
    }
  });
  return null;
}

export function FarmScene() {
  const sessionsMap = useOfficeStore((s) => s.sessions);
  const agentsMap = useOfficeStore((s) => s.agents);
  const plans = useOfficeStore((s) => s.plans);
  const runs = useOfficeStore((s) => s.runs);
  const selectedSessionId = useOfficeStore((s) => s.selectedSessionId);
  const selectedAgentKey = useOfficeStore((s) => s.selectedAgentKey);
  const selectSession = useOfficeStore((s) => s.selectSession);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const night = useView((s) => s.night);
  const labels = useView((s) => s.labels);
  const ask = useView((s) => s.ask);
  const detail = useView((s) => s.zoomPct >= 55);
  const allBarns = useView((s) => s.allBarns);
  const t = useT();

  // One barn mode: only the selected session's barn (by default the one working on the open ticket).
  const barns = useMemo(() => {
    if (allBarns) return barnSessions(Object.values(sessionsMap));
    const id = selectedSessionId ?? pickSession(sessionsMap, null, plans);
    const s = id ? sessionsMap[id] : undefined;
    return s ? [s] : [];
  }, [sessionsMap, allBarns, selectedSessionId, plans]);
  const idKey = barns.map((b) => b.id).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slots = useMemo(() => barnSlots(barns.map((b) => b.id)), [idKey]);
  const bounds = useMemo(() => barnBounds(slots), [slots]);
  const slotList = useMemo(() => [...slots.values()], [slots]);

  const agentGroups = useStable(
    useMemo(() => {
      const m = new Map<string, AgentView[]>();
      for (const a of Object.values(agentsMap)) {
        const list = m.get(a.sessionId) ?? [];
        list.push(a);
        m.set(a.sessionId, list);
      }
      for (const list of m.values()) list.sort(byFirstSeen);
      return m;
    }, [agentsMap]),
  );
  const waitingGroups = useStable(
    useMemo(() => {
      const m = new Map<string, PlanView[]>();
      for (const s of barns) {
        m.set(
          s.id,
          plans.filter((p) => p.status === 'WAITING_APPROVAL' && (p.cwd && s.cwd ? p.cwd === s.cwd : p.project === s.project)),
        );
      }
      return m;
    }, [barns, plans]),
  );

  // Switching between one barn and all barns, or to another barn in one barn mode: frame what is shown now.
  useEffect(() => {
    ask({ kind: 'fit' });
  }, [allBarns, ask]);
  useEffect(() => {
    if (!useView.getState().allBarns) ask({ kind: 'fit' });
  }, [idKey, ask]);

  const planStatus = (s: SessionView) => sessionPlanStatus(s, plans);
  const title = (s: SessionView) => s.ticketKey ?? runs.find((r) => r.sessionId === s.id)?.ticketKey ?? t('noTicket');
  const newest = useMemo(() => newestByTicket(Object.values(sessionsMap)), [sessionsMap]);
  const shipped = (s: SessionView) => planStatus(s) === 'DONE' && newest.get(s.ticketKey ?? '') === s.id;

  const onSelectSession = useCallback(
    (id: string) => {
      selectSession(id);
      ask({ kind: 'focus', sessionId: id });
    },
    [selectSession, ask],
  );
  const noop = useCallback(() => {}, []);
  const empty: AgentView[] = useMemo(() => [], []);
  const placeholder: SessionView = useMemo(
    () => ({ id: '', project: t('waitingForClaude'), cwd: '', firstSeen: '', lastSeen: '', ended: true }),
    [t],
  );

  return (
    <div className="scene">
      <Canvas shadows="percentage" flat dpr={[1, 1.75]} gl={{ antialias: true }} onPointerMissed={() => selectAgent(null)}>
        <OrthographicCamera makeDefault position={OFFSET.toArray()} zoom={8} near={0.1} far={2000} />
        <MapControls
          makeDefault
          enableDamping
          dampingFactor={0.12}
          minZoom={2}
          maxZoom={80}
          minPolarAngle={0.35}
          maxPolarAngle={1.22}
        />
        <Lights night={night} bounds={bounds} />
        <Farm bounds={bounds} slots={slotList} night={night} />
        {barns.length === 0 ? (
          <Barn
            session={placeholder}
            title=""
            origin={{ x: 0, z: 0 }}
            agents={empty}
            waiting={[]}
            selected={false}
            selectedAgentKey={null}
            labels={false}
            detail={false}
            night={night}
            onSelectSession={noop}
            onSelectAgent={noop}
          />
        ) : (
          barns.map((s) => (
            <Barn
              key={s.id}
              session={s}
              title={title(s)}
              fire={fireReason(s, runs, plans)}
              shipped={shipped(s)}
              origin={slots.get(s.id)!}
              agents={agentGroups.get(s.id) ?? empty}
              waiting={waitingGroups.get(s.id) ?? []}
              planStatus={planStatus(s)}
              selected={s.id === selectedSessionId}
              selectedAgentKey={selectedAgentKey}
              labels={labels}
              detail={detail}
              night={night}
              onSelectSession={onSelectSession}
              onSelectAgent={selectAgent}
            />
          ))
        )}
        <CameraRig slots={slots} bounds={bounds} selectedId={selectedSessionId} />
      </Canvas>
      <div
        className="scene-overlay"
        ref={(el) => {
          if (el) overlayRef.current = el;
        }}
      />
      {barns.length === 0 && (
        <div className="scene-empty">
          <strong>{t('emptyTitle')}</strong>
          <span>{t('emptyText', { cmd: 'tools/office/scripts/replay.sh' })}</span>
        </div>
      )}
    </div>
  );
}
