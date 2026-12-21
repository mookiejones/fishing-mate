/** Signal K delta formatting ported from `src/fishing_mate/daemon/signalk.py`. */

import type { DaemonState } from "../types.ts";

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function utcNowIso(now = Date.now()): string {
  return new Date(now).toISOString().replace("+00:00", "Z");
}

export function formatDelta(
  values: Array<{ path: string; value: unknown }>,
  now = Date.now(),
): Record<string, unknown> {
  return {
    context: "vessels.self",
    updates: [
      {
        source: { label: "fishing-mate", type: "fishing-mate" },
        timestamp: utcNowIso(now),
        values,
      },
    ],
  };
}

export function boatTelemetryDelta(state: DaemonState, now = Date.now()): Record<string, unknown> {
  const boat = state.boat;
  const motor = state.motor;
  const pole = state.power_pole;
  const env = state.environment;
  return formatDelta(
    [
      {
        path: "navigation.position",
        value: { latitude: boat.lat, longitude: boat.lon },
      },
      { path: "navigation.headingTrue", value: degToRad(boat.heading_deg) },
      { path: "navigation.courseOverGroundTrue", value: degToRad(boat.cog_deg) },
      { path: "navigation.speedOverGround", value: boat.sog_mps },
      { path: "environment.depth.belowTransducer", value: boat.depth_m },
      { path: "environment.wind.speedTrue", value: env.wind_speed_mps },
      { path: "environment.wind.directionTrue", value: degToRad(env.wind_from_deg) },
      { path: "environment.current.drift", value: env.current_speed_mps },
      { path: "environment.current.setTrue", value: degToRad(env.current_to_deg) },
      { path: "propulsion.trolling.state", value: motor.prop_on ? "started" : "stopped" },
      { path: "propulsion.trolling.revolutions", value: motor.speed },
      { path: "steering.autopilot.state", value: motor.autopilot_on ? "enabled" : "disabled" },
      { path: "fishingMate.motor.spotLock", value: motor.spot_lock },
      { path: "fishingMate.motor.heading", value: degToRad(motor.heading_deg || boat.heading_deg) },
      { path: "fishingMate.powerPole.angle", value: degToRad(pole.angle_deg) },
      { path: "fishingMate.powerPole.state", value: pole.state },
      { path: "fishingMate.control.armed", value: state.armed },
    ],
    now,
  );
}
