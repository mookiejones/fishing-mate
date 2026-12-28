/**
 * Turns daemon state into what the annunciator says. Display only: nothing here
 * decides whether a control is enabled or a command is sent.
 */

import type { DaemonState } from "../types";
import { batteryFlagText, batteryFlagged, BATTERY_CRITICAL_PCT, BATTERY_LOW_PCT } from "./battery.ts";
import { followHold, motorSteering, type SteerHold } from "./steer.ts";

export type Severity = "alarm" | "caution";

export interface Alert {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** The helm cannot command the motor, so this replaces the mode instead of sitting beside it. */
  takeover: boolean;
  action?: "clear-estop" | "dismiss";
}

export interface Mode {
  id: "passive" | "ready" | "running" | "steer-left" | "steer-right" | "steer-stopped" | "turning-left" | "turning-right";
  title: string;
  detail: string;
}

export interface Annunciation {
  main: { kind: "mode"; mode: Mode } | { kind: "alert"; alert: Alert };
  side: Alert[];
}

export interface AnnunciateOptions {
  /** Seconds since the last state update, when that is long enough to distrust the display. */
  staleS?: number | null;
  /** Last command the daemon refused or could not receive. */
  refused?: string | null;
  /** The press in progress on this screen, if any. */
  hold?: SteerHold | null;
}

