import { useState } from "react";
import type { BatteryState, DaemonState } from "../types";
import { BatteryIcon } from "./icons";

function tone(battery: BatteryState | undefined, litimeState?: string): string {
  if (!battery) return litimeState === "password-protected" ? "fault" : "warn";
  if (battery.fault || battery.password_required || (battery.protection && battery.protection.length > 0)) {
    return "fault";
  }
  if (battery.stale || battery.alarm || battery.percent < 20 || litimeState === "stale") return "warn";
  if (battery.percent < 10) return "fault";
  return "live";
}

function direction(battery: BatteryState): string {
  if (battery.charging || (battery.current ?? 0) > 0.05) return "CHARGE";
  if (battery.discharging || (battery.current ?? 0) < -0.05) return "DISCHARGE";
  return "IDLE";
}

export default function BatteryReadout({ state }: { state: DaemonState }) {
  const [open, setOpen] = useState(false);
  const battery = state.battery;
  const discovery = battery?.discovery_state || state.litime?.state || "searching";
  const klass = tone(battery, discovery);
  const chip = battery
    ? `BATT ${battery.percent.toFixed(0)}%  ${battery.voltage.toFixed(1)}V`
    : `BATT ${discovery.replace("-", " ").toUpperCase()}`;

  return (
    <div className="battery-readout">
      <button
        type="button"
        className={`status-item battery-chip ${klass}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <BatteryIcon />
        <span>{chip}</span>
      </button>
      {open && (
        <section className={`panel battery-panel ${klass}`} aria-label="Bow battery details">
          <header className="panel-head">
            <h2>Bow LiTime 36V</h2>
            <button type="button" className="battery-close" onClick={() => setOpen(false)}>
              CLOSE
            </button>
          </header>
          <div className="readout-grid battery-grid">
            <div>
              <span className="label">SOC</span>
              <strong className="num">{battery ? `${battery.percent.toFixed(0)}%` : "—"}</strong>
            </div>
            <div>
              <span className="label">VOLTAGE</span>
              <strong className="num">{battery ? `${battery.voltage.toFixed(2)} V` : "—"}</strong>
            </div>
            <div>
              <span className="label">CURRENT</span>
              <strong className="num">
                {battery?.current != null ? `${battery.current.toFixed(1)} A` : "—"}
              </strong>
            </div>
            <div>
              <span className="label">FLOW</span>
              <strong className="num">{battery ? direction(battery) : "—"}</strong>
            </div>
            <div>
              <span className="label">POWER</span>
              <strong className="num">
                {battery?.power_w != null ? `${battery.power_w.toFixed(0)} W` : "—"}
              </strong>
            </div>
            <div>
              <span className="label">REMAIN</span>
              <strong className="num">
                {battery?.remaining_ah != null ? `${battery.remaining_ah.toFixed(1)} Ah` : "—"}
              </strong>
            </div>
            <div>
              <span className="label">FULL</span>
              <strong className="num">
                {battery?.full_ah != null ? `${battery.full_ah.toFixed(1)} Ah` : "—"}
              </strong>
            </div>
            <div>
              <span className="label">CELLS</span>
              <strong className="num">
                {battery?.cell_min_v != null && battery?.cell_max_v != null
                  ? `${battery.cell_min_v.toFixed(3)}–${battery.cell_max_v.toFixed(3)} V`
                  : "—"}
              </strong>
            </div>
            <div>
              <span className="label">TEMP</span>
              <strong className="num">
                {battery?.temperature_c != null ? `${battery.temperature_c.toFixed(0)} °C` : "—"}
              </strong>
            </div>
            <div>
              <span className="label">CYCLES</span>
              <strong className="num">{battery?.cycles != null ? String(battery.cycles) : "—"}</strong>
            </div>
            <div>
              <span className="label">LINK</span>
              <strong className="num">{discovery.replace("-", " ").toUpperCase()}</strong>
            </div>
            <div>
              <span className="label">AGE</span>
              <strong className="num">
                {battery?.age_s != null ? `${battery.age_s.toFixed(0)} s` : "—"}
              </strong>
            </div>
          </div>
          {(battery?.protection?.length || battery?.alarm || battery?.fault || battery?.password_required) && (
            <p className={`banner ${klass === "fault" ? "danger" : "warn"}`}>
              {battery?.password_required
                ? "Password-protected BMS — reader will not write a password."
                : `Flags: ${(battery?.protection || []).join(", ") || (battery?.fault ? "fault" : "alarm")}`}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
