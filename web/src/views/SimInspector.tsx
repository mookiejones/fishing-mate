import { useRef, useState } from "react";
import { api } from "../api";
import FloatingDock, { readDockOpen, writeDockOpen } from "../mfd/FloatingDock";
import HelmControls from "../mfd/HelmControls";
import PowerPoleControls from "../mfd/PowerPoleControls";
import SafetyBar, { useSafetyBarInset } from "../mfd/SafetyBar";
import StatusStrip from "../mfd/StatusStrip";
import BoatScene, { type SceneLayers } from "../scene/BoatScene";
import { CAMERA_PRESETS, type CameraPresetId } from "../scene/CameraRig";
import type { PowerPoleVisualState } from "../scene/boat/kinematics";
import { useDaemon, useInspectorEvents } from "../useDaemon";

const POLE_LABELS: Record<PowerPoleVisualState, string> = {
  stowed: "STOWED",
  transitioning: "TRANSIT",
  deployed: "DEPLOYED",
};

export default function SimInspector() {
  const { state, transport } = useDaemon();
  const { events } = useInspectorEvents();
  const [preset, setPreset] = useState<CameraPresetId>("chase");
  const [hud, setHud] = useState(true);
  const [layers, setLayers] = useState<SceneLayers>({ vectors: true, wake: true, grid: false });
  const [poleVisual, setPoleVisual] = useState<PowerPoleVisualState>("stowed");
  const [dockOpen, setDockOpen] = useState(() => readDockOpen("drive"));
  const [poleOpen, setPoleOpen] = useState(() => readDockOpen("pole"));
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const safetyBar = useRef<HTMLDivElement>(null);
  useSafetyBarInset(safetyBar, state !== null);

  if (!state) return <div className="panel">Loading simulator…</div>;

  const ipilot = events.filter((event) => event.type === "ipilot");
  const signalk = events.filter((event) => event.type === "signalk");
  const toggle = (key: keyof SceneLayers) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  const setDriveOpen = (open: boolean) => {
    setDockOpen(open);
    writeDockOpen("drive", open);
  };
  const setPolePanelOpen = (open: boolean) => {
    setPoleOpen(open);
    writeDockOpen("pole", open);
  };

  return (
    <div className="sim-stage">
      <div className="scene-wrap full-bleed">
        <BoatScene state={state} preset={preset} layers={layers} onPoleVisualState={setPoleVisual} />
        <div className="sim-safety">
          <SafetyBar state={state} barRef={safetyBar} onError={setActionError} />
        </div>
        {hud && (
          <div className="hud-top">
            <StatusStrip state={state} transport={transport} />
            <div className="hud-telemetry">
              <span className="num">HDG {state.boat.heading_deg.toFixed(0).padStart(3, "0")}°</span>
              <span className="num">COG {state.boat.cog_deg.toFixed(0).padStart(3, "0")}°</span>
              <span className="num">SOG {state.boat.sog_mph.toFixed(1)}</span>
              <span className="num">DPT {state.boat.depth_m.toFixed(1)} m</span>
              <span className={`num pole-${poleVisual}`}>
                POLE {POLE_LABELS[poleVisual]} {state.power_pole.angle_deg.toFixed(0)}°
              </span>
              <span className="num">
                PROP {state.motor.prop_on ? state.motor.speed.toFixed(1) : "OFF"}
              </span>
            </div>
          </div>
        )}
        <div className="hud-tools">
          <div className="seg" role="group" aria-label="Camera view">
            {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((id) => (
              <button
                key={id}
                type="button"
                className={`seg-btn ${preset === id ? "active" : ""}`}
                aria-pressed={preset === id}
                onClick={() => setPreset(id)}
              >
                {CAMERA_PRESETS[id].label}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Scene layers">
            <button type="button" className={`seg-btn ${hud ? "active" : ""}`} aria-pressed={hud} onClick={() => setHud(!hud)}>
              HUD
            </button>
            {(["vectors", "wake", "grid"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`seg-btn ${layers[key] ? "active" : ""}`}
                aria-pressed={layers[key]}
                onClick={() => toggle(key)}
              >
                {key}
              </button>
            ))}
            <button
              type="button"
              className={`seg-btn ${inspectorOpen ? "active" : ""}`}
              aria-pressed={inspectorOpen}
              onClick={() => setInspectorOpen(!inspectorOpen)}
            >
              Inspector
            </button>
            <button
              type="button"
              className={`seg-btn ${dockOpen ? "active" : ""}`}
              aria-pressed={dockOpen}
              onClick={() => setDriveOpen(!dockOpen)}
            >
              Drive
            </button>
            <button
              type="button"
              className={`seg-btn ${poleOpen ? "active" : ""}`}
              aria-pressed={poleOpen}
              onClick={() => setPolePanelOpen(!poleOpen)}
            >
              Pole
            </button>
          </div>
        </div>
        {dockOpen && (
          <FloatingDock
            id="drive"
            className="drive-dock"
            ariaLabel="Trolling motor drive"
            title="Trolling Motor (i-Pilot)"
            onHide={() => setDriveOpen(false)}
          >
            {actionError && <div className="banner danger">{actionError}</div>}
            <HelmControls state={state} onError={setActionError} compact />
            <div className="dock-env">
              <label className="touch-slider">
                Wind <span className="num">{state.environment.wind_speed_mps.toFixed(1)}</span>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.1}
                  value={state.environment.wind_speed_mps}
                  onChange={(event) => void api.environment({ wind_speed_mps: Number(event.target.value) })}
                />
              </label>
              <label className="touch-slider">
                Current <span className="num">{state.environment.current_speed_mps.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={state.environment.current_speed_mps}
                  onChange={(event) => void api.environment({ current_speed_mps: Number(event.target.value) })}
                />
              </label>
              <div className="row">
                <button type="button" className="btn secondary" onClick={() => void api.remoteOverride()}>
                  REMOTE OVERRIDE
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => void api.linkLoss(!state.connected ? false : true)}
                >
                  {state.connected ? "LINK LOSS" : "RESTORE LINK"}
                </button>
              </div>
            </div>
          </FloatingDock>
        )}
        {poleOpen && (
          <FloatingDock
            id="pole"
            className="pole-dock"
            ariaLabel="Power-Pole"
            title="Power-Pole"
            headerExtra={
              <span className="num muted">
                {state.power_pole.state.toUpperCase()} · {state.power_pole.angle_deg.toFixed(0)}°
              </span>
            }
            onHide={() => setPolePanelOpen(false)}
          >
            <PowerPoleControls state={state} onError={setActionError} showSlider />
          </FloatingDock>
        )}
        {inspectorOpen && (
          <aside className="inspector-dock">
            <section>
              <h2>i-Pilot frames</h2>
              <div className="log">
                {ipilot.slice(-40).map((event, index) => (
                  <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
                    {event.direction} {event.decoded} {event.hex}
                  </div>
                ))}
              </div>
            </section>
            <section>
              <h2>Signal K deltas</h2>
              <div className="log">
                {signalk.slice(-20).map((event, index) => (
                  <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
                    {event.direction} {JSON.stringify(event.delta).slice(0, 180)}
                  </div>
                ))}
              </div>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
