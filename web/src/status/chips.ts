/**
 * Turns daemon state into the row of status chips. Display only.
 *
 * Every chip states whether it is live. A chip that is not live shows a dash
 * instead of its last value: at this size a hollow figure is too easy to take
 * for a solid one.
 */

import type { TransportKind } from "../transport";
import type { DaemonState, PowerPoleState } from "../types";
import { readingLive } from "./freshness.ts";

export type ChipId = "control" | "link" | "gps" | "depth" | "pole" | "spot" | "heading" | "high";
export type ChipTone = "quiet" | "on" | "caution" | "alarm";

export interface Chip {
  id: ChipId;
  caption: string;
  value: string;
  unit?: string;
  tone: ChipTone;
  live: boolean;
  /** The way the pole is traveling, while it is. */
  travel?: "up" | "down";
  /** Where the readings come from: Signal K, or a simulator. */
  tag?: { text: "SK" | "SIM"; tone: "quiet" | "sim"; live: boolean };
}

export interface ChipOptions {
  /** Seconds since the last state update, when that is long enough to distrust the display. */
  staleS: number | null;
  transport: TransportKind | null;
}

const UNKNOWN = "—";

const POLE: Record<PowerPoleState, Pick<Chip, "tone" | "travel"> & { value: (deg: number) => string }> = {
  stowed: { value: () => "UP", tone: "quiet" },
  deployed: { value: () => "DOWN", tone: "caution" },
  deploying: { value: (deg) => `${deg.toFixed(0)}°`, tone: "caution", travel: "down" },
  stowing: { value: (deg) => `${deg.toFixed(0)}°`, tone: "caution", travel: "up" },
};

export function chipsOf(state: DaemonState, { staleS, transport }: ChipOptions): Chip[] {
  const fresh = staleS === null;
  const { motor, power_pole: pole } = state;
  const simulated = transport === "browser-sim" || state.mock;

  const reading = (id: ChipId, caption: string, live: boolean, shown: Omit<Chip, "id" | "caption" | "live">): Chip =>
    live ? { id, caption, live, ...shown } : { id, caption, live, value: UNKNOWN, tone: "quiet" };

  const lamp = (id: ChipId, caption: string, engaged: boolean) =>
    reading(id, caption, fresh && state.connected, { value: engaged ? "ON" : "OFF", tone: engaged ? "on" : "quiet" });

  const phase = POLE[pole.state];
  return [
    // A latched E-Stop stays latched until someone clears it, so losing the data does not put it in doubt.
    state.estop
      ? { id: "control", caption: "CONTROL", value: "E-STOP", tone: "alarm", live: true }
      : reading("control", "CONTROL", fresh, { value: state.armed ? "ARMED" : "PASSIVE", tone: state.armed ? "on" : "quiet" }),
    {
      // Always solid: a lost link is something this screen knows, not something it has lost track of.
      id: "link",
      caption: "LINK",
      value: !fresh ? "NO DATA" : state.connected ? "OK" : "LOST",
      tone: fresh && state.connected ? "quiet" : "alarm",
      live: true,
      tag: simulated ? { text: "SIM", tone: "sim", live: true } : { text: "SK", tone: "quiet", live: fresh && state.signalk.connected },
    },
    reading("gps", "GPS", fresh && readingLive(state, "position"), { value: "FIX", tone: "quiet" }),
    reading("depth", "DEPTH", fresh && readingLive(state, "depth"), { value: state.boat.depth_m.toFixed(1), unit: "m", tone: "quiet" }),
    reading("pole", "POLE", fresh && readingLive(state, "power_pole"), {
      value: phase.value(pole.angle_deg),
      tone: phase.tone,
      travel: phase.travel,
    }),
    lamp("spot", "SPOT", motor.spot_lock),
    lamp("heading", "HDG", motor.autopilot_on),
    lamp("high", "HIGH", motor.high_speed_bypass),
  ];
}
