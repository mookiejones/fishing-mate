import { useRef, useState, type ReactNode } from "react";
import {
  BATTERY_CRITICAL_PCT,
  BATTERY_LOW_PCT,
  batteryAge,
  batteryFlagged,
  batteryFlagText,
  batteryFlow,
  batteryTone,
} from "../status/battery";
import type { BatteryState, DaemonState } from "../types";
import { RING_CORES, RING_DASHES, RING_R, ringArc } from "./chargeRing";
import Figure from "./Figure";
import { BatteryIcon, ChevronIcon } from "./icons";
import { leaveGhost } from "./motion";

function Reading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Amount({ value, digits, unit }: { value: number | null | undefined; digits: number; unit: string }) {
  if (value == null) return <>—</>;
  return (
    <>
      <Figure text={value.toFixed(digits)} /> <small>{unit}</small>
    </>
  );
}

const RING_MARK = `M0 ${-RING_R - 7}l-4.4-7.6h8.8z`;

/** Charge around a dial, with the two levels that raise an alert marked on it. Hollow once the reading is old. */
function ChargeRing({ percent, live }: { percent: number | null; live: boolean }) {
  const level = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <div className="charge-ring">
      <svg viewBox="-66 -66 132 132" aria-hidden="true" focusable="false">
        <circle className="ring-track" r={RING_R} pathLength="100" strokeDasharray={RING_DASHES} transform="rotate(-90)" />
        {level >= 1 && <path className="ring-level" d={ringArc(RING_R, level)} pathLength={level} strokeDasharray={RING_DASHES} />}
        {level >= 1 && !live && <path className="ring-hollow" d={ringArc(RING_R, level)} pathLength={level} {...RING_CORES} />}
        <path className="ring-mark mark-low" d={RING_MARK} transform={`rotate(${BATTERY_LOW_PCT * 3.6})`} />
        <path className="ring-mark mark-critical" d={RING_MARK} transform={`rotate(${BATTERY_CRITICAL_PCT * 3.6})`} />
      </svg>
      <dl>
        <div>
          <dt>SOC</dt>
          <dd>{percent == null ? "—" : <Figure text={`${percent.toFixed(0)}%`} />}</dd>
        </div>
      </dl>
    </div>
  );
}

function cellSpread(battery: BatteryState | undefined): ReactNode {
  const { cell_min_v: low, cell_max_v: high } = battery ?? {};
  if (low == null || high == null) return "—";
  return (
    <>
      {low.toFixed(3)}–{high.toFixed(3)} <small>V, {Math.round((high - low) * 1000)} mV apart</small>
    </>
  );
}

export default function BatteryReadout({ state, staleS }: { state: DaemonState; staleS: number | null }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const battery = state.battery;
  const discovery = battery?.discovery_state || state.litime?.state || "searching";
  const tone = batteryTone(battery, discovery);
  const link = discovery.replace("-", " ").toUpperCase();
  const old = battery?.stale || discovery === "stale";
  // Old when the pack goes quiet, and when the whole boat does.
  const live = !old && staleS === null;
  const age = batteryAge(battery, staleS);
  const flow = battery ? batteryFlow(battery) : null;

  const close = () => {
    leaveGhost(panel.current);
    setOpen(false);
  };

  return (
    <div className="battery-readout">
      <button
        type="button"
        className={`battery-chip tone-${tone}`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <BatteryIcon percent={battery?.percent} live={live} />
        {battery ? (
          <>
            <strong>
              <Figure text={`${battery.percent.toFixed(0)}%`} />
            </strong>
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
        <i className="chip-chevron">
          <ChevronIcon />
        </i>
      </button>
      {open && (
        <section ref={panel} className={`battery-panel board tone-${tone}`} aria-label="Bow battery details">
          <header className="board-head">
            <span className="head-icon">
              <BatteryIcon percent={battery?.percent} live={live} />
            </span>
            <h2>Bow LiTime 36V</h2>
            <button type="button" className="btn battery-close" onClick={close}>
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
          <div className={`battery-body ${live ? "" : "not-live"}`}>
            <ChargeRing percent={battery ? battery.percent : null} live={live} />
            <dl className="battery-now">
              <Reading label="VOLTAGE">
                <Amount value={battery?.voltage} digits={2} unit="V" />
              </Reading>
              <Reading label="CURRENT">
                <Amount value={battery?.current} digits={1} unit="A" />
              </Reading>
              <Reading label="POWER">
                <Amount value={battery?.power_w} digits={0} unit="W" />
              </Reading>
              <Reading label="REMAIN">
                <Amount value={battery?.remaining_ah} digits={1} unit="Ah" />
              </Reading>
              <Reading label="FULL">
                <Amount value={battery?.full_ah} digits={1} unit="Ah" />
              </Reading>
              <Reading label="FLOW">{flow ?? "—"}</Reading>
            </dl>
            <dl className="battery-health">
              <Reading label="CELLS">{cellSpread(battery)}</Reading>
              <Reading label="TEMP">
                <Amount value={battery?.temperature_c} digits={0} unit="°C" />
              </Reading>
              <Reading label="CYCLES">{battery?.cycles ?? "—"}</Reading>
            </dl>
          </div>
          <p className="battery-source">
            <span>
              LINK <b>{staleS === null ? link : "—"}</b>
            </span>
            <span>
              AGE <b>{age === null ? "—" : `${age.toFixed(0)} s`}</b>
            </span>
          </p>
        </section>
      )}
    </div>
  );
}
