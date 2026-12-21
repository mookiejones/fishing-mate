import { useRef } from "react";
import { api } from "../api";
import type { DaemonState } from "../types";

export default function HelmControls({
  state,
  onError,
  compact = false,
}: {
  state: DaemonState;
  onError: (message: string) => void;
  compact?: boolean;
}) {
  void compact;
  const holdTimer = useRef<number | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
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

  return (
    <div className={`controls ${compact ? "compact" : ""}`}>
      <div className="row">
        <button
          className={`btn hold ${state.steer_hold === "left" ? "active" : ""}`}
          disabled={!state.armed}
          onPointerDown={() => startHold("left")}
          onPointerUp={endHold}
          onPointerLeave={endHold}
          onPointerCancel={endHold}
        >
          STEER LEFT
        </button>
        <button
          className={`btn hold ${state.steer_hold === "right" ? "active" : ""}`}
          disabled={!state.armed}
          onPointerDown={() => startHold("right")}
          onPointerUp={endHold}
          onPointerLeave={endHold}
          onPointerCancel={endHold}
        >
          STEER RIGHT
        </button>
      </div>
      <div className="row">
        <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-down"))}>
          SPEED −
        </button>
        <div className="speed-readout num">{state.motor.speed.toFixed(1)}</div>
        <button className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-up"))}>
          SPEED +
        </button>
      </div>
      <div className="row">
        <button className={`btn ${state.motor.prop_on ? "engaged" : ""}`} disabled={!state.armed} onClick={() => run(() => api.motor("prop"))}>
          PROP
        </button>
        <button className={`btn ${state.motor.spot_lock ? "engaged" : ""}`} disabled={!state.armed} onClick={() => run(() => api.motor("spot-lock"))}>
          SPOT-LOCK
        </button>
        <button className={`btn ${state.motor.autopilot_on ? "engaged" : ""}`} disabled={!state.armed} onClick={() => run(() => api.motor("autopilot"))}>
          HDG LOCK
        </button>
        <button className={`btn ${state.motor.high_speed_bypass ? "engaged" : ""}`} disabled={!state.armed} onClick={() => run(() => api.motor("hsb"))}>
          HSB
        </button>
      </div>
      <div className="row">
        <button className="btn" onClick={() => run(() => api.powerPole({ action: "stow" }))}>
          STOW POLE
        </button>
        <button className="btn" onClick={() => run(() => api.powerPole({ action: "deploy" }))}>
          DEPLOY POLE
        </button>
      </div>
      {state.power_pole.interlock_active && (
        <button className="btn warn" onClick={() => run(() => api.override(!state.power_pole.soft_lock_override))}>
          {state.power_pole.soft_lock_override ? "Disable soft-lock override" : "Soft-lock override"}
        </button>
      )}
    </div>
  );
}
