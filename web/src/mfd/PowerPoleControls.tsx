import { api } from "../api";
import { readingLive } from "../status/freshness";
import type { DaemonState } from "../types";
import { DeployPoleIcon, StowPoleIcon } from "./icons";
import Plate from "./Plate";
import PowerPoleGraphic from "./PowerPoleGraphic";

export default function PowerPoleControls({
  state,
  onError,
  showGraphic = true,
  showSlider = false,
}: {
  state: DaemonState;
  onError: (message: string) => void;
  showGraphic?: boolean;
  showSlider?: boolean;
}) {
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="pole-controls">
      <div className="pole-row">
        <button type="button" className="btn shaped pole-btn" onClick={() => run(() => api.powerPole({ action: "stow" }))}>
          <Plate shape="up" />
          <span className="btn-icon">
            <StowPoleIcon />
          </span>
          <span className="btn-label">STOW POLE</span>
        </button>
        <button type="button" className="btn shaped pole-btn" onClick={() => run(() => api.powerPole({ action: "deploy" }))}>
          <Plate shape="down" />
          <span className="btn-icon">
            <DeployPoleIcon />
          </span>
          <span className="btn-label">DEPLOY POLE</span>
        </button>
      </div>
      {state.power_pole.interlock_active && (
        <button
          type="button"
          className="btn override-btn"
          onClick={() => run(() => api.override(!state.power_pole.soft_lock_override))}
        >
          <span className="btn-label">
            {state.power_pole.soft_lock_override ? "DISABLE SOFT-LOCK OVERRIDE" : "SOFT-LOCK OVERRIDE"}
          </span>
        </button>
      )}
      {showGraphic && (
        <PowerPoleGraphic
          angleDeg={state.power_pole.angle_deg}
          state={state.power_pole.state}
          live={readingLive(state, "power_pole")}
        />
      )}
      {showSlider && (
        <label className="touch-slider">
          <span>
            Pole <b>{readingLive(state, "power_pole") ? `${state.power_pole.angle_deg.toFixed(0)}°` : "—"}</b>
          </span>
          <input
            type="range"
            min={0}
            max={90}
            step={1}
            value={state.power_pole.target_deg}
            onChange={(event) => void api.powerPole({ angle_deg: Number(event.target.value) })}
          />
        </label>
      )}
    </div>
  );
}
