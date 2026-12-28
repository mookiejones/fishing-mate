import { useRef, useState } from "react";
import { api } from "../api";
import Annunciator from "../mfd/Annunciator";
import FloatingDock, { readDockOpen, writeDockOpen } from "../mfd/FloatingDock";
import { fmtLiveDeg, fmtLiveNumber } from "../mfd/format";
import { readingClass, readingLive } from "../status/freshness";
import HelmControls from "../mfd/HelmControls";
import PowerPoleControls from "../mfd/PowerPoleControls";
import SafetyBar, { useSafetyBarInset } from "../mfd/SafetyBar";
import BoatScene, { type SceneLayers } from "../scene/BoatScene";
import { CAMERA_PRESETS, type CameraPresetId } from "../scene/CameraRig";
import type { PowerPoleVisualState } from "../scene/boat/kinematics";
import { useRefusal, useStaleSeconds, useSteerHold } from "../status/hooks";
import type { Side } from "../status/steer";
import type { InspectorEvent } from "../types";
import { useDaemon, useInspectorEvents } from "../useDaemon";

const POLE_LABELS: Record<PowerPoleVisualState, string> = {
  stowed: "STOWED",
  transitioning: "TRANSIT",
  deployed: "DEPLOYED",
};

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`seg-btn ${on ? "active" : ""}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
}

function Log({ title, events, text }: { title: string; events: InspectorEvent[]; text: (event: InspectorEvent) => string }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="log">
        {events.map((event, index) => (
          <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
            {event.direction} {text(event)}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function SimInspector() {
  const { state } = useDaemon();
  const { events } = useInspectorEvents();
  const staleS = useStaleSeconds(state);
  const [preset, setPreset] = useState<CameraPresetId>("chase");
  const [hud, setHud] = useState(true);
  const [layers, setLayers] = useState<SceneLayers>({ vectors: true, wake: true, grid: false });
  const [poleVisual, setPoleVisual] = useState<PowerPoleVisualState>("stowed");
  const [dockOpen, setDockOpen] = useState(() => readDockOpen("drive"));
  const [poleOpen, setPoleOpen] = useState(() => readDockOpen("pole"));
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [refused, setRefused] = useRefusal();
  const [finger, setFinger] = useState<Side | null>(null);
  const hold = useSteerHold(state, finger);
  const safetyBar = useRef<HTMLDivElement>(null);
  useSafetyBarInset(safetyBar, state !== null);

  if (!state) return <div className="waiting">Loading simulator…</div>;

  const toggleLayer = (key: keyof SceneLayers) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  const setDriveOpen = (open: boolean) => {
    setDockOpen(open);
    writeDockOpen("drive", open);
  };
  const setPolePanelOpen = (open: boolean) => {
    setPoleOpen(open);
    writeDockOpen("pole", open);
  };

  return (
    <div className="sim">
      <div className="hud-tools">
        <div className="seg" role="group" aria-label="Camera view">
          {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((id) => (
            <Toggle key={id} label={CAMERA_PRESETS[id].label} on={preset === id} onClick={() => setPreset(id)} />
          ))}
        </div>
        <div className="seg" role="group" aria-label="Scene layers">
          <Toggle label="HUD" on={hud} onClick={() => setHud(!hud)} />
          <Toggle label="Vectors" on={layers.vectors} onClick={() => toggleLayer("vectors")} />
          <Toggle label="Wake" on={layers.wake} onClick={() => toggleLayer("wake")} />
          <Toggle label="Grid" on={layers.grid} onClick={() => toggleLayer("grid")} />
        </div>
        <div className="seg" role="group" aria-label="Panels">
          <Toggle label="Pole" on={poleOpen} onClick={() => setPolePanelOpen(!poleOpen)} />
          <Toggle label="Drive" on={dockOpen} onClick={() => setDriveOpen(!dockOpen)} />
          <Toggle label="Inspector" on={inspectorOpen} onClick={() => setInspectorOpen(!inspectorOpen)} />
        </div>
      </div>
      <div className={`sim-stage ${staleS === null ? "" : "not-live"}`}>
        <div className="scene-wrap">
          <BoatScene state={state} preset={preset} layers={layers} onPoleVisualState={setPoleVisual} />
        </div>
        <Annunciator state={state} staleS={staleS} refused={refused} hold={hold} onError={setRefused} />
        {hud && (
          <dl className="hud-top">
            <div className={readingClass(state, "heading", "hud-big")}>
              <dt>HDG</dt>
              <dd>{fmtLiveDeg(state.boat.heading_deg, readingLive(state, "heading"))}</dd>
            </div>
            <div className={readingClass(state, "sog", "hud-big")}>
              <dt>SOG</dt>
              <dd>{fmtLiveNumber(state.boat.sog_mph, 1, readingLive(state, "sog"))}</dd>
            </div>
            <div className={readingClass(state, "cog", "read-course")}>
              <dt>COG</dt>
              <dd>{fmtLiveDeg(state.boat.cog_deg, readingLive(state, "cog"))}</dd>
            </div>
            <div className={readingClass(state, "depth")}>
              <dt>DPT</dt>
              <dd>
                {fmtLiveNumber(state.boat.depth_m, 1, readingLive(state, "depth"))} <small>m</small>
              </dd>
            </div>
            <div className={state.connected ? "" : "not-live"}>
              <dt>PROP</dt>
              <dd>{state.motor.prop_on ? state.motor.speed.toFixed(1) : "OFF"}</dd>
            </div>
            <div className={readingClass(state, "power_pole", `hud-pole pole-${poleVisual}`)}>
              <dt>POLE</dt>
              <dd>
                {readingLive(state, "power_pole")
                  ? `${POLE_LABELS[poleVisual]} ${state.power_pole.angle_deg.toFixed(0)}°`
                  : "—"}
              </dd>
            </div>
          </dl>
        )}
        {poleOpen && (
          <FloatingDock
            id="pole"
            className="pole-dock"
            ariaLabel="Power-Pole"
            title="Power-Pole"
            onHide={() => setPolePanelOpen(false)}
          >
            <PowerPoleControls state={state} onError={setRefused} showSlider />
          </FloatingDock>
        )}
        {dockOpen && (
          <FloatingDock
            id="drive"
            className="drive-dock"
            ariaLabel="Trolling motor drive"
            title="Trolling Motor (i-Pilot)"
            onHide={() => setDriveOpen(false)}
          >
            <HelmControls state={state} onError={setRefused} onHeld={setFinger} />
            <div className="dock-env">
              <h3>Sim conditions</h3>
              <label className="touch-slider">
                <span>
                  Wind <b>{state.environment.wind_speed_mps.toFixed(1)}</b>
                </span>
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
                <span>
                  Current <b>{state.environment.current_speed_mps.toFixed(2)}</b>
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={state.environment.current_speed_mps}
                  onChange={(event) => void api.environment({ current_speed_mps: Number(event.target.value) })}
                />
              </label>
              <button type="button" className="btn secondary" onClick={() => void api.remoteOverride()}>
                <span className="btn-label">REMOTE OVERRIDE</span>
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => void api.linkLoss(!state.connected ? false : true)}
              >
                <span className="btn-label">{state.connected ? "LINK LOSS" : "RESTORE LINK"}</span>
              </button>
            </div>
          </FloatingDock>
        )}
        {inspectorOpen && (
          <aside className="inspector-dock" aria-label="Protocol inspector">
            <Log
              title="i-Pilot frames"
              events={events.filter((event) => event.type === "ipilot").slice(-40)}
              text={(event) => `${event.decoded} ${event.hex}`}
            />
            <Log
              title="Signal K deltas"
              events={events.filter((event) => event.type === "signalk").slice(-20)}
              text={(event) => JSON.stringify(event.delta).slice(0, 180)}
            />
          </aside>
        )}
        <SafetyBar state={state} barRef={safetyBar} onError={setRefused} />
      </div>
    </div>
  );
}
