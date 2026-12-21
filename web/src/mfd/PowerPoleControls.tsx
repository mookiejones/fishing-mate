import { api } from "../api";
import type { DaemonState } from "../types";
import { DeployPoleIcon, StowPoleIcon } from "./icons";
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
    <div className="controls pole-controls">
      {showGraphic && <PowerPoleGraphic angleDeg={state.power_pole.angle_deg} state={state.power_pole.state} />}
      <div className="row pole-row">
        <button type="button" className="btn pole-btn" onClick={() => run(() => api.powerPole({ action: "stow" }))}>
          <span className="btn-icon">
            <StowPoleIcon />
          </span>
          <span className="btn-label">STOW POLE</span>
        </button>
        <button type="button" className="btn pole-btn" onClick={() => run(() => api.powerPole({ action: "deploy" }))}>
          <span className="btn-icon">
            <DeployPoleIcon />
          </span>
          <span className="btn-label">DEPLOY POLE</span>
        </button>
      </div>
      {showSlider && (
        <label className="touch-slider">
          Pole <span className="num">{state.power_pole.angle_deg.toFixed(0)}°</span>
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
      {state.power_pole.interlock_active && (
        <button
          type="button"
          className="btn warn"
          onClick={() => run(() => api.override(!state.power_pole.soft_lock_override))}
        >
          {state.power_pole.soft_lock_override ? "DISABLE SOFT-LOCK OVERRIDE" : "SOFT-LOCK OVERRIDE"}
        </button>
      )}
    </div>
  );
}
