// The cattle truck that parks in front of a barn when its ticket is shipped: big enough to spot from across the
// room. Cab toward +x, slatted stock box behind it with cows looking out, headlights blinking, engine idling.
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { glow, Inst, P, type InstanceItem, type V3 } from './kit';

const CAB = '#2f6fd6';
const CAB_DARK = '#244f9e';
const SLAT = '#c98b4e';
const SLAT_DARK = '#8a5a2e';

function CowHead({ p, r = 0, spot = true }: { p: V3; r?: number; spot?: boolean }) {
  return (
    <group position={p} rotation={[0, r, 0]}>
      <P p={[0, 0, 0]} s={[0.75, 0.7, 0.8]} c="#f3efe6" />
      {spot && <P p={[0.2, 0.2, -0.05]} s={[0.4, 0.32, 0.5]} c="#2b2724" cast={false} />}
      <P p={[0, -0.18, 0.45]} s={[0.6, 0.36, 0.22]} c="#f0a8a2" />
      <P p={[-0.18, 0.08, 0.41]} s={[0.1, 0.1, 0.04]} c="#1d1a19" cast={false} />
      <P p={[0.18, 0.08, 0.41]} s={[0.1, 0.1, 0.04]} c="#1d1a19" cast={false} />
      <P p={[-0.48, 0.18, 0]} s={[0.26, 0.12, 0.2]} c="#f0a8a2" cast={false} />
      <P p={[0.48, 0.18, 0]} s={[0.26, 0.12, 0.2]} c="#f0a8a2" cast={false} />
      <P geo="cone4" p={[-0.25, 0.48, -0.05]} s={[0.1, 0.25, 0.1]} c="#efe3c2" cast={false} />
      <P geo="cone4" p={[0.25, 0.48, -0.05]} s={[0.1, 0.25, 0.1]} c="#efe3c2" cast={false} />
    </group>
  );
}

export function CattleTruck({ p }: { p: V3 }) {
  const cab = useRef<THREE.Group>(null);
  const lights = useMemo(() => new THREE.MeshLambertMaterial({ color: '#fff2b0', emissive: '#fff2b0' }), []);
  const flag = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (cab.current) cab.current.position.y = Math.sin(t * 28) * 0.025;
    lights.emissiveIntensity = Math.sin(t * 4) > 0 ? 2.4 : 0.4;
    if (flag.current) flag.current.rotation.y = Math.sin(t * 3) * 0.25;
  });

  const slats = useMemo<InstanceItem[]>(() => {
    const out: InstanceItem[] = [];
    for (let x = -5.1; x <= 2.2; x += 0.9) {
      for (const z of [-1.35, 1.35]) out.push({ p: [x, 2.55, z], s: [0.16, 2.4, 0.12], c: SLAT_DARK });
    }
    for (const y of [1.85, 2.65, 3.45]) {
      for (const z of [-1.38, 1.38]) out.push({ p: [-1.45, y, z], s: [7.4, 0.22, 0.1], c: SLAT });
    }
    return out;
  }, []);

  return (
    <group position={p}>
      {/* chassis and wheels */}
      <P p={[0, 1.0, 0]} s={[11, 0.45, 2.5]} c="#2b2724" />
      {[4.0, -2.2, -3.7].map((x) =>
        [-1.3, 1.3].map((z) => (
          <group key={`${x},${z}`} position={[x, 0.68, z]} rotation={[Math.PI / 2, 0, 0]}>
            <P geo="cyl12" s={[1.36, 0.5, 1.36]} c="#1d1a19" />
            <P geo="cyl8" p={[0, z > 0 ? 0.02 : -0.02, 0]} s={[0.62, 0.52, 0.62]} c="#c9ced6" cast={false} />
          </group>
        )),
      )}
      {/* stock box */}
      <P p={[-1.45, 1.36, 0]} s={[7.6, 0.3, 2.8]} c={SLAT_DARK} />
      <Inst geo="box" items={slats} />
      <P p={[-5.2, 2.55, 0]} s={[0.2, 2.4, 2.8]} c={SLAT} />
      <P p={[2.3, 2.55, 0]} s={[0.2, 2.4, 2.8]} c={SLAT} />
      <CowHead p={[-3.6, 3.55, 1.1]} r={0.5} />
      <CowHead p={[-1.2, 3.65, -1.0]} r={2.6} spot={false} />
      <CowHead p={[0.9, 3.5, 1.15]} r={0.2} />
      {/* cab */}
      <group ref={cab}>
        <P p={[3.9, 2.35, 0]} s={[2.6, 2.3, 2.7]} c={CAB} />
        <P p={[3.9, 3.55, 0]} s={[2.4, 0.14, 2.5]} c={CAB_DARK} />
        <P p={[5.21, 2.85, 0]} s={[0.04, 1.0, 2.3]} c={glow('#bfe3ff', 0.25, 0.6)} cast={false} />
        <P p={[3.9, 2.85, 1.36]} s={[1.4, 0.9, 0.04]} c={glow('#bfe3ff', 0.25, 0.6)} cast={false} />
        <P p={[3.9, 2.85, -1.36]} s={[1.4, 0.9, 0.04]} c={glow('#bfe3ff', 0.25, 0.6)} cast={false} />
        <P p={[5.65, 1.55, 0]} s={[0.9, 1.0, 2.5]} c={CAB} />
        <P p={[6.12, 1.25, 0]} s={[0.12, 0.35, 2.6]} c="#c9ced6" />
        {[-0.85, 0.85].map((z) => (
          <P key={z} p={[6.12, 1.75, z]} s={[0.06, 0.3, 0.45]} c={lights} cast={false} />
        ))}
        {/* flag on the roof */}
        <P geo="cyl6" p={[3.2, 4.6, -1.0]} s={[0.08, 2.0, 0.08]} c="#ddd6c8" />
        <group ref={flag} position={[3.2, 5.25, -1.0]}>
          <mesh position={[0, 0, -0.55]}>
            <boxGeometry args={[0.04, 0.7, 1.1]} />
            <meshBasicMaterial color="#3ddc84" />
          </mesh>
        </group>
      </group>
    </group>
  );
}
