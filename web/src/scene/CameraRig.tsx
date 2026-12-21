import { useEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { IPILOT_X } from "./boat/TrollingMotor";
import { HALF_LOA } from "./boat/hullGeometry";
import { POLE_BASE } from "./boat/PowerPole";
import { PLATFORM_CENTER_Z, PLATFORM_TOP_Y } from "./boat/PolingPlatform";
import type { BoatPose } from "./pose";
import { localToWorld, worldToLocal } from "./pose";

export type CameraPresetId = "chase" | "top" | "bow" | "platform";

interface CameraPreset {
  label: string;
  /** "boat": follows position and heading; "north": follows position, north-up. */
  frame: "boat" | "north";
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  chase: { label: "Chase", frame: "boat", position: [3.2, 3.4, 11], target: [0, 0.7, -0.8] },
  top: { label: "Top-Down", frame: "north", position: [0, 30, 0.01], target: [0, 0, 0] },
  bow: { label: "Bow / i-Pilot", frame: "boat", position: [1.7, 2.3, 0.4], target: [IPILOT_X, 0.45, -HALF_LOA + 0.1] },
  platform: {
    label: "Poling Platform Cam",
    frame: "boat",
    // Operator's eye at the port edge of the platform, leaning out over the Power-Pole.
    position: [-0.5, PLATFORM_TOP_Y + 1.1, PLATFORM_CENTER_Z - 0.2],
    target: [POLE_BASE[0] - 0.15, 0.1, POLE_BASE[2] + 0.55],
  },
};

const TRANSITION_S = 1.1;

function frameToWorld(frame: CameraPreset["frame"], pose: BoatPose, local: THREE.Vector3, out: THREE.Vector3) {
  if (frame === "boat") return localToWorld(pose, local, out);
  return out.set(pose.x + local.x, local.y, pose.z + local.z);
}

function worldToFrame(frame: CameraPreset["frame"], pose: BoatPose, world: THREE.Vector3, out: THREE.Vector3) {
  if (frame === "boat") return worldToLocal(pose, world, out);
  return out.set(world.x - pose.x, world.y, world.z - pose.z);
}

/**
 * Keeps the camera attached to the boat in the active preset's frame, so
 * OrbitControls tweaks persist while the boat moves, and eases between presets.
 */
export default function CameraRig({ preset, pose }: { preset: CameraPresetId; pose: MutableRefObject<BoatPose> }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3 } | null;
  const local = useRef({ pos: new THREE.Vector3(), target: new THREE.Vector3(), valid: false });
  const transition = useRef({ active: false, start: 0, fromPos: new THREE.Vector3(), fromTarget: new THREE.Vector3() });
  const pending = useRef(true);
  const prevPose = useRef<BoatPose>({ x: 0, z: 0, yaw: 0, speedMps: 0 });
  const tmp = useRef({ a: new THREE.Vector3(), b: new THREE.Vector3() });

  useEffect(() => {
    pending.current = true;
  }, [preset]);

  useFrame(({ clock }) => {
    if (!controls) return;
    const cfg = CAMERA_PRESETS[preset];
    const p = pose.current;
    const now = clock.elapsedTime;

    if (pending.current) {
      pending.current = false;
      const tr = transition.current;
      tr.active = true;
      tr.start = now;
      worldToFrame(cfg.frame, p, camera.position, tr.fromPos);
      worldToFrame(cfg.frame, p, controls.target, tr.fromTarget);
      if (!local.current.valid) {
        tr.start = now - TRANSITION_S;
      }
    }

    const tr = transition.current;
    const { a, b } = tmp.current;
    if (tr.active) {
      const raw = Math.min(1, (now - tr.start) / TRANSITION_S);
      const e = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      local.current.pos.lerpVectors(tr.fromPos, a.set(...cfg.position), e);
      local.current.target.lerpVectors(tr.fromTarget, b.set(...cfg.target), e);
      local.current.valid = true;
      if (raw >= 1) tr.active = false;
    } else if (local.current.valid) {
      // Capture the user's orbit adjustments against the pose the camera was last placed with.
      worldToFrame(cfg.frame, prevPose.current, camera.position, local.current.pos);
      worldToFrame(cfg.frame, prevPose.current, controls.target, local.current.target);
    }
    frameToWorld(cfg.frame, p, local.current.pos, camera.position);
    frameToWorld(cfg.frame, p, local.current.target, controls.target);
    camera.lookAt(controls.target);
    Object.assign(prevPose.current, p);
  });

  return null;
}
