import { useRef, useState } from "react";
import CompassRose from "../mfd/CompassRose";
import HelmControls from "../mfd/HelmControls";
import IPilotCluster from "../mfd/IPilotCluster";
import PowerPoleControls from "../mfd/PowerPoleControls";
import SafetyBar, { useSafetyBarInset } from "../mfd/SafetyBar";
import SogGauge from "../mfd/SogGauge";
import StatusStrip from "../mfd/StatusStrip";
import { useDaemon } from "../useDaemon";

export default function Helm() {
  const { state, error, transport } = useDaemon();
  const safetyBar = useRef<HTMLDivElement>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  useSafetyBarInset(safetyBar, state !== null);

  if (!state) {
    return <div className="panel">Connecting to Fishing Mate… {error}</div>;
  }

  return (
    <div className={`helm-page ${state.estop ? "estop-latched" : ""}`}>
      <SafetyBar state={state} barRef={safetyBar} onError={setActionError} />
      <StatusStrip state={state} transport={transport} />
      {(actionError || error) && <div className="banner danger">{actionError || error}</div>}
      {state.warnings.map((warning) => (
        <div
          key={warning}
          className={`banner ${state.estop ? "danger" : state.power_pole.interlock_active || !state.armed ? "warn" : ""}`}
        >
          {warning}
        </div>
      ))}
      <div className="helm-grid">
        <section className="panel instruments-panel">
          <header className="panel-head">
            <h2>Navigation</h2>
            <span className="num muted">
              {state.boat.lat.toFixed(5)}, {state.boat.lon.toFixed(5)}
            </span>
          </header>
          <div className="instrument-row">
            <CompassRose heading={state.boat.heading_deg} cog={state.boat.cog_deg} />
            <SogGauge sogMph={state.boat.sog_mph} />
          </div>
          <div className="readout-grid">
            <div>
              <span className="label">COG</span>
              <strong className="num">{state.boat.cog_deg.toFixed(0).padStart(3, "0")}°</strong>
            </div>
            <div>
              <span className="label">DEPTH</span>
              <strong className="num">{state.boat.depth_m.toFixed(1)} m</strong>
            </div>
            <div>
              <span className="label">WIND</span>
              <strong className="num">{state.environment.wind_speed_mps.toFixed(1)} m/s</strong>
            </div>
            <div>
              <span className="label">CURRENT</span>
              <strong className="num">{state.environment.current_speed_mps.toFixed(2)} m/s</strong>
            </div>
          </div>
        </section>
        <section className="panel ipilot-panel">
          <header className="panel-head">
            <h2>Trolling Motor (i-Pilot)</h2>
          </header>
          <IPilotCluster motor={state.motor} />
          <HelmControls state={state} onError={setActionError} />
        </section>
        <section className="panel pole-panel">
          <header className="panel-head">
            <h2>Power-Pole</h2>
            <span className={`num ${state.power_pole.interlock_active ? "warn-text" : "muted"}`}>
              {state.power_pole.state.toUpperCase()} · {state.power_pole.angle_deg.toFixed(0)}°
            </span>
          </header>
          <PowerPoleControls state={state} onError={setActionError} />
        </section>
      </div>
    </div>
  );
}
