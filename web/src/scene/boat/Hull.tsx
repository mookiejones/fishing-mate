import { memo, useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { textDecal } from "../textures";
import {
  COCKPIT_AFT_S,
  GUNWALE_W,
  buildCockpitFloorGeometry,
  buildCockpitWallGeometry,
  buildDeckGeometry,
  buildHatchSeamGeometry,
  buildHullGeometry,
  cockpitFloorY,
  deckY,
  halfBeam,
  hullSidePoint,
  pinstripeCurve,
  rubRailCurve,
  stationZ,
  HATCHES,
  stationAtZ,
} from "./hullGeometry";
import { boatMaterials } from "./materials";

function HullDecal({ side }: { side: 1 | -1 }) {
  const tex = useMemo(
    () => textDecal("ActionCraft", { color: "#1f2b33", italic: true, font: 'italic 800 74px "Brush Script MT", "Avenir Next", serif' }),
    [],
  );
  const p = hullSidePoint(0.13, side, 0.45);
  return (
    <mesh position={p} rotation={[0, side * (Math.PI / 2), 0]}>
      <planeGeometry args={[0.62, 0.155]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

function AftBench() {
  const m = boatMaterials();
  const s = COCKPIT_AFT_S;
  const floor = cockpitFloorY(s + 0.03);
  const top = deckY(s);
  const width = (halfBeam(s) - GUNWALE_W) * 2 - 0.04;
  const z = stationZ(s) - 0.22;
  const seatH = top - floor - 0.12;
  return (
    <group position={[0, floor, z]}>
      <RoundedBox args={[width, seatH, 0.44]} radius={0.03} position={[0, seatH / 2, 0]} material={m.liner} castShadow receiveShadow />
      <RoundedBox args={[width - 0.04, 0.09, 0.42]} radius={0.035} position={[0, seatH + 0.045, 0.01]} material={m.cushion} castShadow />
      {[-0.33, 0, 0.33].map((x) => (
        <mesh key={x} position={[x * width, seatH + 0.092, 0.01]} material={m.cushionPiping}>
          <boxGeometry args={[0.008, 0.004, 0.4]} />
        </mesh>
      ))}
      <RoundedBox args={[width - 0.04, 0.28, 0.07]} radius={0.03} position={[0, seatH + 0.2, 0.235]} material={m.cushion} />
    </group>
  );
}

function HatchLatches() {
  const m = boatMaterials();
  return (
    <>
      {HATCHES.map((h) => (
        <mesh
          key={`${h.cx}-${h.cz}`}
          position={[h.cx, deckY(stationAtZ(h.cz)) + 0.006, h.cz + h.d / 2 - 0.05]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={m.stainless}
        >
          <circleGeometry args={[0.022, 16]} />
        </mesh>
      ))}
    </>
  );
}

function Cleats() {
  const m = boatMaterials();
  const spots: [number, number][] = [
    [0.9, 0.04],
    [0.9, 0.62],
  ];
  return (
    <>
      {spots.flatMap(([f, s]) =>
        ([1, -1] as const).map((side) => (
          <group key={`${s}-${side}`} position={[side * (halfBeam(s) - 0.1) * f, deckY(s) + 0.02, stationZ(s)]}>
            <mesh material={m.stainless} rotation={[0, 0, Math.PI / 2]}>
              <capsuleGeometry args={[0.012, 0.12, 4, 8]} />
            </mesh>
          </group>
        )),
      )}
    </>
  );
}

function Hull() {
  const m = boatMaterials();
  const geoms = useMemo(
    () => ({
      hull: buildHullGeometry(),
      deck: buildDeckGeometry(),
      floor: buildCockpitFloorGeometry(),
      walls: buildCockpitWallGeometry(),
      seams: buildHatchSeamGeometry(),
      rail: new THREE.TubeGeometry(rubRailCurve(), 220, 0.026, 10, true),
      stripePort: new THREE.TubeGeometry(pinstripeCurve(-1), 120, 0.006, 6, false),
      stripeStbd: new THREE.TubeGeometry(pinstripeCurve(1), 120, 0.006, 6, false),
    }),
    [],
  );
  return (
    <group>
      <mesh geometry={geoms.hull} material={m.gelcoat} castShadow receiveShadow />
      <mesh geometry={geoms.deck} material={m.nonSkid} castShadow receiveShadow />
      <mesh geometry={geoms.floor} material={m.cockpitSole} receiveShadow />
      <mesh geometry={geoms.walls} material={m.liner} receiveShadow />
      <lineSegments geometry={geoms.seams} material={m.seam} />
      <mesh geometry={geoms.rail} material={m.rubRail} castShadow />
      <mesh geometry={geoms.stripePort} material={m.rubRail} />
      <mesh geometry={geoms.stripeStbd} material={m.rubRail} />
      <HullDecal side={1} />
      <HullDecal side={-1} />
      <AftBench />
      <HatchLatches />
      <Cleats />
    </group>
  );
}

export default memo(Hull);