/** "E-Stop latched. Clear E-Stop, then Arm Control." -> "Clear E-Stop, then Arm Control." */
export function afterLead(warning: string): string {
  const rest = warning.replace(/^[^.:;]+[.:;]\s*/, "");
  const text = rest || warning;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** SafetyBar reports this when E-Stop itself could not be delivered. */
export const ESTOP_NOT_SENT = "E-Stop did not reach the boat.";

/** Browsers and proxies word a dead connection differently, and none of them say it plainly. */
function refusalText(message: string): string {
  return /failed to fetch|load failed|networkerror|internal server error|bad gateway/i.test(message) ? "The boat did not answer." : message;
}

const WARNING = {
  passive: /^passive mode/i,
  estop: /^e-stop latched/i,
  remote: /physical remote/i,
  pole: /^power-pole is down/i,
  poleUnavailable: /^power-pole angle unavailable/i,
  link: /link lost/i,
};

/** What the motor last reported doing, for the states where this screen is not commanding it. */
function motorActivity(state: DaemonState): string | null {
  const { motor } = state;
  if (motor.spot_lock) return "Spot-Lock on";
  if (motor.prop_on) return `prop ${motor.speed.toFixed(1)}`;
  return null;
}

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

export function modeOf(state: DaemonState, hold: SteerHold | null = followHold(null, null, state)): Mode {
  const { motor } = state;
  if (!state.armed) {
    const warning = state.warnings.find((text) => WARNING.passive.test(text));
    return { id: "passive", title: "PASSIVE", detail: warning ? afterLead(warning) : "Tap Arm Control before any motor command." };
  }
  if (hold) {
    const side = hold.side.toUpperCase();
    if (hold.phase === "steering") return { id: `steer-${hold.side}`, title: `STEERING ${side}`, detail: "Lift your finger to stop steering." };
    if (hold.phase === "stopped") return { id: "steer-stopped", title: "STEERING STOPPED", detail: `Motor let go. Lift, then press Steer ${hold.side} again.` };
    return { id: "ready", title: `STEER ${side}`, detail: "Waiting for the motor." };
  }
  const turning = motorSteering(state);
  if (turning) return { id: `turning-${turning}`, title: `TURNING ${turning.toUpperCase()}`, detail: "Not held from this screen." };
  const prop = motor.prop_on ? `Prop on, speed ${motor.speed.toFixed(1)}.` : "Prop off.";
  if (motor.spot_lock) return { id: "running", title: "SPOT-LOCK", detail: "Holding this spot." };
  if (motor.autopilot_on) return { id: motor.prop_on ? "running" : "ready", title: "HDG LOCK", detail: `Holding heading. ${prop}` };
  if (motor.prop_on) return { id: "running", title: "PROP ON", detail: `Speed ${motor.speed.toFixed(1)}. Hold a pad to steer.` };
  return { id: "ready", title: "ARMED", detail: "Prop off. Motor will answer the controls." };
}

export function alertsOf(state: DaemonState, { staleS, refused }: AnnunciateOptions = {}): Alert[] {
  const find = (pattern: RegExp) => state.warnings.find((text) => pattern.test(text));
  const running = motorActivity(state);
  const alerts: Alert[] = [];

  if (staleS != null) {
    alerts.push({
      id: "no-data",
      severity: "alarm",
      title: "NO DATA",
      detail: `Nothing from the boat for ${staleS} s. Readings are frozen. Use the hand remote.`,
      takeover: true,
    });
  }
  const estop = find(WARNING.estop);
  if (state.estop || estop) {
    alerts.push({
      id: "estop",
      severity: "alarm",
      title: "E-STOP LATCHED",
      detail: running
        ? `Motor still reports ${running}. Use the hand remote.`
        : estop
          ? afterLead(estop)
          : "Clear E-Stop, then Arm Control.",
      takeover: true,
      action: "clear-estop",
    });
  }
  const link = find(WARNING.link);
  if (!state.connected || link) {
    alerts.push({
      id: "link",
      severity: "alarm",
      title: "LINK LOST",
      detail: `${link ? afterLead(link) : "No i-Pilot link."} Use the hand remote.${running ? ` Last known: ${running}.` : ""}`,
      takeover: true,
    });
  }
  if (refused === ESTOP_NOT_SENT) {
    if (!state.estop) {
      alerts.push({
        id: "estop-not-sent",
        severity: "alarm",
        title: "E-STOP NOT SENT",
        detail: "Use the hand remote or the kill switch.",
        takeover: false,
        action: "dismiss",
      });
    }
  } else if (refused) {
    alerts.push({
      id: `refused:${refused}`,
      severity: "caution",
      title: "NOT DONE",
      detail: refusalText(refused),
      takeover: false,
      action: "dismiss",
    });
  }
  if (state.battery && !state.battery.stale) {
    const { battery } = state;
    if (batteryFlagged(battery)) {
      alerts.push({
        id: "battery-flag",
        severity: battery.fault || battery.protection?.length ? "alarm" : "caution",
        title: "BATTERY FAULT",
        detail: batteryFlagText(battery),
        takeover: false,
      });
    }
    if (battery.percent < BATTERY_LOW_PCT) {
      const critical = battery.percent < BATTERY_CRITICAL_PCT;
      alerts.push({
        id: critical ? "battery-critical" : "battery-low",
        severity: critical ? "alarm" : "caution",
        title: `BATTERY ${battery.percent.toFixed(0)}%`,
        detail: critical ? "Motor battery almost empty." : "Motor battery low.",
        takeover: false,
      });
    }
  }
  const remote = find(WARNING.remote);
  if (state.remote_override || remote) {
    alerts.push({
      id: "remote",
      severity: "caution",
      title: "HAND REMOTE",
      detail: `${remote ? afterLead(remote) : "Control dropped to passive."}${running ? ` ${sentence(running)}` : ""}`,
      takeover: false,
    });
  } else if (running && !state.armed && !state.estop && state.connected) {
    alerts.push({
      id: "running",
      severity: "caution",
      title: "MOTOR RUNNING",
      detail: `${sentence(running)} This screen is passive. Disarm stops the prop; E-Stop also drops Heading Lock and High Speed.`,
      takeover: false,
    });
  }
  const pole = find(WARNING.pole);
  if (state.power_pole.interlock_active || pole) {
    alerts.push({
      id: "pole",
      severity: "caution",
      title: "POLE DOWN",
      detail: pole ? afterLead(pole) : "Propulsion interlock active.",
      takeover: false,
    });
  }
  const poleUnavailable = find(WARNING.poleUnavailable);
  if (poleUnavailable || state.freshness?.power_pole.available === false) {
    alerts.push({
      id: "pole-unavailable",
      severity: "caution",
      title: "POLE UNKNOWN",
      detail: poleUnavailable ? afterLead(poleUnavailable) : "Power-Pole angle is not live.",
      takeover: false,
    });
  }
  const known = Object.values(WARNING);
  for (const warning of state.warnings) {
    if (known.some((pattern) => pattern.test(warning))) continue;
    alerts.push({ id: `other:${warning}`, severity: "caution", title: "WARNING", detail: warning, takeover: false });
  }
  return alerts;
}

export function annunciate(state: DaemonState, options: AnnunciateOptions = {}): Annunciation {
  const alerts = alertsOf(state, options);
  const takeover = alerts.find((alert) => alert.takeover);
  if (takeover) return { main: { kind: "alert", alert: takeover }, side: alerts.filter((alert) => alert !== takeover) };
  return { main: { kind: "mode", mode: modeOf(state, options.hold) }, side: alerts };
}
