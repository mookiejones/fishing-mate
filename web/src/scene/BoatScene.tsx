import { Canvas } from "@react-three/fiber";
import { OrbitControls, Sky } from "@react-three/drei";
import type { DaemonState } from "../types";
import Boat from "./Boat";
import Water from "./Water";

function Vectors({ state }: { state: DaemonState }) {
  const heading = (state.boat.heading_deg * Math.PI) / 180;
  const cog = (state.boat.cog_deg * Math.PI) / 180;
  const hx = Math.sin(heading) * 3.2;
  const hz = -Math.cos(heading) * 3.2;
  const cx = Math.sin(cog) * 2.6;
  const cz = -Math.cos(cog) * 2.6;
  return (
    <group position={[state.boat.x_m, 0.2, -state.boat.y_m]}>
      <mesh position={[hx / 2, 0.05, hz / 2]} rotation={[0, -heading, 0]}>
        <boxGeometry args={[0.06, 0.06, 3.2]} />
        <meshBasicMaterial color="#ffd166" />
      </mesh>
      <mesh position={[cx / 2, 0.12, cz / 2]} rotation={[0, -cog, 0]}>
        <boxGeometry args={[0.05, 0.05, 2.6]} />
        <meshBasicMaterial color="#7fdbff" />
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
      <meshBasicMaterial color="#3ddc97" transparent opacity={0.85} />
    </mesh>
  );
}

export default function BoatScene({ state }: { state: DaemonState }) {
  return (
    <Canvas camera={{ position: [8, 7, 10], fov: 50 }} shadows>
      <color attach="background" args={["#87b7d6"]} />
      <Sky sunPosition={[40, 18, 20]} turbidity={6} rayleigh={1.2} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[12, 16, 8]} intensity={1.15} castShadow />
      <Water />
      <Boat state={state} />
      <Vectors state={state} />
      <SpotLockRing state={state} />
      <OrbitControls makeDefault target={[state.boat.x_m, 0.4, -state.boat.y_m]} />
      <gridHelper args={[80, 40, "#2d6a7a", "#1b4652"]} position={[0, 0.01, 0]} />
    </Canvas>
  );
}
