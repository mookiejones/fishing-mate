import { memo } from "react";
import { RoundedBox } from "@react-three/drei";
import { HALF_LOA, deckY, stationAtZ } from "./hullGeometry";
import { boatMaterials } from "./materials";
import { PathTube, Tube } from "./parts";

export const PLATFORM_TOP_Y = 1.78;
export const PLATFORM_CENTER_Z = HALF_LOA + 0.07;
const TOP_W = 0.86;
const TOP_D = 0.72;
const LEG_R = 0.024;

type V3 = [number, number, number];

/** Reolink Duo-style dual-lens PoE dome (Ø5.4" x 3.9"), hung under the deck. */
function DomeCamera({ position, facing }: { position: V3; facing: 1 | -1 }) {
  const m = boatMaterials();
  return (
    <group position={position} rotation={[0, facing === 1 ? 0 : Math.PI, 0]}>
      <mesh material={m.cameraBody} castShadow>
        <cylinderGeometry args={[0.069, 0.069, 0.035, 28]} />
      </mesh>
      <mesh position={[0, -0.018, 0]} rotation={[Math.PI, 0, 0]} material={m.cameraDome}>
        <sphereGeometry args={[0.055, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {[-0.018, 0.018].map((x) => (
        <mesh key={x} position={[x, -0.045, -0.035]} material={m.blackPlastic}>
          <sphereGeometry args={[0.011, 10, 8]} />
        </mesh>
      ))}
    </group>
  );
}

function PolingPlatform() {
  const m = boatMaterials();
  const zf = PLATFORM_CENTER_Z - TOP_D / 2;
  const za = PLATFORM_CENTER_Z + TOP_D / 2;
  const footFwdZ = HALF_LOA - 0.64;
  const footAftZ = HALF_LOA - 0.06;
  const yFwd = deckY(stationAtZ(footFwdZ));
  const yAft = deckY(stationAtZ(footAftZ));
  const y = PLATFORM_TOP_Y;
  const hx = TOP_W / 2 - 0.03;
  const legs: [V3, V3][] = [
    [[-0.8, yFwd, footFwdZ], [-hx, y - 0.03, zf + 0.03]],
    [[0.8, yFwd, footFwdZ], [hx, y - 0.03, zf + 0.03]],
    [[-0.8, yAft, footAftZ], [-hx, y - 0.03, za - 0.03]],
    [[0.8, yAft, footAftZ], [hx, y - 0.03, za - 0.03]],
  ];
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const braceT = 0.45;
  const stepPoint = lerp(legs[1][0], legs[1][1], 0.42);
  const cable: V3[] = [
    [-0.06, y - 0.06, PLATFORM_CENTER_Z - 0.16],
    [-hx + 0.02, y - 0.06, zf + 0.06],
    lerp(legs[0][1], legs[0][0], 0.35),
    lerp(legs[0][1], legs[0][0], 0.8),
    [legs[0][0][0] + 0.03, legs[0][0][1] + 0.01, legs[0][0][2] - 0.05],
  ];
  return (
    <group>
      {legs.map(([a, b], i) => (
        <group key={i}>
          <Tube from={a} to={b} radius={LEG_R} material={m.aluminum} />
          <mesh position={a} material={m.aluminum}>
            <cylinderGeometry args={[0.05, 0.055, 0.02, 16]} />
          </mesh>
        </group>
      ))}
      <Tube from={lerp(legs[0][0], legs[0][1], braceT)} to={lerp(legs[1][0], legs[1][1], braceT)} radius={0.018} material={m.aluminum} />
      <Tube from={lerp(legs[2][0], legs[2][1], braceT)} to={lerp(legs[3][0], legs[3][1], braceT)} radius={0.018} material={m.aluminum} />
      <Tube from={lerp(legs[0][0], legs[0][1], 0.62)} to={lerp(legs[2][0], legs[2][1], 0.62)} radius={0.016} material={m.aluminum} />
      <Tube from={lerp(legs[1][0], legs[1][1], 0.62)} to={lerp(legs[3][0], legs[3][1], 0.62)} radius={0.016} material={m.aluminum} />
      {/* Side step on the starboard forward leg. */}
      <group position={stepPoint}>
        <RoundedBox args={[0.22, 0.025, 0.16]} radius={0.008} position={[-0.06, 0, 0]} material={m.nonSkid} castShadow />
      </group>
      {/* Non-skid top deck in a welded aluminum frame. */}
      <RoundedBox args={[TOP_W, 0.04, TOP_D]} radius={0.012} position={[0, y, PLATFORM_CENTER_Z]} material={m.nonSkid} castShadow receiveShadow />
      <PathTube
        closed
        radius={0.02}
        material={m.aluminum}
        points={[
          [-TOP_W / 2, y - 0.01, zf],
          [TOP_W / 2, y - 0.01, zf],
          [TOP_W / 2, y - 0.01, za],
          [-TOP_W / 2, y - 0.01, za],
        ]}
        tubularSegments={48}
      />
      {/* Dual back-to-back 180-degree IP67 PoE domes for 360-degree coverage. */}
      <DomeCamera position={[0, y - 0.04, PLATFORM_CENTER_Z - 0.16]} facing={1} />
      <DomeCamera position={[0, y - 0.04, PLATFORM_CENTER_Z + 0.16]} facing={-1} />
      <PathTube points={cable} radius={0.006} material={m.cable} tubularSegments={60} />
    </group>
  );
}

export default memo(PolingPlatform);
