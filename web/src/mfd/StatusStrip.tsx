import type { TransportKind } from "../transport";
import type { DaemonState } from "../types";
import BatteryReadout from "./BatteryReadout";

/** Link, control state, and battery. On every screen, in the masthead. */
export default function StatusStrip({
  state,
  transport,
  staleS,
}: {
  state: DaemonState;
  transport: TransportKind | null;
  staleS: number | null;
}) {
  const link = staleS != null ? "NO DATA" : state.connected ? "LINK OK" : "LINK LOST";
  const control = state.estop ? "E-STOP" : state.armed ? "ARMED" : "PASSIVE";
  const controlClass = state.estop ? "status-alarm" : state.armed ? "status-on" : "status-off";
  return (
    <div className={`status-strip ${staleS === null ? "" : "not-live"}`}>
      <span className={`status-item status-control ${controlClass}`}>{control}</span>
      <span className={`status-item status-link ${link === "LINK OK" ? "" : "status-alarm"}`}>
        <b>{link}</b>
        {transport === "browser-sim" ? (
          <span className="sim-badge">
            <span className="if-room">BROWSER </span>SIM
          </span>
        ) : (
          <span>SK {state.signalk.connected ? "STREAM" : "OFF"}</span>
        )}
      </span>
      <BatteryReadout state={state} />
      {/* Future voice hook: push-to-talk / voice-status indicator belongs in this strip. */}
    </div>
  );
}
