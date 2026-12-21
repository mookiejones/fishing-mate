import { useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { DaemonState } from "../types";
import Console from "./boat/Console";
import Hull from "./boat/Hull";
import Outboard from "./boat/Outboard";
import PolingPlatform from "./boat/PolingPlatform";
import PowerPole, { type PowerPoleInput } from "./boat/PowerPole";
import TrollingMotor, { type TrollingMotorInput } from "./boat/TrollingMotor";
import type { PowerPoleVisualState } from "./boat/kinematics";
import type { BoatPose } from "./pose";
import { telemetryPose, wrapAngle } from "./pose";
import type { MfdReadout } from "./textures";

const SNAP_DISTANCE_M = 25;

export default function Boat({
  state,
  pose,
  poleVisual,
}: {
  state: DaemonState;
  pose: MutableRefObject<BoatPose>;
  poleVisual: MutableRefObject<PowerPoleVisualState>;
}) {
  const root = useRef<THREE.Group>(null);
  const bob = useRef<THREE.Group>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const motorInput = useRef<TrollingMotorInput>({ deployed: true, steering: 0, propOn: false, speed: 0 });
  motorInput.current = {
    deployed: state.motor.stow_state !== 1,
    steering: state.motor.steering,
    propOn: state.motor.prop_on,
    speed: state.motor.speed,
  };
  const poleInput = useRef<PowerPoleInput>({ angleDeg: state.power_pole.angle_deg, state: state.power_pole.state });
  poleInput.current = { angleDeg: state.power_pole.angle_deg, state: state.power_pole.state };
  const mfd = useRef<MfdReadout>({
    headingDeg: 0,
    sogMph: 0,
    depthM: 0,
    propOn: false,
    speed: 0,
    spotLock: false,
    poleState: "stowed",
  });

  // Runs before OrbitControls (-1) and the camera rig so everything reads this frame's pose.
  useFrame(({ clock }, dt) => {
    const s = stateRef.current;
    const target = telemetryPose(s.boat.x_m, s.boat.y_m, s.boat.heading_deg);
    const p = pose.current;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) / 0.14);
    if (Math.hypot(target.x - p.x, target.z - p.z) > SNAP_DISTANCE_M) {
      p.x = target.x;
      p.z = target.z;
      p.yaw = target.yaw;
    } else {
      p.x += (target.x - p.x) * k;
      p.z += (target.z - p.z) * k;
      p.yaw = wrapAngle(p.yaw + wrapAngle(target.yaw - p.yaw) * k);
    }
    p.speedMps = s.boat.sog_mps;
    if (root.current) {
      root.current.position.set(p.x, 0, p.z);
      root.current.rotation.y = p.yaw;
    }
    if (bob.current) {
      const t = clock.elapsedTime;
      bob.current.position.y = Math.sin(t * 1.3) * 0.012 + Math.sin(t * 2.1 + 1) * 0.006;
      bob.current.rotation.z = Math.sin(t * 0.9) * 0.008;
      bob.current.rotation.x = Math.sin(t * 1.1 + 0.4) * 0.006 - Math.min(p.speedMps, 3) * 0.006;
    }
    mfd.current = {
      headingDeg: s.boat.heading_deg,
      sogMph: s.boat.sog_mph,
      depthM: s.boat.depth_m,
      propOn: s.motor.prop_on,
      speed: s.motor.speed,
      spotLock: s.motor.spot_lock,
      poleState: poleVisual.current,
    };
  }, -2);

  return (
    <group ref={root}>
      <group ref={bob}>
        <Hull />
        <Console readout={mfd} />
        <TrollingMotor input={motorInput} />
        <PolingPlatform />
        <Outboard />
        <PowerPole input={poleInput} visualState={poleVisual} />
      </group>
    </group>
  );
}
