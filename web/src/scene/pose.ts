import * as THREE from "three";

/** Smoothed render pose of the boat in world space (x east, -z north, yaw about +Y). */
export interface BoatPose {
  x: number;
  z: number;
  yaw: number;
  speedMps: number;
}

export function telemetryPose(xM: number, yM: number, headingDeg: number): { x: number; z: number; yaw: number } {
  return { x: xM, z: -yM, yaw: THREE.MathUtils.degToRad(-headingDeg) };
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Boat-local point -> world point for a pose. */
export function localToWorld(pose: Pick<BoatPose, "x" | "z" | "yaw">, local: THREE.Vector3, out = new THREE.Vector3()) {
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return out.set(pose.x + local.x * c + local.z * s, local.y, pose.z - local.x * s + local.z * c);
}

export function worldToLocal(pose: Pick<BoatPose, "x" | "z" | "yaw">, world: THREE.Vector3, out = new THREE.Vector3()) {
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  const dx = world.x - pose.x;
  const dz = world.z - pose.z;
  return out.set(dx * c - dz * s, world.y, dx * s + dz * c);
}
