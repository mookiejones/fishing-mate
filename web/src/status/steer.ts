import type { DaemonState } from "../types";

export type Side = "left" | "right";

/** One press of a steer pad. "stopped" means the finger is still down but the motor is not turning. */
export interface SteerHold {
  side: Side;
  phase: "asked" | "steering" | "stopped";
}

/** The way the motor itself reports turning, whoever asked for it. */
export function motorSteering(state: DaemonState): Side | null {
  if (state.motor.steering === 1) return "left";
  return state.motor.steering === 2 ? "right" : null;
}

function heldByBoat(state: DaemonState): Side | null {
  return state.steer_hold === "left" || state.steer_hold === "right" ? state.steer_hold : null;
}

/**
 * The side this helm is really steering to.
 *
 * `steer_hold` alone does not prove it. At the maximum hold time the controller
 * stops the motor, but the daemon keeps the hold while heartbeats arrive.
 */
export function steeringSide(state: DaemonState): Side | null {
  const turning = motorSteering(state);
  return turning !== null && turning === heldByBoat(state) ? turning : null;
}

/** Display only: the press, release, and heartbeat logic lives in HelmControls. */
export function followHold(previous: SteerHold | null, finger: Side | null, state: DaemonState): SteerHold | null {
  const side = finger ?? heldByBoat(state);
  if (!side) return null;
  if (steeringSide(state) === side) return { side, phase: "steering" };
  const wasSteering = previous?.side === side && previous.phase !== "asked";
  return { side, phase: wasSteering ? "stopped" : "asked" };
}
