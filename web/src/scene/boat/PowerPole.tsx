import { useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { HALF_LOA, sheerY } from "./hullGeometry";
import {
  POLE_GEOMETRY,
  powerPolePose,
  powerPoleVisualState,
  smoothApproach,
  type PowerPoleTelemetryState,
  type PowerPoleVisualState,
} from "./kinematics";
import { boatMaterials } from "./materials";

/** Port engine bracket mount, outboard of the poling-platform aft leg. */
export const POLE_BASE: [number, number, number] = [-0.72, sheerY(0) - 0.2, HALF_LOA + 0.09];

export interface PowerPoleInput {
  angleDeg: number;
  state: PowerPoleTelemetryState;
}

const STATE_COLORS: Record<PowerPoleVisualState, string> = {
  stowed: "#3ddc97",
  transitioning: "#ffb020",
  deployed: "#ff4d4d",
};

const UP = new THREE.Vector3(0, 1, 0);
const RAM_ANCHOR = new THREE.Vector3(0, -0.12, 0.05);
const RAM_BARREL = 0.24;

function ArmPair({ material }: { material: THREE.Material }) {
  const L = POLE_GEOMETRY.armLength;
  return (
    <>
      {[-0.038, 0.038].map((x) => (
        <RoundedBox key={x} args={[0.014, 0.05, L + 0.05]} radius={0.006} position={[x, 0, L / 2]} material={material} castShadow />
      ))}
    </>
  );
}

/**
 * PRO-4120-1 style port-stern Power-Pole. Three modeled states driven by live
 * telemetry: stowed (fully up), transitioning (mid-travel, interpolated), and
 * deployed (fully down, spike in the bottom).
 */
export default function PowerPole({
  input,
  visualState,
}: {
  input: MutableRefObject<PowerPoleInput>;
  visualState: MutableRefObject<PowerPoleVisualState>;
}) {
  const m = boatMaterials();
  const lowerArm = useRef<THREE.Group>(null);
  const upperArm = useRef<THREE.Group>(null);
  const carrier = useRef<THREE.Group>(null);
  const ram = useRef<THREE.Group>(null);
  const rod = useRef<THREE.Mesh>(null);
  const led = useRef<THREE.MeshBasicMaterial>(null);
  const angle = useRef(input.current.angleDeg);
  const tmp = useRef(new THREE.Vector3());

  useFrame((_, dt) => {
    const cur = input.current;
    angle.current = smoothApproach(angle.current, cur.angleDeg, Math.min(dt, 0.1), 0.16);
    const pose = powerPolePose(angle.current);
    const vs = powerPoleVisualState(cur.angleDeg, cur.state);
    visualState.current = vs;
    if (lowerArm.current) lowerArm.current.rotation.x = -pose.armElevation;
    if (upperArm.current) upperArm.current.rotation.x = -pose.armElevation;
    if (carrier.current) carrier.current.position.set(0, pose.carrier.y, pose.carrier.z);
    if (ram.current && rod.current) {
      const mid = tmp.current.set(0, pose.carrier.y * 0.5, pose.carrier.z * 0.5);
      const dir = mid.sub(RAM_ANCHOR);
      const len = dir.length();
      ram.current.quaternion.setFromUnitVectors(UP, dir.normalize());
      const rodLen = Math.max(0.02, len - RAM_BARREL * 0.6);
      rod.current.scale.set(1, rodLen, 1);
      rod.current.position.set(0, len - rodLen / 2, 0);
    }
    if (led.current) led.current.color.set(STATE_COLORS[vs]);
  });

  const g = POLE_GEOMETRY;
  return (
    <group>
      {/* Offset bracket from the engine bracket out to the pole base. */}
      <mesh position={[(POLE_BASE[0] - 0.17) / 2, POLE_BASE[1] + 0.02, POLE_BASE[2] - 0.03]} material={m.blackAnodized} castShadow>
        <boxGeometry args={[Math.abs(POLE_BASE[0]) - 0.17, 0.08, 0.06]} />
      </mesh>
      <group position={POLE_BASE}>
        <RoundedBox args={[0.11, 0.46, 0.06]} radius={0.015} position={[0, 0.05, -0.01]} material={m.blackAnodized} castShadow />
        <mesh position={[0, 0.24, 0.025]}>
          <circleGeometry args={[0.012, 12]} />
          <meshBasicMaterial ref={led} color={STATE_COLORS.stowed} toneMapped={false} />
        </mesh>
        {[0, g.armSpacing].map((y) => (
          <mesh key={y} position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]} material={m.stainless}>
            <cylinderGeometry args={[0.014, 0.014, 0.11, 10]} />
          </mesh>
        ))}
        <group ref={lowerArm}>
          <ArmPair material={m.blackAnodized} />
        </group>
        <group ref={upperArm} position={[0, g.armSpacing, 0]}>
          <ArmPair material={m.blackAnodized} />
        </group>
        {/* Hydraulic ram from the base anchor to the lower arm. */}
        <group ref={ram} position={RAM_ANCHOR}>
          <mesh position={[0, RAM_BARREL / 2, 0]} material={m.blackAnodized}>
            <cylinderGeometry args={[0.022, 0.022, RAM_BARREL, 12]} />
          </mesh>
          <mesh ref={rod} material={m.stainless}>
            <cylinderGeometry args={[0.009, 0.009, 1, 8]} />
          </mesh>
        </group>
        {/* Spike carrier keeps the fiberglass spike vertical through the travel. */}
        <group ref={carrier}>
          <RoundedBox args={[0.1, g.armSpacing + 0.08, 0.05]} radius={0.012} position={[0, g.armSpacing / 2, 0.025]} material={m.blackAnodized} castShadow />
          <group position={[0, 0, 0.075]}>
            <mesh position={[0, (g.spikeAbove - g.spikeBelow) / 2, 0]} material={m.fiberglassSpike} castShadow>
              <cylinderGeometry args={[0.019, 0.019, g.spikeAbove + g.spikeBelow, 14]} />
            </mesh>
            <mesh position={[0, -g.spikeBelow - 0.04, 0]} rotation={[Math.PI, 0, 0]} material={m.blackPlastic}>
              <coneGeometry args={[0.02, 0.08, 12]} />
            </mesh>
            <mesh position={[0, g.spikeAbove + 0.015, 0]} material={m.blackPlastic}>
              <cylinderGeometry args={[0.024, 0.024, 0.03, 12]} />
            </mesh>
            {[0.05, g.armSpacing - 0.02].map((y) => (
              <mesh key={y} position={[0, y, 0]} material={m.blackAnodized}>
                <cylinderGeometry args={[0.03, 0.03, 0.045, 14]} />
              </mesh>
            ))}
          </group>
        </group>
      </group>
    </group>
  );
}
