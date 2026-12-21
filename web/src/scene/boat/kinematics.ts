// Pure, Three.js-free kinematics for the animated boat parts so they can be
// checked offline with `npm test` (node --test). Units: metres, radians, seconds.

export type PowerPoleTelemetryState = "stowed" | "deploying" | "deployed" | "stowing";
export type PowerPoleVisualState = "stowed" | "transitioning" | "deployed";

/** Daemon-side thresholds (see physics.PowerPole); calibrated values come from Config. */
export interface PowerPoleThresholds {
  stowedMaxDeg: number;
  deployedMinDeg: number;
}

export const DEFAULT_POLE_THRESHOLDS: PowerPoleThresholds = { stowedMaxDeg: 15, deployedMinDeg: 70 };

/**
 * Collapse the daemon's four telemetry states into the three modeled states.
 * The telemetry state wins when present; the angle is the fallback.
 */
export function powerPoleVisualState(
  angleDeg: number,
  telemetry?: PowerPoleTelemetryState | null,
  thresholds: PowerPoleThresholds = DEFAULT_POLE_THRESHOLDS,
): PowerPoleVisualState {
  if (telemetry === "stowed") return "stowed";
  if (telemetry === "deployed") return "deployed";
  if (telemetry === "deploying" || telemetry === "stowing") return "transitioning";
  if (angleDeg <= thresholds.stowedMaxDeg) return "stowed";
  if (angleDeg >= thresholds.deployedMinDeg) return "deployed";
  return "transitioning";
}

/**
 * PRO-4120-1 style dual-arm (parallelogram) linkage, modeled in the boat's
 * local Y-up / +Z-aft plane at the port engine bracket.
 *
 * Telemetry angle 0° = fully up (arms folded vertical, spike standing tall
 * above the transom), 90° = fully down (arms swung aft/down, spike driven into
 * the bottom). Because both arms are the same length and parallel, the spike
 * stays vertical through the whole travel, matching the real unit.
 */
export const POLE_GEOMETRY = {
  armLength: 0.8,
  armSpacing: 0.16,
  /** Arm elevation above horizontal, aft-positive, at 0° and 90° telemetry. */
  stowedElevationRad: (82 * Math.PI) / 180,
  deployedElevationRad: (-38 * Math.PI) / 180,
  /** Spike length above / below the lower arm's spike-carrier pivot. */
  spikeAbove: 1.6,
  spikeBelow: 0.9,
};

export interface PowerPolePose {
  /** Elevation of both arms in radians (positive = above horizontal). */
  armElevation: number;
  /** Lower-arm tip (spike carrier pivot) relative to the lower base pivot. */
  carrier: { y: number; z: number };
  /** Spike bottom and top relative to the lower base pivot. */
  spikeBottomY: number;
  spikeTopY: number;
  /** Hydraulic ram length between the base anchor and the lower arm. */
  ramLength: number;
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function powerPolePose(angleDeg: number): PowerPolePose {
  const t = clamp(angleDeg, 0, 90) / 90;
  const g = POLE_GEOMETRY;
  const armElevation = g.stowedElevationRad + (g.deployedElevationRad - g.stowedElevationRad) * t;
  const carrier = { y: Math.sin(armElevation) * g.armLength, z: Math.cos(armElevation) * g.armLength };
  // Ram from a fixed anchor low on the base plate to the lower arm's midpoint.
  const anchor = { y: -0.12, z: 0.05 };
  const mid = { y: carrier.y * 0.5, z: carrier.z * 0.5 };
  const ramLength = Math.hypot(mid.y - anchor.y, mid.z - anchor.z);
  return {
    armElevation,
    carrier,
    spikeBottomY: carrier.y - g.spikeBelow,
    spikeTopY: carrier.y + g.spikeAbove,
    ramLength,
  };
}

/**
 * Critically damped approach used to interpolate the rendered pole angle
 * between telemetry samples, so the transitioning range animates smoothly
 * even when the WebSocket delivers coarse updates.
 */
export function smoothApproach(current: number, target: number, dt: number, timeConstantS = 0.18): number {
  if (dt <= 0) return current;
  const k = 1 - Math.exp(-dt / Math.max(timeConstantS, 1e-3));
  return current + (target - current) * k;
}

/** Rate-limited move toward a target (used for i-Pilot head slew). */
export function slewToward(current: number, target: number, maxRate: number, dt: number): number {
  const step = Math.max(0, maxRate) * Math.max(0, dt);
  const delta = target - current;
  if (Math.abs(delta) <= step) return target;
  return current + Math.sign(delta) * step;
}

/**
 * The daemon reports steering as a direction code only (0 none, 1 left,
 * 2 right) and the sim only applies yaw torque while steer is held, so the
 * rendered head deflects while held and recentres on release. Positive yaw
 * turns the lower unit toward port (boat-local +Y rotation).
 */
export const IPILOT_STEER_DEFLECTION_RAD = (40 * Math.PI) / 180;
export const IPILOT_STEER_RATE_RAD_S = (75 * Math.PI) / 180;

export function ipilotSteerTarget(steering: number): number {
  if (steering === 1) return IPILOT_STEER_DEFLECTION_RAD;
  if (steering === 2) return -IPILOT_STEER_DEFLECTION_RAD;
  return 0;
}

/** Prop angular velocity (rad/s) from live prop state and 0–10 speed. */
export function ipilotPropRate(propOn: boolean, speed: number): number {
  if (!propOn) return 0;
  return 10 + clamp(speed, 0, 10) * 7;
}
