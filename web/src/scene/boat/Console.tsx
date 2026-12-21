import { memo, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { drawMfd, mfdCanvas, type MfdReadout } from "../textures";
import { cockpitFloorY, stationZ } from "./hullGeometry";
import { boatMaterials } from "./materials";
import { PathTube, Tube } from "./parts";

export const CONSOLE_S = 0.41;

const BODY_W = 0.74;
const BODY_H = 0.8;
const BODY_D = 0.62;
const DASH_TILT = 0.55;

/** Glowing Simrad GO XSE 9 (9" class) screen, redrawn a few times a second. */
function SimradMfd({ readout }: { readout: MutableRefObject<MfdReadout> }) {
  const [el, ctx] = useMemo(() => mfdCanvas(), []);
  const tex = useMemo(() => {
    const t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [el]);
  const last = useRef(-1);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (t - last.current < 0.25) return;
    last.current = t;
    drawMfd(ctx, el.width, el.height, readout.current, t);
    tex.needsUpdate = true;
  });
  const m = boatMaterials();
  return (
    <group>
      <RoundedBox args={[0.27, 0.17, 0.04]} radius={0.01} material={m.blackPlastic} />
      <mesh position={[0, 0.004, 0.0205]}>
        <planeGeometry args={[0.232, 0.138]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      <pointLight position={[0, 0, 0.12]} intensity={0.25} distance={0.6} color="#9fd7ff" />
    </group>
  );
}

function HelmWheel() {
  const m = boatMaterials();
  return (
    <group>
      <mesh material={m.stainless}>
        <torusGeometry args={[0.16, 0.011, 10, 48]} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} rotation={[0, 0, (i * Math.PI * 2) / 3]} position={[0, 0, 0]} material={m.stainless}>
          <boxGeometry args={[0.008, 0.32, 0.008]} />
        </mesh>
      ))}
      <mesh rotation={[Math.PI / 2, 0, 0]} material={m.blackPlastic}>
        <cylinderGeometry args={[0.03, 0.035, 0.05, 18]} />
      </mesh>
      <mesh position={[0, 0, -0.08]} rotation={[Math.PI / 2, 0, 0]} material={m.stainless}>
        <cylinderGeometry args={[0.012, 0.012, 0.12, 10]} />
      </mesh>
    </group>
  );
}

function Throttle() {
  const m = boatMaterials();
  return (
    <group>
      <RoundedBox args={[0.07, 0.16, 0.18]} radius={0.02} material={m.blackPlastic} />
      <group position={[0.04, 0.03, 0]} rotation={[-0.45, 0, 0]}>
        <mesh position={[0.02, 0.1, 0]} material={m.stainless}>
          <cylinderGeometry args={[0.009, 0.009, 0.2, 10]} />
        </mesh>
        <mesh position={[0.02, 0.21, 0]} rotation={[0, 0, Math.PI / 2]} material={m.blackPlastic}>
          <capsuleGeometry args={[0.018, 0.07, 4, 10]} />
        </mesh>
      </group>
    </group>
  );
}

function Console({ readout }: { readout: MutableRefObject<MfdReadout> }) {
  const m = boatMaterials();
  const floor = cockpitFloorY(CONSOLE_S);
  const z = stationZ(CONSOLE_S);
  const dashY = BODY_H + 0.08;
  const railPts = useMemo<[number, number, number][]>(
    () => [
      [-0.34, dashY - 0.05, 0.16],
      [-0.36, dashY + 0.18, 0.02],
      [-0.33, dashY + 0.48, -0.16],
      [0, dashY + 0.5, -0.18],
      [0.33, dashY + 0.48, -0.16],
      [0.36, dashY + 0.18, 0.02],
      [0.34, dashY - 0.05, 0.16],
    ],
    [dashY],
  );
  return (
    <group position={[0, floor, z]}>
      <RoundedBox args={[BODY_W, BODY_H, BODY_D]} radius={0.05} smoothness={4} position={[0, BODY_H / 2, 0]} material={m.liner} castShadow receiveShadow />
      {/* Toe kick and access door seams. */}
      <mesh position={[0, 0.03, BODY_D / 2 + 0.002]} material={m.rubRail}>
        <boxGeometry args={[BODY_W - 0.08, 0.05, 0.004]} />
      </mesh>
      <mesh position={[0, 0.4, BODY_D / 2 + 0.003]} material={m.riptideGrey}>
        <boxGeometry args={[0.42, 0.42, 0.002]} />
      </mesh>
      <mesh position={[0, 0.4, BODY_D / 2 + 0.005]} material={m.liner}>
        <boxGeometry args={[0.41, 0.41, 0.002]} />
      </mesh>
      {/* Sloped dash pod. */}
      <group position={[0, dashY, 0.04]} rotation={[DASH_TILT, 0, 0]}>
        <RoundedBox args={[BODY_W - 0.02, 0.1, 0.5]} radius={0.04} material={m.liner} castShadow />
        <group position={[-0.08, 0.065, -0.02]} rotation={[-Math.PI / 2, 0, 0]}>
          <SimradMfd readout={readout} />
        </group>
        <group position={[0.22, 0.09, 0.08]} rotation={[-Math.PI / 2 + 0.25, 0, 0]}>
          <HelmWheel />
        </group>
        {/* Switch panel. */}
        <mesh position={[-0.08, 0.052, 0.19]} rotation={[-Math.PI / 2, 0, 0]} material={m.blackPlastic}>
          <planeGeometry args={[0.26, 0.06]} />
        </mesh>
      </group>
      {/* Smoked acrylic windscreen leaning aft. */}
      <mesh position={[0, dashY + 0.27, -0.15]} rotation={[0.32, 0, 0]} material={m.smokedAcrylic}>
        <planeGeometry args={[0.64, 0.42]} />
      </mesh>
      <PathTube points={railPts} radius={0.016} material={m.stainless} tubularSegments={80} />
      <Tube from={[-0.36, dashY + 0.05, -0.2]} to={[-0.36, dashY + 0.18, 0.02]} radius={0.012} material={m.stainless} />
      <Tube from={[0.36, dashY + 0.05, -0.2]} to={[0.36, dashY + 0.18, 0.02]} radius={0.012} material={m.stainless} />
      <group position={[BODY_W / 2 + 0.035, BODY_H - 0.1, 0.1]}>
        <Throttle />
      </group>
      {/* Cooler / front seat ahead of the console. */}
      <group position={[0, 0, -BODY_D / 2 - 0.36]}>
        <RoundedBox args={[0.72, 0.42, 0.42]} radius={0.04} position={[0, 0.21, 0]} material={m.cooler} castShadow receiveShadow />
        <RoundedBox args={[0.74, 0.06, 0.44]} radius={0.025} position={[0, 0.44, 0]} material={m.coolerLid} castShadow />
        {[-0.38, 0.38].map((x) => (
          <mesh key={x} position={[x, 0.33, 0]} material={m.blackPlastic}>
            <boxGeometry args={[0.03, 0.05, 0.16]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export default memo(Console);
