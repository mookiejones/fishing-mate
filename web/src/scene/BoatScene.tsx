import { useEffect, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls, Sky } from "@react-three/drei";
import * as THREE from "three";
import type { DaemonState } from "../types";
import Boat from "./Boat";
import CameraRig, { type CameraPresetId } from "./CameraRig";
import Water, { FOG_FAR, FOG_NEAR, HORIZON_COLOR, type WakeInput } from "./Water";
import type { PowerPoleVisualState } from "./boat/kinematics";
import { telemetryPose, type BoatPose } from "./pose";
import Lagoon from "./world/Lagoon";
import { SUN_DIRECTION } from "./world/layout";

export interface SceneLayers {
  vectors: boolean;
  wake: boolean;
  grid: boolean;
}

const SUN = new THREE.Vector3(...SUN_DIRECTION).normalize();
const SKY_SUN: [number, number, number] = [SUN.x * 100, SUN.y * 100, SUN.z * 100];

function Vectors({ state }: { state: DaemonState }) {
  const heading = (state.boat.heading_deg * Math.PI) / 180;
  const cog = (state.boat.cog_deg * Math.PI) / 180;
  const hLen = 6;
  const cLen = 4.5;
  return (
    <group position={[state.boat.x_m, 0.06, -state.boat.y_m]}>
      <mesh position={[(Math.sin(heading) * hLen) / 2, 0, (-Math.cos(heading) * hLen) / 2]} rotation={[0, -heading, 0]}>
        <boxGeometry args={[0.07, 0.03, hLen]} />
        <meshBasicMaterial color="#ffd166" toneMapped={false} />
      </mesh>
      <mesh position={[(Math.sin(cog) * cLen) / 2, 0.02, (-Math.cos(cog) * cLen) / 2]} rotation={[0, -cog, 0]}>
        <boxGeometry args={[0.06, 0.03, cLen]} />
        <meshBasicMaterial color="#7fdbff" toneMapped={false} />
      </mesh>
    </group>
  );
}

function SpotLockRing({ state }: { state: DaemonState }) {
  const target = state.boat.spot_lock_target;
  if (!target || !state.motor.spot_lock) return null;
  return (
    <mesh position={[target.x_m, 0.08, -target.y_m]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[1.3, 1.55, 48]} />
      <meshBasicMaterial color="#3ddc97" transparent opacity={0.85} toneMapped={false} />
    </mesh>
  );
}

/** Sun with a tight shadow frustum that follows the boat. */
function SunLight({ pose }: { pose: MutableRefObject<BoatPose> }) {
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const p = pose.current;
    l.position.set(p.x + SUN.x * 40, SUN.y * 40, p.z + SUN.z * 40);
    l.target.position.set(p.x, 0, p.z);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      intensity={2.6}
      color="#fff4e0"
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-camera-left={-9}
      shadow-camera-right={9}
      shadow-camera-top={9}
      shadow-camera-bottom={-9}
      shadow-camera-near={5}
      shadow-camera-far={90}
    />
  );
}

export default function BoatScene({
  state,
  preset,
  layers,
  onPoleVisualState,
}: {
  state: DaemonState;
  preset: CameraPresetId;
  layers: SceneLayers;
  onPoleVisualState?: (s: PowerPoleVisualState) => void;
}) {
  const initial = telemetryPose(state.boat.x_m, state.boat.y_m, state.boat.heading_deg);
  const pose = useRef<BoatPose>({ ...initial, speedMps: state.boat.sog_mps });
  const poleVisual = useRef<PowerPoleVisualState>("stowed");
  const wake = useRef<WakeInput>({ enabled: true, propOn: false, propSpeed: 0, deployed: true });
  wake.current = {
    enabled: layers.wake,
    propOn: state.motor.prop_on,
    propSpeed: state.motor.speed,
    deployed: state.motor.stow_state !== 1,
  };

  const report = useRef(onPoleVisualState);
  report.current = onPoleVisualState;
  useEffect(() => {
    let last: PowerPoleVisualState | null = null;
    const id = window.setInterval(() => {
      if (poleVisual.current !== last) {
        last = poleVisual.current;
        report.current?.(last);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, []);

  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ position: [initial.x + 6, 4, initial.z + 10], fov: 50, near: 0.05, far: 2000 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
    >
      <fog attach="fog" args={[HORIZON_COLOR, FOG_NEAR, FOG_FAR]} />
      <Sky sunPosition={SKY_SUN} turbidity={3.2} rayleigh={0.9} mieCoefficient={0.004} mieDirectionalG={0.86} distance={4500} />
      {/* Offline PBR reflections: the env map is rendered from the sky and soft panels, no HDR download. */}
      <Environment resolution={256} frames={1}>
        <Sky sunPosition={SKY_SUN} turbidity={3.2} rayleigh={0.9} mieCoefficient={0.004} mieDirectionalG={0.86} distance={4500} />
        <Lightformer form="rect" intensity={1.4} color="#bfe8e4" position={[0, -4, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[40, 40, 1]} />
        <Lightformer form="circle" intensity={6} color="#fff4e0" position={SKY_SUN.map((v) => v * 0.2) as [number, number, number]} scale={6} />
      </Environment>
      <hemisphereLight args={["#cfe9ff", "#3aa69a", 0.55]} />
      <SunLight pose={pose} />
      <Water pose={pose} wake={wake} />
      <Lagoon />
      <Boat state={state} pose={pose} poleVisual={poleVisual} />
      {layers.vectors && <Vectors state={state} />}
      <SpotLockRing state={state} />
      {layers.grid && <gridHelper args={[80, 40, "#2d6a7a", "#1b4652"]} position={[0, 0.03, 0]} />}
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={0.6}
        maxDistance={260}
        maxPolarAngle={Math.PI / 2 - 0.03}
      />
      <CameraRig preset={preset} pose={pose} />
    </Canvas>
  );
}
