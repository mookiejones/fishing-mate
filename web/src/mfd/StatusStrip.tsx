import type { DaemonState } from "../types";
import type { TransportKind } from "../transport";
import BatteryReadout from "./BatteryReadout";

export default function StatusStrip({
  state,
  transport,
}: {
  state: DaemonState;
  transport: TransportKind | null;
}) {
  return (
    <div className="status-strip">
      <span className={`status-item ${state.connected ? "live" : "fault"}`}>
        LINK {state.connected ? "OK" : "LOST"}
      </span>
      <span className={`status-item ${state.signalk.connected ? "live" : ""}`}>
        SK {state.signalk.connected ? "STREAM" : "OFF"}
      </span>
      <BatteryReadout state={state} />
      <span className={`status-item ${state.estop ? "fault" : state.armed ? "live" : "warn"}`}>
        {state.estop ? "E-STOP" : state.armed ? "ARMED" : "PASSIVE"}
      </span>
      {transport === "browser-sim" && <span className="status-item sim-badge">BROWSER SIM</span>}
      {/* Future voice hook: push-to-talk / voice-status indicator belongs in this strip. */}
    </div>
  );
}
