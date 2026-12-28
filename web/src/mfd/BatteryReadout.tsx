import { useState, type ReactNode } from "react";
import { batteryFlagged, batteryFlagText, batteryFlow, batteryTone } from "../status/battery";
import type { DaemonState } from "../types";
import { BatteryIcon } from "./icons";

function Row({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "battery-wide" : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export default function BatteryReadout({ state }: { state: DaemonState }) {
  const [open, setOpen] = useState(false);
  const battery = state.battery;
  const discovery = battery?.discovery_state || state.litime?.state || "searching";
  const tone = batteryTone(battery, discovery);
  const link = discovery.replace("-", " ").toUpperCase();
  const old = battery?.stale || discovery === "stale";
  const show = (value: number | null | undefined, digits: number, unit: string) =>
    value == null ? "—" : `${value.toFixed(digits)} ${unit}`;

  return (
    <div className="battery-readout">
      <button
        type="button"
        className={`battery-chip tone-${tone}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <BatteryIcon percent={battery?.percent} />
        {battery ? (
          <>
            <strong>{battery.percent.toFixed(0)}%</strong>
            <span>
              {old ? "BATT OLD" : "BATT"}
              <br />
              {battery.voltage.toFixed(1)} V
            </span>
          </>
        ) : (
          <span>
            BATT
            <br />
            {discovery === "password-protected" ? "LOCKED" : link}
          </span>
        )}
      </button>
      {open && (
        <section className={`battery-panel board tone-${tone}`} aria-label="Bow battery details">
          <header className="board-head">
            <h2>Bow LiTime 36V</h2>
            <button type="button" className="btn battery-close" onClick={() => setOpen(false)}>
              <span className="btn-label">Close</span>
            </button>
          </header>
          {battery && (batteryFlagged(battery) || battery.password_required) && (
            <p className={`banner ${tone === "alarm" ? "banner-alarm" : "banner-caution"}`}>
              {battery.password_required
                ? "Password-protected BMS — reader will not write a password."
                : batteryFlagText(battery)}
            </p>
          )}
          <dl className={`battery-grid ${old ? "not-live" : ""}`}>
            <div className="battery-soc">
              <dt>SOC</dt>
              <dd>{battery ? `${battery.percent.toFixed(0)}%` : "—"}</dd>
            </div>
            <Row label="VOLTAGE">{show(battery?.voltage, 2, "V")}</Row>
            <Row label="CURRENT">{show(battery?.current, 1, "A")}</Row>
            <Row label="FLOW">{battery ? batteryFlow(battery) : "—"}</Row>
            <Row label="POWER">{show(battery?.power_w, 0, "W")}</Row>
            <Row label="REMAIN">{show(battery?.remaining_ah, 1, "Ah")}</Row>
            <Row label="FULL">{show(battery?.full_ah, 1, "Ah")}</Row>
            <Row label="CELLS" wide>
              {battery?.cell_min_v != null && battery?.cell_max_v != null
                ? `${battery.cell_min_v.toFixed(3)}–${battery.cell_max_v.toFixed(3)} V`
                : "—"}
            </Row>
            <Row label="TEMP">{show(battery?.temperature_c, 0, "°C")}</Row>
            <Row label="CYCLES">{battery?.cycles != null ? String(battery.cycles) : "—"}</Row>
            <Row label="AGE">{show(battery?.age_s, 0, "s")}</Row>
            <Row label="LINK" wide>
              {link}
            </Row>
          </dl>
        </section>
      )}
    </div>
  );
}
