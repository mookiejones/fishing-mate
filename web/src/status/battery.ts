import type { BatteryState } from "../types";

export type BatteryTone = "ok" | "caution" | "alarm";

export const BATTERY_LOW_PCT = 20;
export const BATTERY_CRITICAL_PCT = 10;

export function batteryFlagged(battery: BatteryState): boolean {
  return Boolean(battery.fault || battery.alarm || (battery.protection && battery.protection.length > 0));
}

/** Worst condition first, so a nearly empty pack can never look merely low. */
export function batteryTone(battery: BatteryState | null | undefined, discovery?: string): BatteryTone {
  if (!battery) return discovery === "password-protected" ? "alarm" : "caution";
  if (battery.fault || battery.password_required || (battery.protection && battery.protection.length > 0)) return "alarm";
  if (battery.percent < BATTERY_CRITICAL_PCT) return "alarm";
  if (battery.stale || battery.alarm || battery.percent < BATTERY_LOW_PCT || discovery === "stale") return "caution";
  return "ok";
}

export function batteryFlow(battery: BatteryState): "CHARGE" | "DISCHARGE" | "IDLE" {
  if (battery.charging || (battery.current ?? 0) > 0.05) return "CHARGE";
  if (battery.discharging || (battery.current ?? 0) < -0.05) return "DISCHARGE";
  return "IDLE";
}

/** Seconds since the pack was last read, counting the time the boat itself has been silent. */
export function batteryAge(battery: BatteryState | null | undefined, staleS: number | null): number | null {
  return battery?.age_s == null ? null : battery.age_s + (staleS ?? 0);
}

/** ["cell_under_voltage"] -> "Cell under voltage." */
export function batteryFlagText(battery: BatteryState): string {
  const listed = (battery.protection || []).join(", ").replace(/_/g, " ");
  const text = listed || `BMS reports ${battery.fault ? "a fault" : "an alarm"}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
