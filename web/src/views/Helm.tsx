import { useLayoutEffect, useRef, type RefObject } from "react";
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

/**
 * Mirror the pinned safety bar's live height into a CSS variable so the page
 * reserves matching bottom scroll padding. The bar grows when E-Stop latches
 * (Clear E-Stop wraps to its own row), so a fixed padding would let it cover
 * the lower gauges.
 */
function useSafetyBarInset(bar: RefObject<HTMLDivElement>, mounted: boolean) {
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = () => {
      const pinned = window.getComputedStyle(el).position === "fixed";
      root.style.setProperty("--helm-safety-bar-h", pinned ? `${Math.ceil(el.getBoundingClientRect().height)}px` : "0px");
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
      root.style.removeProperty("--helm-safety-bar-h");
    };
  }, [bar, mounted]);
}

export default function Helm() {
  const { state, error } = useDaemon();
  const holdTimer = useRef<number | null>(null);
  const safetyBar = useRef<HTMLDivElement>(null);
  useSafetyBarInset(safetyBar, state !== null);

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
    <div className={`helm-page ${state.estop ? "estop-latched" : ""}`}>
      <div className="helm-safety-bar" ref={safetyBar}>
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
        {state.estop && (
          <button className="btn warn" onClick={() => run(() => api.clearEstop())}>
            Clear E-Stop
          </button>
        )}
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
