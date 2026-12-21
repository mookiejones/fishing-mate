import { useRef } from "react";
import { api } from "../api";
import { useDaemon } from "../useDaemon";

function Gauge({ label, value }: { label: string; value: string }) {
  return (
    <div className="gauge">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function Helm() {
  const { state, error } = useDaemon();
  const holdTimer = useRef<number | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  const startHold = (direction: "left" | "right") => {
    void run(async () => {
      await api.steer(direction);
      holdTimer.current = window.setInterval(() => {
        void api.heartbeat().catch(() => undefined);
      }, 180);
    });
  };

  const endHold = () => {
    if (holdTimer.current) {
      window.clearInterval(holdTimer.current);
      holdTimer.current = null;
    }
    void api.release().catch(() => undefined);
  };

  if (!state) {
    return <div className="panel">Connecting to Fishing Mate daemon… {error}</div>;
  }

  return (
    <div className="helm-page">
      <div className="helm-safety-bar">
        <button
          className="btn arm"
          disabled={state.estop || !state.connected}
          onClick={() => run(() => (state.armed ? api.disarm() : api.arm()))}
        >
          {state.armed ? "DISARM" : "ARM CONTROL"}
        </button>
        <button className="btn estop" onClick={() => run(() => api.estop())}>
          E-STOP
        </button>
      </div>
      {state.warnings.map((warning) => (
        <div key={warning} className={`banner ${state.estop || state.power_pole.interlock_active ? "danger" : ""}`}>
          {warning}
        </div>
      ))}
      <div className="helm-grid">
        <section className="panel">
          <h2>Helm</h2>
          <div className="row" style={{ marginBottom: 12 }}>
            <span className="badge">{state.estop ? "ESTOP" : state.mode.toUpperCase()}</span>
            <span className={`badge ${state.power_pole.interlock_active ? "down" : ""}`}>
              Power-Pole {state.power_pole.state} · {state.power_pole.angle_deg.toFixed(0)}°
            </span>
            <span className="badge">{state.connected ? "i-Pilot linked" : "LINK LOST"}</span>
          </div>
          <div className="gauges">
            <Gauge label="HEADING" value={`${state.boat.heading_deg.toFixed(0)}°`} />
            <Gauge label="COG" value={`${state.boat.cog_deg.toFixed(0)}°`} />
            <Gauge label="SOG" value={`${state.boat.sog_mph.toFixed(1)} mph`} />
            <Gauge label="DEPTH" value={`${state.boat.depth_m.toFixed(1)} m`} />
            <Gauge label="SPEED" value={state.motor.speed.toFixed(1)} />
            <Gauge label="PROP" value={state.motor.prop_on ? "ON" : "OFF"} />
            <Gauge label="SPOT-LOCK" value={state.motor.spot_lock ? "ON" : "OFF"} />
            <Gauge label="AUTOPILOT" value={state.motor.autopilot_on ? "ON" : "OFF"} />
          </div>
        </section>
        <section className="panel controls">
          {state.estop && (
            <button className="btn warn" onClick={() => run(() => api.clearEstop())}>
              Clear E-Stop
            </button>
          )}
          <div className="row">
            <button
              className={`btn hold ${state.steer_hold === "left" ? "active" : ""}`}
              disabled={!state.armed}
              onPointerDown={() => startHold("left")}
              onPointerUp={endHold}
              onPointerLeave={endHold}
            >
              STEER LEFT
            </button>
            <button
              className={`btn hold ${state.steer_hold === "right" ? "active" : ""}`}
              disabled={!state.armed}
              onPointerDown={() => startHold("right")}
              onPointerUp={endHold}
              onPointerLeave={endHold}
            >
              STEER RIGHT
            </button>
          </div>
          <div className="row">
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-down"))}>
              SPEED −
            </button>
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-up"))}>
              SPEED +
            </button>
          </div>
          <div className="row">
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("prop"))}>
              PROP
            </button>
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("spot-lock"))}>
              SPOT-LOCK
            </button>
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("autopilot"))}>
              AUTOPILOT
            </button>
            <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("hsb"))}>
              HSB
            </button>
          </div>
          {state.power_pole.interlock_active && (
            <button
              className="btn warn"
              onClick={() => run(() => api.override(!state.power_pole.soft_lock_override))}
            >
              {state.power_pole.soft_lock_override ? "Disable soft-lock override" : "Soft-lock override"}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
