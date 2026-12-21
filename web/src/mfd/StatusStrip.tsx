import type { DaemonState } from "../types";
import type { TransportKind } from "../transport";

export default function StatusStrip({
  state,
  transport,
}: {
  state: DaemonState;
  transport: TransportKind | null;
}) {
  const battery = state.battery;
  return (
    <div className="status-strip">
      <span className={`status-item ${state.connected ? "live" : "fault"}`}>
        LINK {state.connected ? "OK" : "LOST"}
      </span>
      <span className={`status-item ${state.signalk.connected ? "live" : ""}`}>
        SK {state.signalk.connected ? "STREAM" : "OFF"}
      </span>
      <span className="status-item">
        BATT {battery ? `${battery.voltage.toFixed(1)}V` : "—"}
      </span>
      <span className={`status-item ${state.estop ? "fault" : state.armed ? "live" : "warn"}`}>
        {state.estop ? "E-STOP" : state.armed ? "ARMED" : "PASSIVE"}
      </span>
      {transport === "browser-sim" && <span className="status-item sim-badge">BROWSER SIM</span>}
      {/* Future voice hook: push-to-talk / voice-status indicator belongs in this strip. */}
    </div>
  );
}
